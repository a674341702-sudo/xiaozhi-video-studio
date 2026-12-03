# SN 智能体 CloudBase 云存储接入说明

当前 CloudBase 环境：`soft-octopus-d2gtilapfb63a731c`

## 先在控制台确认环境模式

进入 CloudBase 环境 → 云存储。确认页面显示的是传统云存储，还是 PG / PostgreSQL 云存储。两种模式的 SDK API 不同，不能混用。

同时进入「身份认证 → 登录方式」，开启「匿名登录」。SN 的浏览器上传只使用匿名登录，不需要商家输入账号密码，也不会把服务端 API Key 放进网页。

在「安全配置 / 安全域名」中添加正式网页实际使用的域名：
- `a674341702-sudo.github.io`

不要使用 `*.github.io` 这种宽泛通配域名。若在本地 Vite 开发时测试，再按实际地址添加当前 `localhost:端口`。

## 如果环境是 PG / PostgreSQL 模式

PG 存储必须先有 bucket。当前前端客户端约定 bucket 名为 `sn-media`，对象路径为 `匿名用户ID/时间戳-随机串.扩展名`。

在 CloudBase 的 PostgreSQL SQL 控制台执行一次以下 SQL，创建私有 bucket 和仅允许用户访问自己目录的策略：

```sql
INSERT INTO storage.buckets
  (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('sn-media', 'SN 商家素材', false, 20971520,
   ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY sn_media_bucket_select
ON storage.buckets
FOR SELECT TO anon, authenticated
USING (id = 'sn-media');

CREATE POLICY sn_media_objects_insert_own
ON storage.objects
FOR INSERT TO anon, authenticated
WITH CHECK (
  bucket_id = 'sn-media'
  AND (storage.foldername(name))[1] = auth.uid()
);

CREATE POLICY sn_media_objects_select_own
ON storage.objects
FOR SELECT TO anon, authenticated
USING (
  bucket_id = 'sn-media'
  AND (storage.foldername(name))[1] = auth.uid()
);
```

说明：
- bucket 为私有，不开放所有人的永久公开读取。
- 上传后生成 1 小时签名 HTTPS 链接，供 HappyHorse 在任务执行时读取首帧。
- 当前限制单张图片最大 20 MB，仅接受 JPG、PNG、WebP。
- 若策略已存在，不要重复创建；先检查策略列表。

## 如果环境是传统云存储模式

确认云存储已开通且默认存储资源存在。传统模式使用 `app.uploadFile()` 和 `app.getTempFileURL()`，不需要创建 PG bucket。

## 代码状态

`src/cloudbase-storage-client.js` 已加入两种模式的客户端实现，默认模式目前设为 `pg`、bucket 为 `sn-media`。确认环境模式后，SN 工作流再选择对应模式。当前还没有把上传动作自动挂到创作按钮上，也没有启动任何 HappyHorse 生成任务。

**不要把 API Key、SecretId、SecretKey 粘贴到聊天或写进前端。** 后续如需云函数服务端保存生成的视频，再在 CloudBase 云函数环境变量中配置服务端 CloudBase API Key。
