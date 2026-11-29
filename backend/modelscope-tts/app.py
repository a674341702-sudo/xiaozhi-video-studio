import io
import os
import threading
import time
from collections import defaultdict, deque
from pathlib import Path

import numpy as np
import soundfile as sf
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

MODEL_DIR = Path(os.getenv("XIAOZHI_TTS_MODEL_DIR", "/mnt/workspace/models"))
MAX_TEXT_CHARS = int(os.getenv("XIAOZHI_TTS_MAX_CHARS", "600"))
RATE_LIMIT_PER_MINUTE = int(os.getenv("XIAOZHI_TTS_RATE_LIMIT", "5"))
# Hojo-TTS-Light-40M officially publishes only two Mandarin voices, both female.
# Do not invent Chinese male IDs from its English voice catalog.
ALLOWED_VOICES = {"hojo_zh_f_01", "hojo_zh_f_02"}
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
    voice: str = Field(default="hojo_zh_f_01", max_length=32)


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
    _load_model()


@app.get("/health")
def health():
    return {"success": True, "service": "xiaozhi-unified-tts", "ready": _model is not None,
            "engine": "Hojo-TTS-Light-40M-ONNX", "sample_rate": SAMPLE_RATE,
            "voices": sorted(ALLOWED_VOICES),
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
    if payload.voice not in ALLOWED_VOICES:
        raise HTTPException(status_code=400, detail="不支持的中文音色")
    if _model is None:
        raise HTTPException(status_code=503, detail=_model_error or "配音模型尚未就绪")
    try:
        with _inference_lock:
            waveform = np.asarray(_model.generate(text, voice=payload.voice), dtype=np.float32)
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
