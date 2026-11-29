# 小智视频 AI 网关（阿里云百炼）

首个适配器使用百炼 OpenAI 兼容 Chat Completions API。网页不得直接持有百炼 API Key；密钥只允许放在服务端环境变量中。

## 服务端环境变量

- `DASHSCOPE_API_KEY`：与 Base URL 对应的百炼 API Key。
- `BAILIAN_BASE_URL`：OpenAI 兼容 Base URL，必须使用 HTTPS，格式为 `https://<API-Host>/compatible-mode/v1`。未设置时仅为兼容测试回退到旧的 DashScope Host；生产建议配置业务空间专属 Host。网关只允许 `dashscope.aliyuncs.com` 或 `*.maas.aliyuncs.com`，避免把 API Key 发往任意第三方地址。
  - 北京按量计费生产环境优先使用业务空间专属 Host：`https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`。
  - 仅在确认 Key 类型、地域和计费方案匹配时才使用对应 Base URL。Token Plan、Coding Plan 和按量计费 Key 的地址不能混用。
- `AI_GATEWAY_ACCESS_TOKEN`：网关访问令牌。未配置时，聊天接口关闭。
- `AI_GATEWAY_HOST`：监听地址，默认 `127.0.0.1`。只有在部署环境已配置访问令牌、网络入口和限流保护后，才可显式设置为外部监听地址。
- `BAILIAN_ALLOWED_MODELS`：可选，逗号分隔模型白名单；默认只允许 qwen-plus、qwen-turbo、qwen-max、qwen3.8-flash、qwen3.8-max。
- `PORT`：可选，默认 9000。

## 运行

```bash
node server/ai-gateway/server.mjs
```

健康检查：`GET /api/ai/health`。文本生成：`POST /api/ai/chat`，请求头必须包含 `Authorization: Bearer <AI_GATEWAY_ACCESS_TOKEN>`。

## 安全与费用边界

- 聊天接口默认关闭：未配置 `AI_GATEWAY_ACCESS_TOKEN` 时返回 503；未通过 Bearer 认证返回 401。
- 网关内置每 IP 每分钟 10 次的基础内存限流（最多保留 5000 个活动计数桶）、64 KiB 请求体上限、单次最多 1000 输出 Token 的上限。
- 多实例部署时还需在 API 网关/WAF/反向代理层配置共享限流、用户身份认证、每日费用/Token预算、告警与日志脱敏；不要把单实例内存限流当作完整的生产级成本控制。
- 上游错误不向客户端透传原始内容，避免泄露服务商响应细节。
- 任何模型调用都可能产生费用。当前百炼账号显示免费额度为 0，因此不要配置真实 API Key 或开放外部调用，除非用户明确确认费用方案。
- GitHub Pages 是静态托管，不能运行 Node 服务。部署需要单独的服务端；当前不要求购买域名或服务器。
- 本网关目前只支持文本生成；中文配音、图片生成、视频生成尚未接入。
