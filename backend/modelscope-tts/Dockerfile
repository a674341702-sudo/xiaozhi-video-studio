FROM modelscope-registry.cn-beijing.cr.aliyuncs.com/modelscope-repo/python:3.10

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple \
    XIAOZHI_TTS_MODEL_DIR=/mnt/workspace/models \
    HOJO_TTS_SOURCE=/opt/hojo/Hojo-TTS-Light-40M \
    XIAOZHI_TTS_ENGINE=kokoro \
    YOVOICE_DATA_DIR=/mnt/workspace/yovoice-data

RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libsndfile1 curl unzip ca-certificates && rm -rf /var/lib/apt/lists/*

# Pinned Linux CPU CLI; checksum is taken from the upstream v0.9.0 release.
RUN curl -fsSL https://github.com/leemysw/yovoice/releases/download/v0.9.0/yovoice-v0.9.0-cli-linux-x64.zip -o /tmp/yovoice-cli.zip \
    && echo "ad34427759b710f3482bc73fb446f2145dc1ef4cf717ef8ce49745d26f73a9e5  /tmp/yovoice-cli.zip" | sha256sum -c - \
    && mkdir -p /opt/yovoice \
    && unzip -q /tmp/yovoice-cli.zip -d /opt/yovoice \
    && test -x /opt/yovoice/yovoice \
    && rm /tmp/yovoice-cli.zip

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py .
COPY merchant_pipeline.py .
COPY start.sh .
COPY vendor/hojo/ /opt/hojo/Hojo-TTS-Light-40M/
RUN chmod +x /app/start.sh
EXPOSE 7860
CMD ["/app/start.sh"]
