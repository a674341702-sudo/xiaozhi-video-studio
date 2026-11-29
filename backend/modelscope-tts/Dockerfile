FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    XIAOZHI_TTS_MODEL_DIR=/mnt/workspace/models \
    HOJO_TTS_SOURCE=/opt/hojo/Hojo-TTS-Light-40M

RUN apt-get update && apt-get install -y --no-install-recommends git libgomp1 libsndfile1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN git clone --depth 1 https://github.com/HojoAI/Hojo-TTS-Light.git /opt/hojo
COPY app.py .
EXPOSE 7860
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
