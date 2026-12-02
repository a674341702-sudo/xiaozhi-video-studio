# SN Free-first GPU AI Service

The Docker image installs `ffmpeg`/`ffprobe` for temporary video keyframe extraction. Uploaded video files and extracted frames live only in a temporary directory and are deleted after analysis. The current video understanding is sparse keyframe sampling, not full-frame or real-time motion tracking.\n\nThis is the backend API expected by the SN frontend. It is designed to run beside a self-hosted OpenAI-compatible model server on an Aliyun GPU instance. It does not call a paid AI provider or automatically fall back to one.

## Routes

- `GET /health`
- `GET /v1/capabilities`
- `POST /v1/production/plan` — director narration, captions and one-to-one storyboard.
- `POST /v1/media/analyze` — multipart merchant photos and videos; photos are analyzed directly, videos are sampled at three time points using local `ffmpeg`/`ffprobe`, then analyzed by the local vision model.
- `POST /v1/video/analyze` — up to five compressed reference-video keyframes.
- `POST /v1/video/generate` — optional local Wan 2.2 TI2V-5B image-to-video generation; disabled by default and returns MP4 only when local model code, weights and a compatible CUDA GPU are present.
- `POST /v1/music/generate` — explicitly returns 501 until a commercially licensed music provider is configured. The frontend then uses its local original-music fallback.

## Optional Wan 2.2 image-to-video engine

The local I2V route is deliberately disabled by default. It never calls a hosted generation provider. To enable it only after the Wan code and TI2V-5B weights have been installed on the same GPU host:

```bash
WAN_I2V_ENABLED=true
WAN_REPO_DIR=/opt/Wan2.2
WAN_CHECKPOINT_DIR=/models/Wan2.2-TI2V-5B
WAN_MIN_VRAM_GB=23
WAN_GENERATION_TIMEOUT_SECONDS=1200
```

The service invokes the official `generate.py` with `--task ti2v-5B`, image input, a 704×1280 portrait or 1280×704 landscape output, 121 frames, CPU T5/offload and dtype conversion flags. Each request generates one short clip (about five seconds at 24 FPS), not a complete 30-second advertisement. The frontend/editor must sequence generated clips with existing source-media shots and voice/music. Only one generation job is accepted at a time. The API checks for CUDA and sufficient VRAM before starting. It does not download model weights automatically.

Official upstream describes TI2V-5B as requiring at least 24GB VRAM for the 720P single-GPU command. Actual runtime and memory headroom must be verified on the target GPU; an A10 has not yet been tested by this project. Model weights are Apache-2.0 according to the upstream model card. The GPU instance and storage are still potentially billable; do not enable or start them without confirming free quota and explicit approval.

## Free-first configuration

By default, the service accepts only a loopback model endpoint:

```bash
MODEL_BASE_URL=http://127.0.0.1:8001/v1
MODEL_NAME=Qwen2.5-VL-3B-Instruct
MAX_DAILY_MODEL_CALLS=30
CORS_ALLOWED_ORIGINS=https://a674341702-sudo.github.io
```

Start an OpenAI-compatible local inference server on the same GPU host. Example command for a compatible vLLM installation (confirm CUDA/vLLM compatibility with the actual A10 image first):\n\n```bash\nvllm serve Qwen/Qwen2.5-VL-3B-Instruct --host 127.0.0.1 --port 8001 --served-model-name Qwen2.5-VL-3B-Instruct --max-model-len 8192 --gpu-memory-utilization 0.82\n```\n\nThen start this API:

```bash
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 8080
```

Set the frontend's `aiEndpoint`, `mediaAnalysisEndpoint`, and `videoAnalysisEndpoint` to this HTTPS API domain after deployment. Keep Tencent/ModelScope speech synthesis under its separate `ttsEndpoint`.

Remote model endpoints are rejected unless `ALLOW_REMOTE_MODEL_ENDPOINT=true` is explicitly set. Any remote endpoint may incur charges; verify the provider's free quota before enabling it. `MODEL_API_KEY` is server-side only. Never put it in GitHub Pages or browser configuration.

## Cost and safety controls

- No paid-provider fallback.
- Local model endpoint only by default.
- Daily model-call cap; HTTP 429 `quota_exceeded` when reached.
- Upload limits: 12 merchant files, 40MB each, 120MB total; reference analysis accepts at most five JPEG keyframes up to 1MB each.
- No persistent file storage; uploads are processed in request memory.
- Low-confidence visual labels should be corrected by the merchant.
- Reference-video analysis returns abstract shot structure only; do not reuse protected frames, audio, watermarks or copy.
- Music generation is deliberately disabled until commercial-use rights can be verified.

## Tests

```bash
pip install -r requirements.txt
python -m unittest -v test_app.py
```

Important: an AI API having no per-call provider fee does not make the GPU instance itself free. Verify the remaining Aliyun free quota before starting an instance, monitor resource usage, and stop the instance when not in use.\n\nThis service code is not deployed yet. The frontend must not be pointed at it until the GPU model server and HTTPS endpoint are running and verified.
