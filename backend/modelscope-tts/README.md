# 小智视频统一中文人声服务（当前开发分支）

## 当前实现

- FastAPI 提供 `GET /health`、`POST /v1/tts` 和商家制作计划接口。
- 当前 Docker 默认引擎为 `edge`，通过 Python `edge-tts` 请求 Microsoft Edge 在线神经语音服务，再用 ffmpeg 转成 24kHz WAV。
- 已配置 10 个普通话音色 ID：6 女声、4 男声。音色名称是产品展示标签，仍需逐个试听确认实际音色差异和发音效果。
- 浏览器端通过 `src/tts/remote-tts-client.js` 调用服务；AI 配音 WAV 会导入成片时间线，背景音乐使用现有浏览器端原创配乐逻辑。

## 重要限制（上线前必须解决）

1. **目前没有已部署的公网 TTS 服务地址。** `public/xiaozhi-config.js` 中的 `ttsEndpoint` 仍为空，因此线上网页不会自动生成 AI 人声。
2. Edge TTS 是在线服务，不是本地离线模型。服务可用性、网络可达性、速率限制、长期免费条件及商业使用条款均不能由本项目保证。
3. **中国大陆网络可用性尚未验证。** 不应把 GitHub Actions 中的成功请求等同于昆明商家手机网络可用。
4. GitHub Actions 的容器构建与语音冒烟测试只证明 CI 运行环境能访问服务；不能证明实际部署环境、用户手机或最终 MP4 播放正常。
5. 当前 10 种音色必须全部通过真实在线合成和非静音 WAV 检查；之后仍需手机端试听和完整 MP4 导出验收。

## 配置方式

部署 FastAPI 容器并获得 HTTPS 公网地址后，在 `public/xiaozhi-config.js` 设置：

```js
window.XIAOZHI_CONFIG = Object.freeze({
  ttsEndpoint: 'https://你的服务域名'
});
```

服务端默认 CORS 来源为 `https://a674341702-sudo.github.io`。若正式网页域名不同，部署时设置环境变量 `XIAOZHI_TTS_ALLOWED_ORIGINS` 为实际网页来源（多个来源用逗号分隔）。

Docker 默认监听容器端口 7860。容器需要安装 ffmpeg，依赖清单见 `requirements.txt`。

## 接口

`GET /health` 返回服务状态和实际音色目录。

`POST /v1/tts` 请求示例：

```json
{
  "text": "欢迎来到小智视频，轻松制作商家宣传视频。",
  "voice": "xiaozhi_zh_f_warm"
}
```

成功响应为 WAV 音频。文案最长 600 字；服务端默认每个 IP 每分钟最多 5 次请求。

## 验收清单

- [ ] Docker 镜像构建成功
- [ ] CI 中 10 种音色均生成有效、非静音 WAV
- [ ] 将服务部署到实际可访问的 HTTPS 地址
- [ ] 在中国大陆手机网络访问 `/health` 和 `/v1/tts`
- [ ] 网页端成功读取 10 种音色目录并完成试听
- [ ] 上传商家照片后，自动生成旁白、字幕、原创配乐和镜头编排
- [ ] 导出 MP4，在手机播放器中确认人声清晰、配乐正常、无杂音
- [ ] 检查服务条款、商用许可、调用限额、隐私和成本后再对商家开放

## 状态声明

当前属于开发分支。代码和自动化测试不等于服务已部署。只有服务地址配置完成，并通过大陆手机端试听与 MP4 实测，才能宣称小智视频 AI 人声可用。
