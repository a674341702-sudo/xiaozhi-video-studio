import io
import os
import threading
import time
from collections import defaultdict, deque
from pathlib import Path

import numpy as np
import soundfile as sf
import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

MODEL_DIR = Path(os.getenv("XIAOZHI_TTS_MODEL_DIR", "/mnt/workspace/models"))
MAX_TEXT_CHARS = int(os.getenv("XIAOZHI_TTS_MAX_CHARS", "600"))
RATE_LIMIT_PER_MINUTE = int(os.getenv("XIAOZHI_TTS_RATE_LIMIT", "5"))
# Hojo-TTS-Light-40M officially publishes only two Mandarin voices, both female.
# Do not invent Chinese male IDs from its English voice catalog.
HOJO_VOICES = {"hojo_zh_f_01", "hojo_zh_f_02"}
KOKORO_MODEL_ID = "kokoro-1.1-zh-q8"
KOKORO_VOICES = {
    "xiaozhi_zh_f_warm": {"speaker": "zf_001", "name": "温柔女声", "gender": "female", "style": "温柔亲切"},
    "xiaozhi_zh_f_clear": {"speaker": "zf_002", "name": "清晰女声", "gender": "female", "style": "清晰知性"},
    "xiaozhi_zh_m_steady": {"speaker": "zm_009", "name": "沉稳男声", "gender": "male", "style": "成熟稳重"},
    "xiaozhi_zh_m_bright": {"speaker": "zm_010", "name": "阳光男声", "gender": "male", "style": "阳光活力"},
}
TTS_ENGINE = os.getenv("XIAOZHI_TTS_ENGINE", "hojo").strip().lower()
YOVOICE_API_URL = os.getenv("YOVOICE_API_URL", "http://127.0.0.1:8081").rstrip("/")
YOVOICE_API_TOKEN = os.getenv("YOVOICE_API_TOKEN", "")
SAMPLE_RATE = 24000

app = FastAPI(title="Xiaozhi Unified Chinese TTS", version="1.0.1")
origins = [item.strip() for item in os.getenv("XIAOZHI_TTS_ALLOWED_ORIGINS", "https://a674341702-sudo.github.io").split(",") if item.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins or ["*"],
                   allow_methods=["GET", "POST", "OPTIONS"],
                   allow_headers=["Content-Type"],
                   expose_headers=["Content-Type", "Content-Length"])

_model = None
_model_error = None
_inference_lock = threading.Lock()
_requests = defaultdict(deque)


class TTSRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    voice: str = Field(default="xiaozhi_zh_f_warm", max_length=64)


def _load_model():
    global _model, _model_error
    required = [
        "Hojo-TTS-Light-40M-llm.onnx", "Hojo-TTS-Light-40M-fine_local.onnx",
        "Hojo-TTS-Light-40M-decoder.onnx", "Hojo-TTS-Light-40M-voice.npz",
        "config.json", "tokenizer.json", "tokenizer_config.json",
    ]
    missing = [name for name in required if not (MODEL_DIR / name).is_file()]
    if missing:
        _model_error = "模型文件不完整：" + ", ".join(missing)
        return
    try:
        import sys
        hojo_src = Path(os.getenv("HOJO_TTS_SOURCE", "/opt/hojo/Hojo-TTS-Light-40M"))
        if str(hojo_src) not in sys.path:
            sys.path.insert(0, str(hojo_src))
        from infer import get_model
        _model = get_model(model=str(MODEL_DIR))
        _model_error = None
    except Exception as exc:
        _model = None
        _model_error = f"模型加载失败：{type(exc).__name__}: {exc}"


@app.on_event("startup")
def startup():
    if TTS_ENGINE == "hojo":
        _load_model()


def _yovoice_headers():
    return {"Authorization": "Bearer " + YOVOICE_API_TOKEN}


def _kokoro_status():
    if not YOVOICE_API_TOKEN:
        return False, "Kokoro 服务令牌尚未配置"
    try:
        with httpx.Client(timeout=5.0) as client:
            status = client.get(YOVOICE_API_URL + "/v1/status", headers=_yovoice_headers())
            models = client.get(YOVOICE_API_URL + "/v1/models", headers=_yovoice_headers())
        if status.status_code != 200 or models.status_code != 200:
            return False, "Kokoro 推理服务暂不可用"
        if KOKORO_MODEL_ID not in models.text:
            return False, "中文 Kokoro 模型尚未安装"
        return True, None
    except Exception as exc:
        return False, "Kokoro 推理服务连接失败：" + type(exc).__name__


@app.get("/health")
def health():
    if TTS_ENGINE == "kokoro":
        ready, error = _kokoro_status()
        catalog = [
            {"id": voice_id, **{key: value for key, value in voice.items() if key != "speaker"}}
            for voice_id, voice in KOKORO_VOICES.items()
        ] if ready else []
        return {"success": True, "service": "xiaozhi-unified-tts", "ready": ready,
                "engine": "Kokoro-82M-v1.1-zh via yovoice/audio.cpp", "sample_rate": SAMPLE_RATE,
                "voices": list(KOKORO_VOICES) if ready else [], "voice_catalog": catalog, "error": error}
    return {"success": True, "service": "xiaozhi-unified-tts", "ready": _model is not None,
            "engine": "Hojo-TTS-Light-40M-ONNX", "sample_rate": SAMPLE_RATE,
            "voices": sorted(HOJO_VOICES),
            "voice_catalog": [
                {"id": "hojo_zh_f_01", "name": "温柔女声", "gender": "female", "style": "温柔亲切"},
                {"id": "hojo_zh_f_02", "name": "清晰女声", "gender": "female", "style": "清晰自然"},
            ],
            "error": _model_error}


