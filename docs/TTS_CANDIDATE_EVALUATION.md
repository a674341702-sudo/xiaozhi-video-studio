# 中文 AI 配音候选评估：MOSS-TTS-Nano

更新日期：2026-11-28  
状态：**候选研究，未集成，未通过中国大陆网络与安卓真机验收**

## 初步结论

MOSS-TTS-Nano 值得继续做独立实验，但目前不能直接放进小智视频正式工作流。它有 ONNX CPU 和浏览器方向的实现，也提供 Android ONNX Runtime 示例；然而“模型参数约 1 亿”不代表下载包只有 100 MB。官方模型仓库包含多个 ONNX 图和外部权重文件，单个权重文件已经达到数百 MB 级别。模型与音频 tokenizer 还需要配套下载。

## 已核实的技术事实

- 官方源码仓库：https://github.com/OpenMOSS/MOSS-TTS-Nano
- 官方 ONNX 模型卡：https://huggingface.co/OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX
- 官方仓库说明 ONNX CPU 推理不需要 PyTorch，并提供 onnxruntime / onnxruntime-web 方向；模型缺失时，默认流程会从 Hugging Face 下载 TTS 模型和音频 tokenizer。
- 官方 Android 示例：examples/android_onnx_runtime。示例刻意保持最小化，模型文件放在 APK 外部；演示使用预先 token 化的短文本。自定义文本还需要 SentencePiece 兼容实现或预处理步骤，因此它不是可直接嵌入产品的完整 Android TTS 模块。
- 官方仓库/模型卡标示 Apache-2.0；集成前仍须保留许可证与第三方依赖声明。
- ModelScope 国内模型页可查到 openmoss/MOSS-TTS-Nano，页面标注 Apache-2.0、中文等多语言支持，模型下载体积约 237.81 MB；但这是 PyTorch 模型页，不等于已经有可直接用于网页的 ONNX 发行包，也不能替代配套音频 tokenizer 的核验。
- Hugging Face 页面列出的 moss_tts_local_shared.data 单个文件大小为 230 MB。另一个镜像页面列出的 global shared 文件为 441 MB；该镜像不是官方国内分发渠道，不能当作国内可用性证明。
- 模型推理还依赖 MOSS-Audio-Tokenizer-Nano-ONNX。必须把 tokenizer 的完整文件清单、体积、许可证和实际加载要求一并纳入评估，不能只算 TTS 主模型。

## 当前阻塞项

1. **国内下载来源未验证**：尚未确认官方模型及配套 tokenizer 存在稳定、可合法使用的中国大陆镜像或免费托管方案。禁止客户端首次运行时请求 Hugging Face。
2. **手机资源开销未知**：尚未在目标 Android 手机测量下载总量、峰值内存、CPU 占用、合成耗时、发热和连续生成稳定性。
3. **浏览器端集成未验证**：需要确认 ONNX Runtime Web 的实际模型输入输出、外部权重加载、WASM/WebGPU 兼容性，以及目标浏览器内存限制。
4. **Android 示例不等于网页集成**：官方 Android 示例是原生 ONNX Runtime smoke test；自定义中文文本还需补齐 tokenizer 路径。不能把它描述成现成的浏览器组件。
5. **语音质量未实听**：必须用真实中文商家文案试听，检查普通话自然度、数字/地址/菜名读法、断句和语速。

## 小智视频的集成门槛

只有全部满足以下条件，才进入产品工作流：

- 找到可核验、普通中国大陆网络可稳定访问的模型与 tokenizer 下载来源；无海外回退。
- 完整列出所有模型文件、总下载量、SHA-256 校验值、许可证与依赖。
- 模型按需下载，显示总大小/进度，支持暂停、继续、失败重试和删除；默认不自动下载数百 MB 文件。
- 在目标 Android 手机和 Chrome/微信浏览器分别完成模型加载与合成测试。
- 验证中文文本前处理、语音输出采样率、音量、WAV 编码和现有视频配音轨兼容。
- 生成失败时明确提示，并保留手机录音/上传音频备用路径。
- 不新增未经用户同意的收费 API、云服务器、对象存储或流量费用。

## 下一步实验顺序

1. 先研究官方 browser ONNX manifest、运行时输入输出和完整模型文件清单，不下载大模型。
2. 核对配套 tokenizer 模型文件及体积，检查是否有可信国内分发源。
3. 如果国内来源仍未确认，暂停网页端集成，继续保留录音备用方案。
4. 只有下载来源和设备资源评估通过后，才建立独立 TTS 实验页；不影响当前视频生产线。

## 产品文案边界

当前可说：“支持生成配音稿、手机录音和导入已有中文配音文件。”

当前不可说：“已经支持自动 AI 配音”“无需网络即可直接生成普通话”“已通过中国大陆网络测试”。


