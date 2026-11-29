# 中文 AI 配音模型选型与商用门禁

## 当前决策

Matcha Chinese Baker 浏览器实验已成功生成真实中文 WAV，但不作为小智视频商用模型发布。

原因：该模型训练数据来自 DataBaker 中文语音数据集；模型卡标注该数据集仅限非商业用途。模型本身没有足以覆盖小智视频商业分发场景的清晰独立授权。因此工作台中的 Matcha 入口已禁用。已有 WASM/Worker/WAV 技术实验仅保留作工程参考，不得重新启用模型下载或商用分发，除非取得权利方明确书面许可。

## 优先候选：Kokoro-82M-v1.1-zh-ONNX

候选来源：

- 基础模型：`hexgrad/Kokoro-82M-v1.1-zh`
- ONNX量化模型：`onnx-community/Kokoro-82M-v1.1-zh-ONNX`
- 浏览器 JS 封装：`uzen-zone/kokoro-js` / npm `@uzen/kokoro-js`

初步核验：

- 基础模型页面声明 Apache-2.0，并说明中文训练语料由 LongMaoData 专业数据集公司免费、宽松授权提供。
- ONNX社区量化模型页面声明 Apache-2.0。
- JS封装代码仓库声明 Apache-2.0。
- 量化仓库包含 `onnx/model_int8.onnx` 与 `onnx/model_quantized.onnx`，页面显示单个文件约127MB；`voices/`目录约53.8MB，每个voice约522KB。实际应用可只选择一个中文voice（例如 `zf_001.bin`），避免把全部voice文件放入首屏。
- 最小本地模型包预计只需：`config.json`、`tokenizer.json`、`tokenizer_config.json`、`onnx/model_int8.onnx`、`voices/zf_001.bin`，另加运行时JS/WASM依赖。必须通过实际加载测试确认文件集合完整。
- 目前检索到的魔搭 Kokoro 公开仓库是英文 `onnx-community/Kokoro-82M-ONNX`，尚未找到对应的 v1.1 中文 ONNX 镜像；中文模型需先确认上游再自行上传到魔搭，不能直接把现有英文仓库当作中文模型。
- 浏览器运行路径为 Transformers.js + ONNX Runtime Web，WebGPU优先，WASM可作为回退。
- uzen-zone/kokoro-js 当前中文音素化Golden corpus记录164例、143例匹配、21例已知差异；长尾多音字、分词和文本归一化仍需测试。

授权说明：Apache-2.0是当前页面声明，仍需保存模型、量化转换和voice文件的具体版本、LICENSE/NOTICE及上游来源。商用上线前需核对原始模型、数据集、声线资产和全部依赖的完整授权链；本文件不是法律意见。

## 大陆网络托管方案

不能让商家浏览器直接从 Hugging Face 下载模型。优先评估魔搭 ModelScope：

1. 在魔搭建立公开模型或数据集仓库，上传经授权的ONNX int8文件、所选voice、tokenizer/config和NOTICE。
2. 用普通中国大陆网络的Android手机测试匿名访问、断点续传、Range请求、缓存、跨域和下载完整性。
3. 将资源配置成同源或经过验证的固定域名；下载失败必须保留手机录音/上传音频回退。
4. 只有确认魔搭的公开仓库上传、下载和流量规则适合本项目，且用户可长期免费使用后才选为正式托管。
5. 不依赖GitHub Actions artifact（仅短期保留）、GitHub Release或海外模型CDN作为商家运行时资源。

魔搭是国内模型/数据集社区，官方教程提供模型和数据集上传、下载流程；公开仓库的具体存储、流量和商用规则仍需以当前官方条款及实际账户页面核实，不在未核验前承诺无限免费。

## 端侧验收

- Android Chrome：WebGPU能力检测；不支持时测试WASM fallback；记录首次下载、内存峰值、首句耗时和长文耗时。
- 微信内置浏览器：检查Worker、WebGPU/WASM、音频播放、文件对象、录音回退。
- 首次加载前显示明确下载大小和用户确认；模型加载进度真实显示。
- 下载后校验资源版本/完整性；模型缓存须有容量检测、版本更新和用户清理策略。
- 生成中文与中英混合门店营销文案，重点评测多音字、数字、地址、金额、品牌词、停顿和自然度。
- 生成的WAV必须试听，再进入现有商家视频配音轨。
- 任何失败都不得破坏现有剪辑、背景音乐、录音、上传音频和MP4导出。

## 当前状态

- Matcha模型：构建与CI smoke test通过，但因训练数据非商业授权风险，工作台入口已禁用。
- Kokoro候选：基础模型与ONNX量化页声明Apache-2.0，浏览器JS封装为Apache-2.0；初步许可证和浏览器路线有希望，尚未在本项目构建、尚未完成大陆资源托管和安卓真机测试。
- 不合并PR、不部署正式Pages，直到商用授权、性能、网络和用户确认全部通过。


## Kokoro 本地加载补充核验（2026-11-29）

源码审查发现，上游 `@uzen/kokoro-js` 虽然允许传入本地模型目录，但它导出的配置对象没有暴露 Transformers.js 的 `allowRemoteModels`。仅开启 `allowLocalModels` 不足以作为“绝不访问海外”的证明。小智视频实验必须直接配置底层 Transformers.js 环境，关闭远程模型，并将 ONNX Runtime WASM、模型和 voice 资源全部固定到本站路径；自动化测试还要拦截并断言没有外站请求。

另一个重要修正：ONNX 仓库中的文件名 `model_int8.onnx` 与 wrapper 的 `dtype` 参数不是可随意互换的概念。wrapper 暴露的 dtype 选项包括 `q8`，Transformers.js 文档还列有 `int8`；必须对照该模型仓库实际文件列表和运行库版本，验证文件解析规则。不能只凭文件名/体积认定 int8 模型可用。上游 demo 默认使用 fp32，因此它并未替我们验证 127MB int8 文件。

此外，上游 voice loader 默认使用根路径 `/kokoro/voices`。本项目是 GitHub Pages 项目子路径部署，实验必须使用基于构建 `BASE_URL` 的资源路径，否则可能在 Pages 环境下 404。

因此，当前候选状态仍为“值得验证”，不是“已可集成”。严格离线加载、int8匹配、子路径部署、安卓和微信真机性能全部通过之前，继续禁用正式配音入口。
