FROM python:3.11-slim

ARG HOJO_SOURCE_COMMIT=3b89b2391dfd3b03438e4fe6bc7d72c0f8b4f989
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    XIAOZHI_TTS_MODEL_DIR=/mnt/workspace/models \
    HOJO_TTS_SOURCE=/opt/hojo/Hojo-TTS-Light-40M

RUN apt-get update && apt-get install -y --no-install-recommends git libgomp1 libsndfile1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN git init /opt/hojo && cd /opt/hojo && \
    git remote add origin https://github.com/HojoAI/Hojo-TTS-Light.git && \
    git fetch --depth 1 origin ${HOJO_SOURCE_COMMIT} && git checkout FETCH_HEAD
COPY app.py .
EXPOSE 7860
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