## 第二轮核验：官方 ONNX 浏览器路线（2026-11-29）

本轮核验了官方 ONNX 模型卡与 MOSS-TTS-Nano-Reader 仓库，结论比“只有 Android 示例”更进一步，但仍不足以直接接入小智视频。

### 已确认

- 官方 ONNX 模型卡明确列出 ONNX Runtime Web 浏览器后端，且模型卡标注 Apache-2.0。
- TTS ONNX 仓库不只是一个模型文件：包括 prefill、decode-step、local decoder、cached-step、fixed sampled frame 多个 ONNX 图，另有 global/local external weight、SentencePiece 的 tokenizer.model、浏览器元数据和 PoC manifest。
- 主 TTS 仓库要求同时准备 TTS ONNX 仓库和独立的 MOSS-Audio-Tokenizer-Nano-ONNX 仓库；后者负责音频 codec 的 waveform encode/decode。只镜像主 TTS 权重是不完整的。
- 官方 Nano Reader 提供浏览器端 ONNX PoC / Chrome、Edge 扩展路线；其 README 的快速路径建议把两个 ONNX 仓库预下载到扩展 models 目录，也提供自动下载准备流程。
- Nano Reader 的常规扩展使用说明仍包含本地 Python 服务、桌面 Reader 和 Chrome/Edge 扩展工作流。不能将它描述成已经验证可直接嵌入手机网页的纯前端 SDK。
- 官方文档说明 Android ONNX 示例目前使用预先 token 化的短文本；这不是商家任意中文文案输入的完整移动端产品实现。

### 对小智视频的技术判断

1. **路线可行性提高，但国内交付仍未解决。** 官方存在浏览器 ONNX PoC，证明方向值得做；其模型仓库仍是 Hugging Face 下载来源。必须先验证可信国内镜像或由项目自有、可持续且免费额度明确的静态资源分发，禁止把客户端首启下载指向 Hugging Face。
2. **不能把 0.1B 参数当作总下载体积。** TTS 图与 external data、tokenizer、音频 codec 模型必须一起盘点。拿到完整文件列表、每个文件字节数和 SHA-256 后才能给商家显示下载大小。
3. **先移植最小 PoC，不复制整套 Reader。** Reader 面向桌面 Chrome/Edge 扩展，且仓库 README 对许可证表述为跟随根 LICENSE、尚未发布 LICENSE 时不应视为已获再分发许可。可研究其技术实现，但不直接复制其 UI/代码进入产品，除非逐项核对实际 LICENSE、子模块和第三方资产许可。
4. **浏览器模型加载必须全本地。** Worker、ONNX Runtime Web WASM、模型 ONNX 图、external data、tokenizer、音频 codec 都要同源部署；测试需拦截非本站请求并在断网后重复加载。不能把“本地推理”误写成“无需联网下载”。
5. **手机端另设门槛。** 至少验证 Android Chrome 和微信内置浏览器：模型下载/缓存、OPFS 或 IndexedDB 配额、内存峰值、连续生成、音频播放与导出。桌面扩展或 Android 原生 smoke test 均不能替代这两项验收。

### 更新后的下一步顺序

1. 从官方 PoC manifest 读取全部资源路径、模型输入输出和 external data 关系；先只读清单，不下载大权重。
2. 核验 TTS 与 Audio Tokenizer 两个 ONNX 仓库的完整文件列表、许可证、总字节数、量化变体与 SHA-256。
3. 评估可持续的国内免费分发路径；若没有明确可用方案，继续暂停模型下载和正式集成。
4. 在独立实验目录实现同源资源加载与网络拦截，不改现有商家生产工作流。
5. 只有桌面浏览器 PoC、安卓 Chrome、微信浏览器和中文试听全部过关，才考虑开放产品入口。

参考：
- https://huggingface.co/OpenMOSS-Team/MOSS-TTS-Nano-100M-ONNX
- https://github.com/OpenMOSS/MOSS-TTS-Nano
- https://github.com/OpenMOSS/MOSS-TTS-Nano-Reader


### Reader 扩展清单补充核验

进一步读取官方 Reader 的 `extension/manifest.json` 后，确认它声明了对 `huggingface.co`、`*.huggingface.co`、`*.hf.co` 的 host permissions，并将 ONNX Runtime WASM 文件作为扩展可访问资源。其快速 PoC 的模型准备流程也会自动下载模型。

这意味着：
- “推理发生在浏览器本地”不等于“运行时完全不访问海外站点”。
- 不可直接照搬官方 Reader 扩展清单或默认模型准备流程到小智视频。
- 我们的实验必须自行管理模型资源来源，并在 Playwright/浏览器网络层阻断所有非本站请求；离线加载第二次启动也必须成功。
- Reader 的桌面扩展路线不能作为 Android Chrome 或微信内置浏览器兼容性证据。
