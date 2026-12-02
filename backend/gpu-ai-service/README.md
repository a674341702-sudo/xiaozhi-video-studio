# SN Free-first GPU AI Service

This is the backend API expected by the SN frontend. It is designed to run beside a self-hosted OpenAI-compatible model server on an Aliyun GPU instance. It does not call a paid AI provider or automatically fall back to one.

## Routes

- `GET /health`
- `GET /v1/capabilities`
- `POST /v1/production/plan` — director narration, captions and one-to-one storyboard.
- `POST /v1/media/analyze` — multipart merchant photos/videos; image files are analyzed by the local vision model.
- `POST /v1/video/analyze` — up to five compressed reference-video keyframes.
- `POST /v1/music/generate` — explicitly returns 501 until a commercially licensed music provider is configured. The frontend then uses its local original-music fallback.

## Free-first configuration

By default, the service accepts only a loopback model endpoint:

```bash
MODEL_BASE_URL=http://127.0.0.1:8001/v1
MODEL_NAME=Qwen2.5-VL-3B-Instruct
MAX_DAILY_MODEL_CALLS=80
CORS_ALLOWED_ORIGINS=https://a674341702-sudo.github.io
```

Start an OpenAI-compatible local inference server (for example vLLM) on the same GPU host, then start this API:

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

This service code is not deployed yet. The frontend must not be pointed at it until the GPU model server and HTTPS endpoint are running and verified.
