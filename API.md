# Telegraph-Image API 文档

> 本文档对应当前部署（fork 定制版），基址示例：`https://tfile.oihome.dpdns.org`  
> 下文用 `{BASE}` 表示你的图床根地址（无末尾 `/`）。

## 目录

- [鉴权](#鉴权)
- [公开接口](#公开接口)
  - [GET /api/config](#get-apiconfig)
  - [GET /api/bing/wallpaper](#get-apibingwallpaper)
  - [GET /file/{id}](#get-fileid)
- [上传接口](#上传接口)
  - [POST /upload](#post-upload)
  - [分片上传总览](#分片上传总览)
  - [POST /api/upload/init](#post-apiuploadinit)
  - [PUT /api/upload/chunk](#put-apiuploadchunk)
  - [GET /api/upload/status](#get-apiuploadstatus)
  - [POST /api/upload/complete](#post-apiuploadcomplete)
- [管理后台接口](#管理后台接口)
  - [GET /api/manage/check](#get-apimanagecheck)
  - [GET /api/manage/login](#get-apimanagelogin)
  - [GET /api/manage/logout](#get-apimanagelogout)
  - [GET /api/manage/upload-pass](#get-apimanageupload-pass)
  - [GET /api/manage/list](#get-apimanagelist)
  - [GET /api/manage/delete/{id}](#get-apimanagedeleteid)
  - [GET /api/manage/block/{id}](#get-apimanageblockid)
  - [GET /api/manage/white/{id}](#get-apimanagewhiteid)
  - [GET /api/manage/editName/{id}](#get-apimanageeditnameid)
  - [GET /api/manage/toggleLike/{id}](#get-apimanagetogglelikeid)
- [错误与限制](#错误与限制)
- [PicGo / 第三方工具](#picgo--第三方工具)

---

## 鉴权

### 上传鉴权（`/upload`、`/api/upload/*`）

当前部署开启了上传密码（仅 `UPLOAD_BASIC_PASS`，无用户名）。任选其一：

| 方式 | 用法 |
|---|---|
| **推荐** Header | `X-Upload-Password: <UPLOAD_BASIC_PASS>` |
| HTTP Basic（密码模式） | `Authorization: Basic base64(":" + password)` 或任意用户名 + 正确密码 |
| 管理后台会话 | 浏览器已登录 `/admin` 后，同域请求可带上 admin 的 Basic Auth |

未带凭证时返回：

```http
HTTP/1.1 401
Content-Type: application/json

{"error":"Upload password required"}
```

### 管理后台鉴权（`/api/manage/*`）

使用 HTTP Basic Auth：

```http
Authorization: Basic base64("<BASIC_USER>:<BASIC_PASS>")
```

未登录时返回 `401`，并带 `WWW-Authenticate: Basic realm="my scope"`。

---

## 公开接口

### GET /api/config

站点配置与部署自检（**不需要鉴权**，不返回密钥）。

**响应示例**

```json
{
  "siteName": "My Image Host",
  "siteTitle": "My Image Host",
  "backgroundImage": "",
  "enableShortUrls": true,
  "uploadRequiresAuth": true,
  "showAdminEntry": true,
  "ready": true,
  "setup": {
    "storage": "ok",
    "storageProvider": "telegram",
    "dashboard": "ok",
    "moderation": "none"
  },
  "problems": []
}
```

| 字段 | 说明 |
|---|---|
| `ready` | 存储配置是否可用 |
| `uploadRequiresAuth` | 是否需要上传密码 |
| `enableShortUrls` | 是否启用短链 |
| `problems` | 配置问题列表（仅状态文案，无密钥） |

```bash
curl -sS "{BASE}/api/config"
```

---

### GET /api/bing/wallpaper

首页背景图数据（Bing），**不需要鉴权**。

**响应示例**

```json
{
  "status": true,
  "message": "操作成功",
  "data": [ /* Bing images[] */ ]
}
```

```bash
curl -sS "{BASE}/api/bing/wallpaper"
```

---

### GET /file/{id}

取回已上传文件。`{id}` 为完整文件 id（含扩展名）或短链 id。

- 图片 / 音视频 / PDF / 常见文本与配置格式：浏览器内联展示（`Content-Disposition: inline`）
- `.exe` 等二进制：通常触发下载
- 文本类扩展包括：`txt`、`yaml`/`yml`、`json`、`md`、`xml`、`toml`、源码扩展等

```bash
curl -sSI "{BASE}/file/<id>"
# 或直接浏览器打开
open "{BASE}/file/<id>"
```

完整 URL = `{BASE}` + 上传接口返回的 `src`。

---

## 上传接口

### POST /upload

整文件一次上传（小文件推荐；网页端对 ≤256KB 走此路径）。

**请求**

- Method: `POST`
- Content-Type: `multipart/form-data`
- 字段名：`file`（单个文件）
- Header：`X-Upload-Password`（若开启上传保护）

**成功响应** `200`

```json
[{ "src": "/file/AbC123" }]
```

开启短链时 `src` 为短路径；完整访问地址为 `{BASE}/file/...`。

**失败响应**

```json
{ "error": "错误信息" }
```

```bash
curl -sS -F "file=@./demo.png" \
  -H "X-Upload-Password: YOUR_UPLOAD_PASS" \
  "{BASE}/upload"
```

---

### 分片上传总览

适用于大文件与断点续传。网页端对 **>256KB** 自动使用。

| 常量 | 值 |
|---|---|
| 分片大小 | 4 MiB |
| 单文件上限 | 50 MiB（Telegram Bot API） |
| 会话有效期 | 约 24 小时（KV TTL） |
| 稳定可打开建议 | ≤20 MiB（Telegram `getFile` 限制） |

流程：

1. `POST /api/upload/init` → 得到 `uploadId`、`chunkSize`、`totalChunks`
2. 按序（或只补缺失）`PUT /api/upload/chunk?...`
3. `GET /api/upload/status?...` 查询已收分片（断点续传）
4. `POST /api/upload/complete` → 合并并入库，返回与 `/upload` 相同结构

断点续传：客户端用「文件名 + 大小 + lastModified」记住 `uploadId`，中断后调 `status` 只上传 `missing` 分片。

---

### POST /api/upload/init

创建分片会话。

**请求体** `application/json`

```json
{
  "fileName": "report.pdf",
  "fileSize": 12345678,
  "contentType": "application/pdf"
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `fileName` | 是 | 原始文件名 |
| `fileSize` | 是 | 字节数，`1 … 52428800` |
| `contentType` | 否 | 默认 `application/octet-stream` |

**成功响应**

```json
{
  "uploadId": "550e8400-e29b-41d4-a716-446655440000",
  "chunkSize": 4194304,
  "totalChunks": 3,
  "fileSize": 12345678,
  "fileName": "report.pdf"
}
```

```bash
curl -sS -X POST "{BASE}/api/upload/init" \
  -H "Content-Type: application/json" \
  -H "X-Upload-Password: YOUR_UPLOAD_PASS" \
  -d '{"fileName":"a.bin","fileSize":5000000,"contentType":"application/octet-stream"}'
```

---

### PUT /api/upload/chunk

上传单个分片（也接受 `POST`）。

**Query**

| 参数 | 说明 |
|---|---|
| `uploadId` | init 返回的 UUID |
| `index` | 分片下标，从 `0` 开始 |

**Body**：原始二进制（`Content-Type: application/octet-stream`）  
末片大小 = `fileSize - chunkSize * (totalChunks - 1)`，其余片必须正好 `chunkSize`。

**成功响应**

```json
{
  "ok": true,
  "uploadId": "550e8400-e29b-41d4-a716-446655440000",
  "index": 0,
  "received": 1,
  "totalChunks": 3
}
```

```bash
# 假设 uploadId、index、分片文件 part.0
curl -sS -X PUT \
  "{BASE}/api/upload/chunk?uploadId=UUID&index=0" \
  -H "Content-Type: application/octet-stream" \
  -H "X-Upload-Password: YOUR_UPLOAD_PASS" \
  --data-binary @part.0
```

---

### GET /api/upload/status

查询会话进度（断点续传用）。

**Query**：`uploadId`

**成功响应**

```json
{
  "uploadId": "550e8400-e29b-41d4-a716-446655440000",
  "fileName": "report.pdf",
  "fileSize": 12345678,
  "contentType": "application/pdf",
  "totalChunks": 3,
  "chunkSize": 4194304,
  "received": [0, 2],
  "missing": [1]
}
```

```bash
curl -sS "{BASE}/api/upload/status?uploadId=UUID" \
  -H "X-Upload-Password: YOUR_UPLOAD_PASS"
```

---

### POST /api/upload/complete

合并分片并上传到 Telegram，写入元数据。

**请求体**

```json
{ "uploadId": "550e8400-e29b-41d4-a716-446655440000" }
```

**成功响应**（与 `/upload` 相同）

```json
[{ "src": "/file/AbC123" }]
```

**常见错误**

| HTTP | 含义 |
|---|---|
| `404` | 会话不存在或已过期 |
| `409` | 仍有缺失分片，`missing` 数组会列出 |
| `500` | 合并失败或 Telegram 上传失败 |

```bash
curl -sS -X POST "{BASE}/api/upload/complete" \
  -H "Content-Type: application/json" \
  -H "X-Upload-Password: YOUR_UPLOAD_PASS" \
  -d '{"uploadId":"UUID"}'
```

---

## 管理后台接口

以下均需 **Admin Basic Auth**（`BASIC_USER` / `BASIC_PASS`），且需绑定 KV（`img_url`）。  
页面入口：`{BASE}/admin.html`

### GET /api/manage/check

检查是否已通过后台鉴权。

| 响应正文 | 含义 |
|---|---|
| `true` | 已登录（Basic Auth 有效） |
| `Not using basic auth.` | 未配置 `BASIC_USER` |

```bash
curl -sS -u "ADMIN_USER:ADMIN_PASS" "{BASE}/api/manage/check"
```

---

### GET /api/manage/login

触发浏览器 Basic Auth 流程后，**302** 跳转到 `/admin.html`。

---

### GET /api/manage/logout

返回 `401 Logged out.`，用于清浏览器登录态。

---

### GET /api/manage/upload-pass

返回上传密码，供首页在 admin 登录后自动填充（勿在前端公开页面无鉴权调用）。

**成功响应**

```json
{ "configured": true, "password": "******" }
```

未配置上传密码时：`{ "configured": false, "password": "" }`。

```bash
curl -sS -u "ADMIN_USER:ADMIN_PASS" "{BASE}/api/manage/upload-pass"
```

---

### GET /api/manage/list

列出已记录文件（KV 元数据）。

**Query**

| 参数 | 默认 | 说明 |
|---|---|---|
| `limit` | `100` | 1–1000 |
| `cursor` | — | 分页游标 |
| `prefix` | — | 按 key 前缀过滤 |

**响应**：Cloudflare KV `list` 结构，并过滤内部键（如 `upload:*`、`short:*`）。

```bash
curl -sS -u "ADMIN_USER:ADMIN_PASS" \
  "{BASE}/api/manage/list?limit=100"
```

---

### GET /api/manage/delete/{id}

删除记录（及短链映射）。**不删除** Telegram 频道里的源文件。

**响应**：被删 id 的 JSON 字符串。

```bash
curl -sS -u "ADMIN_USER:ADMIN_PASS" \
  "{BASE}/api/manage/delete/<id>"
```

---

### GET /api/manage/block/{id}

加入黑名单（`ListType=Block`），之后访问 `/file/{id}` 会被拦截/跳转。

**响应**：更新后的 metadata JSON。

---

### GET /api/manage/white/{id}

加入白名单（`ListType=White`）。

**响应**：更新后的 metadata JSON。

---

### GET /api/manage/editName/{id}

修改展示文件名。

**Query**：`newName=<新名称>`

**响应**

```json
{ "success": true, "fileName": "新名称" }
```

```bash
curl -sS -u "ADMIN_USER:ADMIN_PASS" \
  "{BASE}/api/manage/editName/<id>?newName=hello.png"
```

---

### GET /api/manage/toggleLike/{id}

切换 `liked` 布尔值。

**响应**

```json
{ "success": true, "liked": true }
```

---

## 错误与限制

| 场景 | 说明 |
|---|---|
| 单文件大小 | 上传上限 **50MB**；稳定打开建议 **≤20MB** |
| 分片 | 4MB/片；会话约 24h |
| Telegram 速率 | 约 **20 条消息/分钟/频道**，批量请控速 |
| Cloudflare 免费 | Pages Functions 约 10 万请求/天；KV 读写有免费额度 |
| 删除记录 | 只删列表/短链，频道原图仍在 |

通用错误体：

```json
{ "error": "message" }
```

---

## PicGo / 第三方工具

自定义图床可对接：

| 项 | 值 |
|---|---|
| API | `{BASE}/upload` |
| 方法 | `POST` |
| 表单字段 | `file` |
| 额外 Header | `X-Upload-Password: <UPLOAD_BASIC_PASS>` |
| URL 前缀 | `{BASE}` |
| 返回路径 | JSON 数组第 0 项的 `src` |

示例（curl）：

```bash
BASE="https://tfile.oihome.dpdns.org"
PASS="YOUR_UPLOAD_PASS"

RESP=$(curl -sS -F "file=@./demo.png" -H "X-Upload-Password: $PASS" "$BASE/upload")
SRC=$(python3 -c 'import json,sys; print(json.load(sys.stdin)[0]["src"])' <<<"$RESP")
echo "$BASE$SRC"
```

分片上传伪代码：

```text
init = POST /api/upload/init { fileName, fileSize, contentType }
for index in 0 .. totalChunks-1:
  if index in status.missing:   # 或首次全传
    PUT /api/upload/chunk?uploadId&index  body=bytes[index]
POST /api/upload/complete { uploadId }
→ [{ src }]
```

---

## 页面入口

| 路径 | 说明 |
|---|---|
| `/` 或 `/index.html` | 上传页 |
| `/admin.html` | 管理后台 |
| `/file/{id}` | 文件访问 |

密钥只放在 Cloudflare 环境变量 / 本机 `~/.cloudflared/imgbed-secrets.env`，不要写进仓库或公开文档正文。
