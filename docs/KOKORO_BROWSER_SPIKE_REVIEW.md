# Kokoro 浏览器端实验审查（小智视频）

## 审查结论

Kokoro 是目前值得继续验证的中文端侧 TTS 候选，但**尚不能接入商家正式工作流**。本次只审查上游代码与演示结构，没有向小智视频添加运行时依赖、没有下载/分发模型权重，也没有改变正式版。

上游：
- Runtime：`uzen-zone/kokoro-js`，npm `@uzen/kokoro-js`，仓库声明 Apache-2.0。
- 模型：`onnx-community/Kokoro-82M-v1.1-zh-ONNX`。
- 中文 voice：可先只评估 `zf_001.bin`（女声）和 `zm_009.bin`（男声），每个文件约 522,240 bytes。

## 已从源码确认的实现方式

1. 上游封装使用 Transformers.js 的 `StyleTextToSpeech2Model` 和 `AutoTokenizer`。
2. 浏览器本地模型模式通过 `env.allowLocalModels = true` 开启；上游 demo 把模型 ID 设置为站点本地目录 `/kokoro`。
3. voice 文件由 `voicePath` 单独加载，浏览器通过 fetch 读取；封装有 Cache Storage 缓存 voice 文件。
4. 上游 demo 在 Web Worker 中加载模型并分段生成，把 Float32 音频块转移给主线程播放，避免把推理主流程放在 UI 线程。
5. 封装支持 `model_file_name` 参数，可覆盖 ONNX 文件名；但 int8 文件与具体 dtype/文件名组合必须在独立实验中实测，不能仅凭文件大小推断可加载。
6. 上游 demo 的常量目前使用 `fp32`，其 README 提到的完整模型约 339MB；这与我们希望使用的约127MB int8 文件不是同一条已验证配置。

## 发现的风险与待验证项

- 上游 demo 仓库没有提交完整 ONNX 权重文件，README 仍要求从 Hugging Face 手动下载；因此“demo代码存在”不等于离线包已完整可运行。
- `from_pretrained` 的本地目录、ONNX 文件命名、`model_file_name`、`dtype` 和 Transformers.js 实际解析规则，需要用固定版本做最小化端到端验证。
- 上游 demo 的 WebGPU 检测和 WASM 回退只是浏览器能力分支，不代表微信内置浏览器、不同安卓芯片和低内存设备都可用。
- WASM fallback 可能明显慢于 WebGPU；必须记录模型下载后首句延迟、峰值内存、连续多段稳定性和页面是否被系统杀掉。
- 上游 README 声称本地运行，但模型权重需要应用自行提供；商家运行时不得意外回落到 Hugging Face、jsDelivr 或其他海外地址。
- 语音听感、中文多音字、地址/金额/品牌名读法，必须以实际生成 WAV 试听验收；音素化 Golden 测试通过不能代替音质验收。
- 模型、转换产物、voice 文件和依赖要分别保存来源、版本、许可证及 NOTICE；Apache-2.0声明仍需做完整分发合规核对。

## 小智视频集成门槛

以下全部通过前，不启用正式按钮、不接入商家视频轨道：
- [ ] 锁定 runtime、Transformers.js、ONNX Runtime Web 和模型的精确版本及哈希。
- [ ] 独立最小页完全从同源本地目录加载模型；断网后第二次仍可生成。
- [ ] 验证 int8 模型加载；确认不需要 fp32 339MB 权重，不产生海外请求。
- [ ] Android Chrome 真机测试 WebGPU 与 WASM 两条路径。
- [ ] 微信内置浏览器真机测试 Worker、音频播放、下载缓存和异常恢复。
- [ ] 记录首装下载量、首句耗时、连续生成耗时、内存峰值及失败率。
- [ ] 测试门店营销文案：数字、价格、电话、地址、品牌、多音字、中英混合和长文本。
- [ ] 试听并确认 WAV 导出、视频配音轨合成、MP4 导出完整。
- [ ] 确认中国大陆普通网络可稳定访问资源源站，免费额度/流量规则可持续；否则不采用该托管方式。
- [ ] 所有失败均可回退到手机录音或上传音频，不影响现有剪辑流程。

## 当前执行策略

先做独立、可删除的浏览器 spike，不碰主工作流；先解决“模型文件如何被本地加载”这个技术门槛，再讨论模型托管。ModelScope 中文镜像尚未建立，不能把 Hugging Face 当成商家运行时依赖。任何需要付费的云存储、CDN、推理API或账号升级，都必须先征得项目所有者明确同意。
