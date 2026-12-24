# Telegraph-Image API 文档

> 公开接口：上传文件、获取文件。  
> 下文用 `{BASE}` 表示图床根地址（无末尾 `/`），例如 `https://tfile.oihome.dpdns.org`。

## 目录

- [鉴权](#鉴权)
- [获取文件](#获取文件)
  - [GET /file/{id}](#get-fileid)
- [上传文件](#上传文件)
  - [POST /upload](#post-upload)
  - [分片上传总览](#分片上传总览)
  - [POST /api/upload/init](#post-apiuploadinit)
  - [PUT /api/upload/chunk](#put-apiuploadchunk)
  - [GET /api/upload/status](#get-apiuploadstatus)
  - [POST /api/upload/complete](#post-apiuploadcomplete)
- [错误与限制](#错误与限制)
- [调用示例](#调用示例)

---

## 鉴权

上传相关接口（`/upload`、`/api/upload/*`）需要上传密码。

| 方式 | 用法 |
|---|---|
| **推荐** | Header：`X-Upload-Password: <UPLOAD_BASIC_PASS>` |
| 备选 | HTTP Basic：密码为 `UPLOAD_BASIC_PASS`（用户名可空或任意） |

未带凭证时：

```http
HTTP/1.1 401
Content-Type: application/json

{"error":"Upload password required"}
```

获取文件（`GET /file/{id}`）**不需要**上传密码。

---

## 获取文件

### GET /file/{id}

取回已上传文件。`{id}` 为上传返回的文件 id（含扩展名）或短链 id。

- 图片 / 音视频 / PDF / 常见文本与配置格式：浏览器内联展示
- 二进制（如 `.exe`）：通常触发下载

完整 URL = `{BASE}` + 上传接口返回的 `src`。

```bash
curl -sSI "{BASE}/file/<id>"
# 浏览器直接打开
# {BASE}/file/<id>
```

---

## 上传文件

### POST /upload

整文件一次上传（小文件推荐）。

**请求**

- Method: `POST`
- Content-Type: `multipart/form-data`
- 字段名：`file`
- Header：`X-Upload-Password`

**成功** `200`

```json
[{ "src": "/file/AbC123" }]
```

访问地址：`{BASE}` + `src`。

**失败**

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

适用于大文件与断点续传。

| 常量 | 值 |
|---|---|
| 分片大小 | 4 MiB |
| 单文件上限 | 50 MiB |
| 会话有效期 | 约 24 小时 |
| 稳定打开建议 | ≤20 MiB |

流程：

1. `POST /api/upload/init` → `uploadId`、`chunkSize`、`totalChunks`
2. `PUT /api/upload/chunk?uploadId=&index=` 上传各分片
3. （可选）`GET /api/upload/status?uploadId=` 查缺失分片
4. `POST /api/upload/complete` → 与 `/upload` 相同返回

断点续传：记住 `uploadId`，中断后调 `status`，只补 `missing` 分片。

---

### POST /api/upload/init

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
| `fileSize` | 是 | 字节数，最大 `52428800`（50MB） |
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
非末片长度必须为 `chunkSize`；末片为剩余字节。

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
curl -sS -X PUT \
  "{BASE}/api/upload/chunk?uploadId=UUID&index=0" \
  -H "Content-Type: application/octet-stream" \
  -H "X-Upload-Password: YOUR_UPLOAD_PASS" \
  --data-binary @part.0
```

---

### GET /api/upload/status

查询分片进度（断点续传）。

**Query**：`uploadId`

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

合并分片并完成上传。

**请求体**

```json
{ "uploadId": "550e8400-e29b-41d4-a716-446655440000" }
```

**成功**（同 `/upload`）

```json
[{ "src": "/file/AbC123" }]
```

| HTTP | 含义 |
|---|---|
| `404` | 会话不存在或已过期 |
| `409` | 仍有缺失分片（响应含 `missing`） |
| `500` | 合并或上游存储失败 |

```bash
curl -sS -X POST "{BASE}/api/upload/complete" \
  -H "Content-Type: application/json" \
  -H "X-Upload-Password: YOUR_UPLOAD_PASS" \
  -d '{"uploadId":"UUID"}'
```

---

## 错误与限制

| 场景 | 说明 |
|---|---|
| 单文件大小 | 上限 **50MB**；稳定打开建议 **≤20MB** |
| 分片 | 4MB/片；会话约 24h |
| 速率 | 约 **20 次上传/分钟**（Telegram 频道限制） |
| 错误体 | `{"error":"message"}` |

---

## 调用示例

### 整文件上传并得到可访问链接

```bash
BASE="https://tfile.oihome.dpdns.org"
PASS="YOUR_UPLOAD_PASS"

RESP=$(curl -sS -F "file=@./demo.png" -H "X-Upload-Password: $PASS" "$BASE/upload")
SRC=$(python3 -c 'import json,sys; print(json.load(sys.stdin)[0]["src"])' <<<"$RESP")
echo "$BASE$SRC"
```

### 分片上传伪代码

```text
init = POST /api/upload/init { fileName, fileSize, contentType }
for index in missing_or_all_chunks:
  PUT /api/upload/chunk?uploadId&index  body=bytes[index]
POST /api/upload/complete { uploadId }
→ [{ src }]
→ 访问 {BASE}{src}
```

### PicGo / 自定义图床

| 项 | 值 |
|---|---|
| API | `{BASE}/upload` |
| 方法 | `POST` |
| 表单字段 | `file` |
| Header | `X-Upload-Password: <UPLOAD_BASIC_PASS>` |
| URL 前缀 | `{BASE}` |
| 返回 | JSON 数组 `[0].src` |
