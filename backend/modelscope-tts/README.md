# 小智视频统一中文 AI 配音服务（测试骨架）

这是供小智视频网页与 APK 共用的后端接口骨架。商家只发送文案和音色 ID；模型只安装在服务端，不由商家设备下载。

## 当前模型核实结果

当前测试骨架使用 **Hojo-TTS-Light-40M ONNX**（Apache-2.0）。官方模型卡列出的中文预设只有：

- `hojo_zh_f_01`：中文女声
- `hojo_zh_f_02`：中文女声

其余 13 个预设为英文音色，不能映射成中文男声或宣传成普通话音色。因此当前 Hojo 40M 仅能用于两种中文女声的技术验证，**不满足小智视频正式产品至少 8–10 种中文音色的验收要求**。后端和网页客户端已限制为这两个真实 ID，拒绝虚构的中文男声 ID。

官方模型卡：HojoAI/Hojo-TTS-Light-40M（Apache-2.0）；模型仓库约 252 MB。部署时须保留上游许可证、NOTICE 和文件来源记录。

## 8–10 种中文音色候选：Kokoro 82M v1.1-zh Q8 GGUF

已找到比原始 PyTorch 权重更适合轻量 CPU 服务的候选包：

- 原始模型：`hexgrad/Kokoro-82M-v1.1-zh`，官方模型卡标注 Apache-2.0，模型说明列出 100 个中文 speaker（55 女声、45 男声）。
- 量化模型：ModelScope 公共仓库 `leemysw/yovoice-model` 中提供 `kokoro-1.1-zh-q8`，GGUF 文件约 255 MB，标注为从原始 Apache-2.0 模型转换。
- 该 GGUF 包含 100 个中文音色和 3 个英文音色，且内置中文词级发音表，推理阶段不依赖 Python 中文 G2P 预处理。
- 推理引擎候选：`audio.cpp` C++ CPU runtime；开源服务端项目 yovoice（Apache-2.0）提供 `yovoice serve` HTTP API 和 Bearer Token 认证。需要先核实 Linux 容器依赖、运行时体积、API 适配和真实 CPU 速度。
- 集成注意：yovoice API 文档明确说明浏览器跨域调用不受支持，且同一时间只允许一个上传或生成任务、没有内置任务队列。因此正式接入不能让网页直接跨域请求 yovoice；需要在同一容器中增加受控 FastAPI 代理，完成鉴权、排队/限流和 WAV 转发。
- GGUF 包内还带有 eSpeak NG 数据（GPL-3.0-or-later）、Misaki（Apache-2.0）、jieba（MIT）、pypinyin（MIT）等资源；发布时必须保留各自许可证和 NOTICE，不能只看主模型 Apache-2.0。
- 仍需实际试听并筛选 8–10 个音色，测试餐饮、酒店、民宿等商家文案中的数字、地址、菜名和中英混读。

来源：
- ModelScope 模型包：`leemysw/yovoice-model`，文件约 255 MB，含模型 ID、SHA256 和许可证说明。
- yovoice 项目文档：`yovoice serve` 支持 HTTP API、状态/模型/任务/音频接口及 Bearer Token。
- 当前尚未接入、尚未试听、尚未通过 CPU 性能与 MP4 验收；当前服务代码仍是 Hojo ONNX。

## 托管现状与限制

- 腾讯云 CloudBase 当前函数只有 256 MB 内存、3 秒超时，不能承载该模型推理。
- GitHub Pages 是静态站点，不能直接运行 Python ONNX 推理服务。
- Hugging Face Spaces 官方文档说明：虽然 CPU Basic 规格标价为免费且有 16 GB RAM / 2 vCPU，但创建运行计算的 Gradio 或 Docker Space 需要付费计划；不能把它当成当前可直接使用的零成本部署方案。免费运行还会休眠。
- 已查到的其他免费 Python 托管选项资源只有约 512 MB RAM，尚未验证能否稳定加载 Kokoro/PyTorch，也未验证中国大陆普通网络访问，不能承诺可用。
- ModelScope Studio 路线要求平台认证及阿里云账号绑定；当前用户尚未完成且不应假设已可用。

因此目前**没有确认可由用户现有账户直接启用、零付费、国内网络可访问且资源足够的在线 TTS 主机**。不要先配置空的线上地址，也不要把未验证托管商写成已上线服务。

## 当前 API 骨架

GET /health

POST /v1/tts，Content-Type: application/json

请求体示例：

```json
{"text":"欢迎来到小智视频，轻松制作商家宣传视频。","voice":"hojo_zh_f_01"}
```

成功响应为 audio/wav。服务限制每分钟每 IP 请求数、文本最多 600 字，并校验音频不是静音或损坏数据。

## 当前状态

