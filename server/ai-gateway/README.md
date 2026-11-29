# 小智视频 AI 网关（阿里云百炼）

首个适配器使用百炼 OpenAI 兼容 Chat Completions API。网页不得直接持有百炼 API Key；密钥只允许放在服务端环境变量中。

## 服务端环境变量

- `AI_GATEWAY_ENABLED`：必须显式设置为 `true` 才会开放聊天路由；默认关闭，即使误配置 API Key 和访问令牌也不会调用模型。
- `DASHSCOPE_API_KEY`：与 Base URL 对应的百炼 API Key。
- `BAILIAN_BASE_URL`：必须显式配置与 API Key 所属地域/业务空间匹配的 OpenAI 兼容 Base URL，格式为 `https://<WorkspaceId>.<region>.maas.aliyuncs.com/compatible-mode/v1`。未配置时网关拒绝请求，不再回退到旧 DashScope Host；只允许 HTTPS 的阿里云 `*.maas.aliyuncs.com` 业务空间域名，避免把 API Key 发往任意第三方地址。
  - 北京按量计费生产环境优先使用业务空间专属 Host：`https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`。
  - 仅在确认 Key 类型、地域和计费方案匹配时才使用对应 Base URL。Token Plan、Coding Plan 和按量计费 Key 的地址不能混用。
- `AI_GATEWAY_ACCESS_TOKEN`：至少 32 字节的高强度随机网关访问令牌。未配置或长度不足时，聊天接口关闭；令牌只保存在服务端，不得写进前端代码、网页配置或公开仓库。
- `AI_GATEWAY_HOST`：监听地址，默认 `127.0.0.1`。只有在部署环境已配置访问令牌、网络入口和限流保护后，才可显式设置为外部监听地址。
- `BAILIAN_ALLOWED_MODELS`：可选，逗号分隔模型白名单；默认只允许 qwen3.7-plus 与 qwen4-max；当前先以 qwen3.7-plus 作为默认候选，qwen4-max 仅作备用。新增模型必须先核对账号免费额度、API Key 类型、业务空间地域和接口兼容性，并加入测试。
- `PORT`：可选，默认 9000。

## 运行

```bash
node server/ai-gateway/server.mjs
```

健康检查：`GET /api/ai/health`。内部通用文本生成：`POST /api/ai/chat`，必须携带 `Authorization: Bearer <AI_GATEWAY_ACCESS_TOKEN>`，且只允许服务端到服务端调用。`POST /api/ai/merchant-script` 当前明确返回 503 并保持关闭；只有在已把真实商家会话、CSRF 校验、持久化原子额度预留/结算和审计完整接入 HTTP 路由后，才允许开放。

## 安全与费用边界

- 聊天接口默认关闭：只有 `AI_GATEWAY_ENABLED=true` 才会进入认证流程；默认关闭时直接返回 503，即使已配置 API Key 和访问令牌也不会调用模型。开启后，未配置 `AI_GATEWAY_ACCESS_TOKEN` 返回 503，未通过 Bearer 认证返回 401。
- 网关内置每 IP 每分钟 10 次的基础内存限流（最多保留 5000 个活动计数桶）、64 KiB 请求体上限、只接受 JSON 请求、单次最多 1000 输出 Token 的上限；Bearer 令牌比较使用常量时间比较。HTTP 请求/请求头/Keep-Alive 均设置超时，并添加 `nosniff` 与 `no-referrer` 响应头。
- 多实例部署时还需在 API 网关/WAF/反向代理层配置共享限流、用户身份认证、每日费用/Token预算、告警与日志脱敏；不要把单实例内存限流当作完整的生产级成本控制。
- 上游错误不向客户端透传原始内容，避免泄露服务商响应细节；畸形 JSON 返回 400，错误 Content-Type 返回 415，超大请求返回 413。
- 当前网关访问令牌是服务端到服务端的部署保护，不是终端用户登录系统。不得把同一个令牌嵌入网页让所有商家共用；接入商家端前必须先建立独立用户身份、会话与服务端授权/配额体系。
- 任何模型调用都可能产生费用。用户在 2026-11-29 的百炼免费额度页面确认有 130 个模型显示免费额度，其中 qwen3.7-plus 与 qwen4-max 各显示剩余 1M Token，并已开启对应的“免费额度用完即停”。该页面还说明中国内地业务空间共享免费额度。真实调用前仍须核对 API Key 类型、业务空间/地域、专属 Base URL 与免费额度适用规则；免费额度用完即停必须保持开启。不得因页面有额度就默认所有 Key/模型/地域组合都免费。
- GitHub Pages 是静态托管，不能运行 Node 服务。部署需要单独的服务端；当前不要求购买域名或服务器。
- 本网关目前只支持文本生成；中文配音、图片生成、视频生成尚未接入。