def _check_rate_limit(request: Request):
    forwarded = request.headers.get("x-forwarded-for", "")
    client_ip = (forwarded.split(",")[0].strip() if forwarded else "") or (request.client.host if request.client else "unknown")
    now = time.monotonic()
    bucket = _requests[client_ip]
    while bucket and now - bucket[0] >= 60:
        bucket.popleft()
    if len(bucket) >= RATE_LIMIT_PER_MINUTE:
        raise HTTPException(status_code=429, detail="请求过于频繁，请稍后再试")
    bucket.append(now)


@app.post("/v1/tts")
def synthesize(payload: TTSRequest, request: Request):
    _check_rate_limit(request)
    text = payload.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="配音文案不能为空")
    if TTS_ENGINE == "kokoro":
        if payload.voice not in KOKORO_VOICES:
            raise HTTPException(status_code=400, detail="不支持的中文音色")
        ready, error = _kokoro_status()
        if not ready:
            raise HTTPException(status_code=503, detail=error or "Kokoro 配音模型尚未就绪")
        try:
            with _inference_lock:
                response = httpx.post(
                    YOVOICE_API_URL + "/v1/generate",
                    headers={**_yovoice_headers(), "Content-Type": "application/json"},
                    json={"text": text, "modelId": KOKORO_MODEL_ID,
                          "voiceId": KOKORO_VOICES[payload.voice]["speaker"]},
                    timeout=300.0,
                )
            if response.status_code != 200:
                # Preserve the upstream diagnostic message; the old code discarded it
                # unless the response happened to use one specific JSON shape.
                body = response.text.strip().replace("\\n", " ")
                if len(body) > 1200:
                    body = body[:1200] + "...(truncated)"
                detail = f"Kokoro 上游生成失败：HTTP {response.status_code}; " + (body or "上游未返回错误详情")
                raise HTTPException(status_code=503 if response.status_code in (409, 429) else 502,
                                    detail=detail)
            audio = response.content
            if len(audio) < 1024 or "wav" not in response.headers.get("content-type", "audio/wav").lower():
                raise ValueError("Kokoro 服务未返回有效 WAV 音频")
            waveform, sample_rate = sf.read(io.BytesIO(audio), dtype="float32", always_2d=True)
            if waveform.shape[0] < sample_rate // 4 or not np.isfinite(waveform).all():
                raise ValueError("Kokoro 返回的音频为空或包含无效数值")
            if float(np.max(np.abs(waveform))) <= 1e-6:
                raise ValueError("Kokoro 返回了静音音频")
            return Response(content=audio, media_type="audio/wav",
                            headers={"Content-Disposition": 'inline; filename="xiaozhi-narration.wav"',
                                     "Cache-Control": "no-store",
                                     "X-Xiaozhi-TTS-Sample-Rate": str(sample_rate)})
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Kokoro 配音生成失败：{type(exc).__name__}: {exc}") from exc

    hojo_voice = {"xiaozhi_zh_f_warm": "hojo_zh_f_01",
                  "xiaozhi_zh_f_clear": "hojo_zh_f_02"}.get(payload.voice, payload.voice)
    if hojo_voice not in HOJO_VOICES:
        raise HTTPException(status_code=400, detail="当前 Hojo 测试引擎只支持两种中文女声")
    if _model is None:
        raise HTTPException(status_code=503, detail=_model_error or "配音模型尚未就绪")
    try:
        with _inference_lock:
            waveform = np.asarray(_model.generate(text, voice=hojo_voice), dtype=np.float32)
        if waveform.ndim != 1 or waveform.size < SAMPLE_RATE // 4:
            raise ValueError("模型返回的音频为空或格式不正确")
        if not np.isfinite(waveform).all():
            raise ValueError("模型返回的音频包含无效数值")
        peak = float(np.max(np.abs(waveform)))
        if peak <= 1e-6:
            raise ValueError("模型返回了静音音频")
        if peak > 0.95:
            waveform = waveform * (0.95 / peak)
        buffer = io.BytesIO()
        sf.write(buffer, waveform, SAMPLE_RATE, format="WAV", subtype="PCM_16")
        audio = buffer.getvalue()
        if len(audio) < 1024:
            raise ValueError("生成的 WAV 文件过小")
        return Response(content=audio, media_type="audio/wav",
                        headers={"Content-Disposition": 'inline; filename="xiaozhi-narration.wav"',
                                 "Cache-Control": "no-store",
                                 "X-Xiaozhi-TTS-Sample-Rate": str(SAMPLE_RATE)})
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"配音生成失败：{type(exc).__name__}: {exc}") from exc
