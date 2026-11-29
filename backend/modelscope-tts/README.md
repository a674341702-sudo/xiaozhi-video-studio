# 小智视频统一中文 AI 配音服务

这是供小智视频网页与 APK 共用的后端服务。商家只发送文案和音色 ID；ONNX 模型只安装在服务端，不会由商家设备下载。

## 引擎

- Hojo-TTS-Light-40M ONNX，24 kHz 单声道 WAV。
- 中文预设音色：hojo_zh_f_01、hojo_zh_f_02、hojo_zh_m_01、hojo_zh_m_02。
- 官方模型仓库：HojoAI/Hojo-TTS-Light-40M-V2。模型卡标注 Apache-2.0；部署时仍须保留上游许可证、NOTICE 和文件来源记录。
- 模型文件约 252 MB；服务端 CPU 推理参考峰值内存约 750 MB，长文本可到约 1.2 GB。

## 模型目录

在 ModelScope Studio 的持久化目录 /mnt/workspace/models 放入以下文件：

- Hojo-TTS-Light-40M-llm.onnx
- Hojo-TTS-Light-40M-fine_local.onnx
- Hojo-TTS-Light-40M-decoder.onnx
- Hojo-TTS-Light-40M-voice.npz
- config.json、tokenizer.json、tokenizer_config.json

**不能把模型放进 Git 仓库或网页静态资源，也不能让商家手机下载。** 模型文件需要由服务所有者放进服务端持久化目录；商家访问网页或 APK 时只请求生成后的 WAV，不会下载模型。当前尚未提供自动下载地址，因为官方权重仓库位于境外，未经中国大陆普通网络验证不能作为生产下载源。

## ModelScope Studio 部署

- Docker 创空间需要先完成魔搭平台实名认证，并绑定已完成实名认证的阿里云账号；没有完成这一步，Docker 服务无法创建/构建。
- 仓库已附带 ms_deploy.json，默认选择免费 platform/2v-cpu-16g-mem 和 7860 端口。不要切换到 paid 资源。
- 服务端已 vendoring 固定版本的 Hojo 推理代码（Apache-2.0）；模型权重不包含在 Git 仓库中，必须由服务所有者放到服务端持久化目录。

1. 创建 Docker 类型 Studio，选择免费 platform/2v-cpu-16g-mem CPU 规格；不要选择任何 paid/* 资源。
2. 将本目录作为 Studio 项目部署，容器监听 7860。
3. 将经授权的完整模型文件放入 /mnt/workspace/models，重新启动服务。
4. 检查 GET /health 返回 ready: true，然后测试 POST /v1/tts。
5. Studio 免费 CPU 资源可能在空闲后休眠，重新访问时会再次启动；首次调用会有冷启动，不承诺 7×24 常驻或无限免费。部署前确认账户页面显示的资源确实为免费规格。

## API

GET /health

POST /v1/tts，Content-Type: application/json

请求体示例：
{"text":"欢迎来到小智视频，轻松制作商家宣传视频。","voice":"hojo_zh_f_01"}

成功响应为 audio/wav。服务会限制每分钟每 IP 请求数、文本最多 600 字，并校验音频不是静音或损坏数据。

## 本地运行

docker build -t xiaozhi-tts .
docker run --rm -p 7860:7860 -v "$PWD/models:/mnt/workspace/models" xiaozhi-tts

本地运行前必须自行准备模型文件。该服务不从 Hugging Face 自动拉取模型。

## 当前状态

服务端代码已准备，尚未部署到任何在线 Studio；尚未完成大陆网络、真人试听和手机 MP4 导出验收。不要将“代码存在”描述成“AI 配音已经上线”。