## 商家脚本 AI 输出契约

- `merchant-script.mjs` 提供商家 brief → system/user messages 转换，以及模型 JSON 输出校验。脚本契约和模拟上游测试已完成，但 HTTP 商家路由当前被显式关闭并返回 503；尚未将认证会话和持久化额度账本接入路由。
- 输入字段会先检查对象结构、字段类型和原始 Unicode 字符长度；错误类型或超长字段直接返回 400，不会静默转成字符串或截断后继续请求。商家名称与行业为必填。提示词明确禁止虚构价格、优惠、资质、销量、排名、地址、营业时间和效果承诺。
- 输出必须包含标题、开场钩子、旁白、行动引导和 3–8 个镜头；字幕每条最多 48 个 Unicode 字符，镜头时长限制为 2–12 秒，旁白最多 480 个 Unicode 字符。
- 模型输出必须通过 JSON 和字段校验后才能交给后续时间线适配层；失败时应显示失败状态，不得将无效输出当成成功。
- `src/merchant-ai-script-adapter.js` 将通过校验的 AI 脚本映射为 `role/caption/tip/durationSeconds`、字幕数组和旁白字段；原始字段超长会拒绝，不会静默截短。`src/auto-workflow.js` 已增加可选 JSON 导入入口，可把已校验的模型输出应用到商家镜头选择、字幕、旁白、片尾引导语和时间线镜头时长；商家素材仍必须由用户上传，视觉描述只是拍摄建议。网页入口目前仍只接收粘贴的 JSON，不调用服务端脚本路由。商家路由现已 fail closed，即使通用网关启用且 Bearer 令牌有效也固定返回 503，直到独立用户身份/会话、CSRF、持久化原子配额、成本上限与审计真正接入 HTTP 层。新增适配器、工作流和契约 mock 回归测试。


## 商家额度策略契约（尚未接入生产请求）

`quota-policy.mjs` 提供纯函数 `evaluateAiQuota`，用于未来接入已验证商家会话后的服务端授权决策。默认策略为每商家每日最多 20 次请求、每日预留 Token 上限 12,000、单次最多 1,000 Token，并限制模型白名单。策略遇到缺少可信商家身份、缺少可信用量记录、非法策略或超限时一律拒绝（fail closed）。

**重要：这只是可测试的策略契约，不是已经生效的生产配额。** 当前项目尚无商家身份提供方、持久化用量账本或原子扣额数据库；不能把浏览器提交的商家 ID 当作可信身份，也不能用单实例内存 Map 宣称实现每日限额。真实开放前必须由服务端验证会话，并在持久化存储中以事务/原子操作预留额度；模型调用失败时还需定义可审计的额度结算/回滚规则。当前路由不会因新增此模块而开放。


## 商家会话验证器（尚未接入路由）

`session-auth.mjs` 提供服务端 HMAC-SHA256 短期会话签发与验证、过期/签发时间/发行方/受众校验、CSRF 双提交值比较，以及 `HttpOnly; Secure; SameSite=Strict` Cookie 属性生成。会话携带随机唯一 sid 和 key ID；验证端可通过 keyring 同时接受当前与过渡期旧密钥，完成密钥轮换。验证器还可注入可信撤销 ID 集合，命中后拒绝已撤销会话。签名密钥至少 32 字节，默认会话有效期 1 小时（允许配置 60 秒至 24 小时），验证器失败时拒绝认证。会话签发函数只应在上游身份提供方已成功验证用户后调用；它本身不校验密码、短信验证码或第三方身份。会话主体只能来自服务端已验证身份，不能来自浏览器提交的商家 ID。