- 代码骨架与网页客户端已接入 PR 分支。
- 当前 Hojo 仅登记两个真实中文女声音色。
- TTS 服务尚未部署，模型权重尚未安装。
- 尚未完成大陆网络、真人试听、8–10 音色筛选和手机 MP4 音轨验收。
- PR 不可标记为 AI 配音已上线；不满足正式验收条件前不合并。

## 新增候选评估：MOSS-TTS-Nano ONNX（第一版四音色候选）

2026-11-29 核对官方仓库源码、入口和模型卡后，MOSS-TTS-Nano 仍是优先验证候选，但还没有接入或部署。

官方资料与源码核对结果：
- 支持中文、参考录音 voice cloning；四个音色可分别绑定两段女声和两段男声参考录音，不需要为每个声音重新微调。
- 官方提供 ONNX Runtime CPU 推理入口 `infer_onnx.py`，调用参数支持 `--prompt-audio-path`、`--text`、`--output-audio-path`，输出采样率由模型 codec metadata 决定（官方 Nano codec 为 48 kHz、双声道）。
- 需要完整配套两组权重：`OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX` 与 `OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX`。缺少任意一组都不能合成。
- 许可证复核已纠正：官方 GitHub 根目录确实存在 Apache-2.0 LICENSE；TTS ONNX 与 Nano Audio Tokenizer ONNX 模型卡也标注 Apache-2.0。集成时仍须保留上游许可与署名，并逐项检查依赖许可。
- 有一项部署细节不能忽略：官方文档称 ONNX 推理不依赖 PyTorch，但当前 `onnx_tts_runtime.py` 源码仍在模块导入时导入 `torch` / `torchaudio`，并在参考音频预处理时使用它们。因此不能直接把现有轻量 requirements 和 Dockerfile 当成可用环境；需要先实测依赖体积，或评估用 soundfile/数值重采样替换这段预处理。
- 官方报告 CPU 可运行，但不等于我们的免费托管主机可以稳定承载。必须实测加载内存、推理速度和冷启动。
- 官方模型卡目前确认的是 Hugging Face 权重地址；ModelScope 集合入口存在，但尚未逐文件确认两套 ONNX 权重、文件大小和 SHA256 均可从大陆网络完整下载。国内权重可用性仍未确认。

官方资料：
- https://github.com/OpenMOSS/MOSS-TTS-Nano
- https://huggingface.co/OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX
- https://huggingface.co/OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-ONNX
- ModelScope 集合线索：https://modelscope.cn/collections/OpenMOSS-Team/MOSS-TTS-Nano

### 第一版音色配置（2 女 + 2 男）

新增 `voice-profiles.example.json` 作为服务端音色配置模板，定义四个固定槽位：
- `xiaozhi_zh_f_warm`：温柔女声（默认）
- `xiaozhi_zh_f_clear`：清晰知性女声
- `xiaozhi_zh_m_steady`：沉稳成熟男声
- `xiaozhi_zh_m_bright`：阳光活力男声

模板里的音频路径是服务器私有目录占位符，`consent_confirmed` 默认是 false。真实样本必须由管理员获得录音者明确授权后上传；不得把真实录音、授权文件或私人数据提交到公开 Git 仓库。模板只是配置约定，当前后端尚未读取这份配置，也不会把四个占位音色伪装成可用音色。

### 小智视频实测门槛

1. 确认两套 ONNX 权重在大陆网络可完整获取，并校验文件清单、大小和 SHA256。
2. 为四个音色准备各自获得明确授权的普通话参考录音；录音应为单人、清晰、无背景音乐/环境噪声。管理员保管样本，商家只选择音色 ID。
3. 同一段商家宣传文案分别生成四条音频，检查普通话发音、自然度、音色稳定性、数字/地址/菜名读法和长文本表现。
4. 在目标免费托管规格上实测模型加载内存、首包延迟、完整 30 秒旁白耗时、并发排队和休眠冷启动。
5. 通过后再把统一 TTS API 的 Hojo 测试适配器切换为 MOSS ONNX 参考音频适配器；网页端继续只传文案和 voice ID，绝不让商家设备下载模型或上传私人参考音频。

**当前状态：** 四个音色槽位与配置模板已写入开发分支；模型推理适配、参考录音、模型权重、免费托管和真人试听仍未完成。不得将此状态标记为 AI 配音已上线。

### 备选：M5-TTS

M5-TTS 也公开了参考音频零样本克隆和 ONNX CPU 推理入口，且有中文/粤语/四川话支持；但模型与代码的许可范围需要按具体模型仓库及 checkpoint 单独核对。因此先列为备选，不在许可证和运行环境核验前接入。

**重要限制：** 目前仍没有确认可由用户现有账户直接启用、零付费、国内网络可访问且资源足够的在线推理主机。MOSS 的 CPU 能力不等于免费托管额度。不得因此填写虚假的线上 TTS 地址或宣称配音已上线。
