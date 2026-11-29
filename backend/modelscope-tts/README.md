# 小智视频统一中文 AI 配音服务

网页与 APK 共用同一个 HTTPS 配音接口。商家设备只发送文案和音色 ID，不下载模型、不上传私人参考录音。

## 第一版路线：Kokoro-82M-v1.1-zh（2 女声 + 2 男声）

本分支已把第一版推理适配器切换为 Kokoro 中文预设音色，通过本机 yovoice/audio.cpp CPU 服务生成 WAV，再由 FastAPI 统一代理给网页。选它的原因是它原生提供大量普通话男女声，不需要先采集和克隆真人录音。

固定的四个小智音色 ID：

| 小智视频音色 | Kokoro speaker ID | 性别 |
| --- | --- | --- |
| 温柔女声（默认） | `zf_001` | 女 |
| 清晰女声 | `zf_002` | 女 |
| 沉稳男声 | `zm_009` | 男 |
| 阳光男声 | `zm_010` | 男 |

上表的性别前缀与 speaker ID 来自 Kokoro 中文模型目录；“温柔/清晰/沉稳/阳光”是小智视频的产品展示标签，尚未完成真人试听评分，后续试听后可以调整对应关系。Kokoro 1.1-zh 有 100 个中文音色和 3 个英文音色，Q8 GGUF 模型文件约 255 MB；模型卡标注 Apache-2.0，包内还包含 eSpeak NG、Misaki、jieba、pypinyin 等资源及各自许可证，商用发布时必须一并保留和核对。

模型来源：ModelScope `leemysw/yovoice-model`，模型 ID `kokoro-1.1-zh-q8`。
上游推理服务：`leemysw/yovoice` v0.9.0 CLI，基于 audio.cpp。
上游文档：
- https://modelscope.cn/models/leemysw/yovoice-model
- https://github.com/leemysw/yovoice
- https://github.com/leemysw/yovoice/blob/main/docs/api_zh.md
- https://github.com/leemysw/yovoice/blob/main/docs/models_zh.md

**注意：** Kokoro 使用内置预设声音，不是参考录音克隆；不需要管理员上传四段录音。四个声音必须先完成试听，不能只凭 ID 和性别就认定声音风格完全匹配。

## 当前代码实现

- `app.py`：FastAPI 统一接口。设置 `XIAOZHI_TTS_ENGINE=kokoro` 后，将小智音色 ID 映射为 Kokoro speaker ID，并通过本机 yovoice API 生成 WAV；校验响应格式、时长、静音和无效采样值。
- `start.sh`：准备 CPU 推理引擎，从 ModelScope 下载 Kokoro Q8 模型，启动仅监听本机 `127.0.0.1:8081` 的 yovoice 服务，再启动外部 FastAPI `7860`。
- `Dockerfile`：固定 yovoice v0.9.0 Linux x64 CLI 下载包，并在下载时校验 SHA256；Python 依赖使用清华 PyPI 镜像。
- `src/tts/remote-tts-client.js`：网页端只调用 `/health`、`/v1/tts`；音色 ID 仅接受后端健康检查返回的目录。
- `src/auto-workflow.js`：商家工作台四个音色选项、试听按钮和自动编排复用同一份 WAV 配音。

## 部署步骤（待真实环境验收）

1. 使用本目录 Dockerfile 构建 ModelScope Docker Space。
2. 容器启动时执行 `yovoice setup --backend cpu`，再从 ModelScope 下载 `kokoro-1.1-zh-q8`，之后启动本机 yovoice API 和 FastAPI。
3. 容器健康检查 `GET /health` 只有在 yovoice 服务可连接且模型目录中能找到 `kokoro-1.1-zh-q8` 时，才会公布四个可用音色。
4. 将网页中央配置 `public/xiaozhi-config.js` 的 `ttsEndpoint` 指向已部署的 HTTPS FastAPI 地址。
5. 通过工作台分别试听四种声音，再用完整商家文案生成 WAV，最后导出 MP4 检查人声轨。

部署网络风险需要明确：
- 模型权重通过 ModelScope 源下载，目标是大陆可访问。
- yovoice CLI 包和 audio.cpp 推理引擎由 yovoice 安装程序从 GitHub Releases 获取。当前 Dockerfile 的 CLI 下载地址仍是 GitHub，**大陆网络能否完整下载、ModelScope 构建环境能否访问 GitHub、引擎安装是否成功均未实测**。如失败，需要把固定版本的 CLI 与 CPU 引擎合规镜像到国内可访问的存储后再部署。
- ModelScope Docker Space 是否允许当前免费资源规格、启动时长和模型存储持久化，仍需以账号实际额度为准。不能据此承诺永久免费或零冷启动。

## 接口

`GET /health` 返回 `ready` 和服务端实际可用的 `voice_catalog`。模型未安装或推理服务不可用时，目录为空，不伪装成已上线。

`POST /v1/tts`：

```json
{"text":"欢迎来到小智视频，轻松制作商家宣传视频。","voice":"xiaozhi_zh_f_warm"}
```

成功响应为 WAV。最大文案长度 600 字；服务端按 IP 限流；浏览器端只请求 FastAPI，不直接跨域访问 yovoice 私有 API。

## 验收门槛

- [ ] Docker 镜像构建成功，CLI 和 CPU engine 可在容器内启动
- [ ] ModelScope 模型文件完整下载并校验
- [ ] `/health` 返回 ready=true，目录准确显示 2 女 + 2 男
- [ ] 同一段中文商家文案分别生成四条非静音 WAV
- [ ] 真人试听：普通话发音、自然度、音色差异、数字/地址/菜名读法
- [ ] 30 秒旁白生成耗时、冷启动、内存、并发排队测试
- [ ] 手机网页试听正常，WAV 导入视频轨正常
- [ ] 导出 MP4 后在手机相册/播放器确认人声可听且没有杂音

## 当前状态（不得夸大）

代码已加入 Kokoro 四音色映射、FastAPI 到 yovoice 的代理、容器启动脚本、客户端音色 ID 和自动化契约测试。**目前尚未在真实 ModelScope Space 完成镜像构建、模型下载、在线服务启动、四音色真人试听或 MP4 实测。** 因此现在只能称为“开发分支已接入推理适配代码”，不能称为 AI 配音已经上线。

旧 Hojo 适配代码和上游许可证暂时保留，作为回退/兼容路径；默认 Docker 环境已切换到 Kokoro。