**当前仅为独立验证器与测试，不是已上线的登录系统。** 项目尚未确定身份提供方、会话签发端点和持久化撤销存储；当前仅提供 keyring 与撤销集合的注入接口，尚无持久化密钥管理或跨实例撤销传播。当前 API 路由仍使用服务端部署令牌，未接入此验证器。接入前需选定真实身份来源并实现安全的签发、轮换、撤销和审计流程，不能自行伪造商家会话或把签名密钥发给前端。


## 持久化额度账本适配器契约（尚未连接数据库）

`quota-ledger.mjs` 定义 `reserveAiQuota`、`settleAiQuota` 和 `releaseAiQuota` 服务端调用契约。预留操作要求存储适配器实现 `reserveAtomic`，在同一个数据库事务/原子操作中检查商家每日请求数与 Token 预算、处理幂等 requestId 并记录 pending reservation；模型返回并取得实际用量后调用 settle。只有服务端能明确证明上游在执行前拒绝、且绝不计费时才允许 release；网络中断、超时、进程崩溃、响应解析失败或用量缺失都属于结果不确定，必须保留 pending 并进入人工对账，不能推断为未计费。结算与释放必须只能完成一次，且不得允许实际 Token 超过预留额度。

本仓库当前只包含适配器接口与测试用原子存储模拟，不包含 PostgreSQL/Redis 等真实持久化实现，也没有把它接入 AI 网关路由。缺少存储适配器时一律拒绝预留（fail closed）。测试中的内存模拟仅用于验证契约和并发行为，不是生产配额系统。下一步必须选定并实现真实事务型存储、处理进程崩溃后的 pending reservation 清理/对账，再把身份验证、配额预留、模型调用和结算串联起来。


## PostgreSQL 额度账本适配器（需部署方显式接入）

`postgres-quota-store.mjs` 提供 pg Pool-compatible PostgreSQL 事务适配器，使用每日额度行 `SELECT ... FOR UPDATE` 串行化同一商家/日期的预留操作，并在事务内检查请求数和已用/待结算 Token、写入幂等预留记录。结算与释放也分别锁定预留记录，并通过事务完成额度计数更新和状态终结。SQL schema 位于 `migrations/001_ai_quota_ledger.sql`。

该模块不会创建数据库连接，也不会读取连接串；调用方必须显式注入 PostgreSQL Pool，并先人工审核、执行迁移。仓库没有新增 pg 依赖，也没有连接用户的现有数据库。测试使用模拟 Pool 验证 SQL 调用顺序、参数化、锁/事务边界、超额结算拒绝、回滚与连接释放；这不是实际 PostgreSQL 集成测试。上线前必须在目标 PostgreSQL 版本执行迁移并做真实并发/故障恢复测试，配置最小权限数据库账号，并监控长期 pending 预留及进程崩溃后的对账。


适配器的事务锁顺序统一为“每日额度行 → 预留记录行”：预留、结算和释放均按此顺序获取锁，避免不同操作采用相反锁序造成死锁。相同商家与 requestId 的 pending 重试会复用原 reservation，不会重复增加请求数或 Token 预留；已终结的 requestId 不允许再次执行。

### 可选真实 PostgreSQL 集成测试

`scripts/test-postgres-quota-integration.mjs` 支持在隔离测试数据库中执行真实 PostgreSQL 迁移、并发额度预留、幂等重试、结算和释放测试。默认未设置 `XIAOZHI_QUOTA_TEST_DATABASE_URL` 时会明确跳过，不建立任何数据库连接。启用时，脚本会先检查数据库名必须以 `_test`/`_testing` 结尾或等于 `xiaozhi_quota_test`，随后只在随机隔离 schema 中建表，结束后删除该 schema。该可选测试需要运行环境自行提供 `pg` 包和专用测试数据库；不得把生产数据库或用户业务数据库作为测试目标。CI 默认不配置连接串，因此不会连接外部数据库。

### Pending 预留对账

`operations/pending-reservations.sql` 是只读对账报表，可用于检查超过指定时间仍处于 pending 的额度预留及对应每日计数。它不会自动释放预留。进程崩溃、客户端断开或上游超时并不能证明模型未执行；只有通过服务商请求记录/明确失败结果确认未产生调用后，运维人员才可按审计流程处理。若无法确认上游结果，应保留 pending 并人工核对，不能为了释放额度而猜测。

