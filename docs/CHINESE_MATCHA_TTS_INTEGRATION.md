# 中文 Matcha 浏览器端配音接入记录

## 当前状态

- sherpa-onnx Matcha Chinese Baker（modelType=2）已在 GitHub Actions 中成功构建。
- 自动化 Chromium 测试已输入真实中文文本，并检查生成结果为非静音 PCM16 WAV。
- 实验产物：`xiaozhi-matcha-zh-wasm-experiment`，约 129 MiB 压缩包，解压后约 160 MB。
- `src/tts/sherpa-matcha-zh-client.js` 负责 Worker 生命周期、单任务生成、超时和 WAV 转换。
- 商家工作台曾接入实验入口，但因模型训练数据的非商业使用限制，当前入口已禁用；底层Worker客户端与WAV转换代码仅保留为工程实验参考。
- 工作台关闭时会释放 Worker；模型未托管或加载失败时，原有手机录音和上传音频流程仍可使用。
- 以上改动目前只在 `china-mainland-first` 分支和 Draft PR #70 中，未合并、未部署。

## 运行时静态资源目录

接入时需要把同一构建版本的以下文件放在应用同源目录：

```text
public/tts/matcha-zh/
  sherpa-onnx-tts.worker.js
  sherpa-onnx-tts.js
  sherpa-onnx-wasm-main-tts.js
  sherpa-onnx-wasm-main-tts.wasm
  sherpa-onnx-wasm-main-tts.data
```

工作台按 Vite `BASE_URL` 计算 Worker URL。Worker 使用相对路径加载 Emscripten glue、WASM 和预加载模型数据，因此这几个文件必须保持同目录、同版本、同源托管；不要将 Worker 单独放到跨域 CDN。

## 已验证的实验产物 SHA-256

```text
413ad3cc1cc0fbb9838bccb54a343b58dd95a8c9bcb7e7a1a1bbe2dea29e833b  sherpa-onnx-tts.worker.js
27a9c241ba8e9d29241b04401c10bfa8c2b7161cc22b1620994dfed43ae55e0e  sherpa-onnx-tts.js
9409ae0f562342ed7fd204bbd9c9641f6d7b0d21bf838833f7f98416ffa0415e  sherpa-onnx-wasm-main-tts.js
3c2b3402144fb4fbf8015c3cad171c84cca8c1ec4730529052e9421e742f18fc  sherpa-onnx-wasm-main-tts.wasm
7915606d903390a451bf18acc3b0eedd300f19364d1ec3c83417f0e1f10c1acb  sherpa-onnx-wasm-main-tts.data
```

## 发布门槛（当前不可跳过）

1. 选择长期、免费的同源静态资源托管方式；不能依赖 7 天 Actions artifact。
2. 不要把 145 MB 的 `.data` 直接提交到 Git 普通文件或正式网页仓库。
3. 在中国大陆普通网络下逐个验证 JS、WASM、DATA 的下载、Range/缓存行为和完整性；不得仅凭 GitHub Actions 成功就宣称大陆可用。
4. 在真实 Android 手机和微信内置浏览器验证首次加载耗时、内存峰值、生成耗时、音频播放和 MP4 导出稳定性。
5. Matcha Baker训练数据标注为非商业用途；未经权利方明确书面授权，不得用于小智视频商用发布。
6. 所有门槛通过并经用户明确同意后，才合并和部署。

## 已知限制

- 当前模型为单音色实验版，不提供音色选择或声音克隆；其训练数据授权不适用于当前拟议的商业用途。
- 约 160 MB 首次下载对手机流量、存储和内存有明显影响；当前尚未实现可靠的离线模型缓存。
- 自动化 Chromium 成功不等于 Android/微信兼容性通过。
- 工作台入口目前已禁用，并明确提示正在审核授权；不得仅通过托管模型资源重新启用。