### 上游异常与额度安全

`runQuotaProtectedAiRequest` 对上游异常采用保守策略：默认把网络错误、超时和其他无法确认的异常视为“上游结果未知”，保留 pending 预留以待对账；只有调用方显式提供 `isDefinitelyNonBillableError` 并确认错误代表服务商在执行前拒绝且不会计费，才释放额度。不得仅根据 HTTP 5xx、客户端超时或连接断开自动释放。该 helper 仍未接入 `server.mjs` 的生产路由。

### 百炼用量字段

`callBailianChat` 会保留并校验兼容接口返回的 `usage.prompt_tokens`、`usage.completion_tokens` 和 `usage.total_tokens`，统一映射为 camelCase；任一字段缺失、非安全整数或为负数时，`usage` 返回 `null`，不得把缺失用量按零 Token 结算。该数据提取目前仅用于接口契约与 mock 测试，尚未接入生产配额账本；未来受保护调用必须要求有效 `totalTokens`，否则保留 pending 并人工对账。


### Merchant session revocation lifecycle

- `session-lifecycle.mjs` checks signed cookie + CSRF and then consults a durable `sessionStore.isRevoked(sessionId)`; missing or unavailable revocation storage fails closed.
- Logout helper `revokeMerchantSession` validates the current session, persists its session ID until its expiry, and returns a Secure/HttpOnly/SameSite=Strict cookie-clearing header.
- `postgres-session-store.mjs` is a dependency-injected Pool adapter. Migration `002_merchant_session_revocations.sql` creates the revocation table; migrations are not run automatically.
- The authenticated merchant request composition now requires this session store before quota reservation or provider invocation.
- These are server-side primitives and tests only. No login/OTP identity provider, HTTP login/logout route, live database connection, migration execution, or public merchant access has been enabled.


### 手机验证码身份提供方边界（尚未接入）

`merchant-otp-auth.mjs` 定义服务端 OTP 验证边界：调用方必须显式注入可信 `identityProvider.verifyOtp`，只有提供方返回明确验证成功、已映射的商家主体 ID 和匹配手机号后，才签发短期会话。手机号只接受中国大陆手机号（支持 +86 前缀），验证码格式与 challenge ID 会先校验。提供方缺失、异常、验证不通过或身份字段不匹配时均 fail closed。

该模块**不会发送短信、生成验证码、保存验证码或自行验证 OTP**；也不信任浏览器提交的 merchantId。项目尚未选择/接入短信身份服务、发送验证码端点、挑战码存储、发送频率限制、手机号绑定/商家账号映射或登录 HTTP 路由。当前仅为可测试的服务端适配边界，不代表手机号登录已上线；在真实提供方和反滥用控制完成前，不得开放登录入口。


### OTP 验证尝试限流（尚未接入 HTTP 路由）

`merchant-otp-auth.mjs` 在调用身份提供方之前，要求注入原子限流存储和至少 32 字节的 HMAC 密钥；手机号和客户端 IP 只以带密钥摘要交给限流存储，挑战 ID 不以明文存储。缺少限流存储/密钥或数据库异常时拒绝验证，达到限制时返回 429。默认 PostgreSQL 适配器按手机号每 10 分钟 5 次、挑战每 10 分钟 5 次、IP 每 10 分钟 20 次限制，并在事务中按固定顺序更新 bucket。迁移位于 `migrations/003_merchant_otp_rate_limits.sql`。

`postgres-otp-rate-limit-store.mjs` 需要部署方显式注入 Pool，迁移不会自动执行；当前只有模拟 Pool 契约测试，没有真实数据库或并发压力测试。限流密钥必须由部署环境安全管理和轮换。挑战码发送、挑战生命周期、短信供应商限流与账单监控仍未实现；该模块没有发送短信，也未接入任何真实服务。


### TCP 对端 IP 解析边界

`trusted-peer-ip.mjs` 只从 Node socket 的 `remoteAddress` 读取 TCP 对端地址，并校验 IPv4/IPv6；会规范化 IPv4-mapped IPv6。它刻意不读取 `X-Forwarded-For`、`Forwarded` 或任何客户端请求头，因此客户端不能靠伪造头部更换 OTP 限流 IP。HTTP adapter 应从实际请求 socket 调用此 helper，并把返回值传给 OTP 登录组合层；返回 null 时必须拒绝登录。若部署在反向代理后，当前 helper 会得到代理的 TCP 地址，不能直接把外部转发头接进来；应另行实现经过审计的代理地址 allowlist 与单跳/多跳解析策略，并测试代理覆盖外部传入头部。该 helper 尚未接入 `server.mjs`，不构成已上线的网络边界。

### OTP 限流的客户端 IP 信任边界与清理

OTP 登录现在要求调用方提供一个经过部署入口规范化的真实客户端 IP（IPv4/IPv6）；缺失或格式不合法时直接 fail closed，不再跳过 IP 限流。部署时只能从可信反向代理/负载均衡器提取客户端地址，必须覆盖并忽略外部用户自行提交的 `X-Forwarded-For` 等头部；不能把任意请求头直接传入 `clientIp`，否则攻击者可伪造 IP 绕过限制。手机号/IP 摘要密钥应由服务端秘密管理，所有应用实例使用一致的密钥版本，并规划轮换。

限流表会持续累积历史 bucket；`operations/cleanup-otp-rate-limit-windows.sql` 提供保留 24 小时后的清理语句，应由受控维护任务执行，不要放在登录请求路径中。当前限流适配器和清理脚本仍未接入线上数据库；数据库迁移未执行，也没有真实并发压测或短信发送端点。


### OTP 挑战一次性消费契约（身份提供方必须实现）

`authenticateMerchantWithOtp` 会明确要求身份提供方以 `consumeChallenge: true` 验证挑战，并且只有提供方返回 `verified: true`、`consumed: true`、可信商家 ID 和匹配手机号时才签发会话。仅返回“验证码正确”而没有确认挑战已原子消费的提供方会被拒绝。这样重复提交同一 challenge 的防重放责任明确落在身份提供方的原子存储操作中，而不是依赖应用进程内存。

身份提供方仍必须实现：挑战绑定规范化手机号、服务端生成不可预测 challenge ID、验证码安全哈希存储、短有效期（建议 5 分钟）、单次成功消费、最多 5 次错误尝试、过期清理，以及发送端按手机号/IP限流。验证码明文不得写日志或持久化；挑战 ID 不能由客户端任意生成。当前仓库没有短信发送/挑战创建接口，也没有身份提供方实现，因此这只是强制接口契约，不代表真实短信登录已经可用。


### 商家认证 HTTP 请求体边界（尚未注册路由）

`merchant-auth-http-adapter.mjs` 提供独立的有界 JSON body reader：只接受 application/json、校验 Content-Length 格式、预先拒绝声明超限的请求，并在流式读取时再次按实际字节数限制（默认 8 KiB）。JSON 必须解析为对象，拒绝数组、标量和畸形 JSON；读取异常 fail closed。该 helper 不负责注册路由、解析 Cookie/CSRF、提取客户端 IP 或调用登录 handler。HTTP adapter 必须把失败映射为对应 HTTP 状态，并在调用 handler 前执行此解析。测试覆盖错误 MIME、伪造/超长 Content-Length、实际流超限、分块 body、非法 JSON 和非对象 JSON。 对于声明长度超限的请求，reader 会调用 Node IncomingMessage 的 `resume()` 请求排空剩余数据；对于流式读取中途超限的请求，reader 会继续消费剩余流但丢弃数据，直到迭代结束后返回 413，避免在异步迭代器尚未结束时提前返回并误以为 `resume()` 已可靠排空。实际部署仍必须配置请求头/请求体超时、连接数上限和反向代理 body-size limit，不能把应用层 413 当作完整的 DoS 防护。

### 登录/登出 handler 组合层（尚未注册 HTTP 路由）

`merchant-auth-handlers.mjs` 新增框架无关的 `handleMerchantLogin` 与 `handleMerchantLogout`。登录在调用 OTP 身份提供方之前要求持久化 session store 同时具备 `isRevoked` 和 `revoke` 能力；成功响应仅设置 HttpOnly/Secure/SameSite=Strict cookie，并返回 CSRF token 和过期时间，不向浏览器返回商家 ID。登录/登出响应均设置 `Cache-Control: no-store`。登出必须提交 cookie 与 CSRF token，只有数据库持久化撤销成功后才清除 cookie；存储不可用或 CSRF 不匹配时不会假装登出成功。

这是可由后续 HTTP server adapter 调用的组合层，不是已开放的登录 API：没有短信发送/挑战创建端点、没有真实 OTP provider、没有线上 session store，也没有在 `server.mjs` 注册路由。调用方仍必须从可信反向代理解析 `clientIp`，并正确处理 cookie 与 CSRF token。商家 AI 路由保持关闭。


### 商家登录到配额请求的端到端组合测试

`scripts/test-merchant-auth-flow.mjs` 使用模拟 OTP 身份提供方、模拟持久化会话撤销存储和模拟原子配额账本，验证完整顺序：验证码身份验证 → 签发安全会话 → 会话认证 → 配额原子预留 → 模拟模型响应 → 按实际 Token 结算 → 持久化登出撤销 → 同一会话再次请求被拒绝，且不会触碰配额账本。该测试已加入构建链。

**测试边界：** 这是本地模拟的模块组合测试，不代表真实短信、真实 PostgreSQL、真实百炼调用或生产 HTTP 路由已打通。当前 `server.mjs` 仍未注册这些登录/登出/商家配额组合处理器；商家脚本路由继续固定返回 503。部署、迁移、短信服务和任何付费模型调用均未执行。

### 登录/登出 HTTP 适配器（仍未注册到公网 server 路由）

`handleMerchantAuthHttpRequest` 将 POST `/api/merchant/login` 与 POST `/api/merchant/logout` 映射到既有组合处理器。登录请求先经过 8 KiB 有界 JSON reader，再从 Node socket 的 TCP 对端提取 IP；不接受客户端转发头作为 IP。登出从 `x-csrf-token` 和 Cookie 请求头读取凭据。未知方法/路径返回 404，输入错误使用明确状态码，处理器异常统一 fail closed 为 503。该函数只返回标准化的 statusCode/headers/body，不直接写 socket、不创建 HTTP server，也没有接入 `server.mjs`，所以当前仍不是可公网访问的登录接口。部署接入前还必须完成可信反向代理策略、Origin/Fetch Metadata 防跨站请求验证、持久化存储真实集成测试及运维审计。


### 商家认证请求的同源保护

HTTP 适配器现在要求部署方显式注入精确的 `allowedOrigin`（必须是规范化 origin，例如 `https://studio.example.com`），并要求请求 `Origin` 与之完全一致；若浏览器提供 `Sec-Fetch-Site`，只接受 `same-origin`。缺少配置、缺少 Origin、Origin 不匹配或 Fetch Metadata 显示跨站/仅同站时均返回 403。该策略不替代 Cookie 的 SameSite 属性、CSRF 双提交验证、CSP 或反向代理配置；部署时必须将 allowedOrigin 固定为真实前端 origin，不能从请求头动态推导，也不能使用通配符。测试覆盖跨源 Origin 与非 same-origin Fetch Metadata 拒绝。

### PostgreSQL 额度事务等待上限与状态终结保护

`postgres-quota-store.mjs` 为每笔额度事务设置事务级 `lock_timeout` 与 `statement_timeout`：默认锁等待 2 秒、单条 SQL 15 秒；可通过构造参数 `{ lockTimeoutMs, statementTimeoutMs }` 调整，锁等待允许 100–60,000 毫秒，语句执行允许 100–120,000 毫秒。配置通过事务内 `set_config(..., true)` 生效，不会修改连接池会话的长期设置。超时或 SQL 失败会触发回滚并释放连接；部署方仍应设置连接池获取超时、连接空闲回收与服务端请求总超时。

结算和释放现在都要求额度计数器更新与预留记录状态更新各自恰好影响一行；如果计数器已更新但预留状态无法终结，整个事务回滚，避免出现“额度已扣/释放、预留仍 pending”的半完成状态。当前相关回归测试使用模拟 Pool，真实 PostgreSQL 锁等待、语句超时和故障注入仍需在专用隔离测试库验证；CI 未配置数据库连接串时会跳过真实集成测试。
