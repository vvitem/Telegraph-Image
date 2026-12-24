import { authenticateUploadRequest } from '../../utils/auth.js';
import { jsonResponse } from '../../utils/http.js';
import {
  chunkKey,
  ensureUploadId,
  readMeta,
  requireKv,
  UPLOAD_TTL_SECONDS,
  writeMeta,
} from '../../utils/chunked-upload.js';

export async function onRequestPut(context) {
  return handleChunk(context);
}

export async function onRequestPost(context) {
  return handleChunk(context);
}

async function handleChunk(context) {
  const { request, env } = context;

  const authResponse = authenticateUploadRequest(request, env);
  if (authResponse) return authResponse;

  const kvError = requireKv(env);
  if (kvError) return kvError;

  const url = new URL(request.url);
  const uploadId = url.searchParams.get('uploadId') || '';
  const index = Number(url.searchParams.get('index'));

  if (!ensureUploadId(uploadId)) {
    return jsonResponse({ error: 'Invalid uploadId' }, { status: 400 });
  }
  if (!Number.isInteger(index) || index < 0) {
    return jsonResponse({ error: 'Invalid chunk index' }, { status: 400 });
  }

  const meta = await readMeta(env, uploadId);
  if (!meta) {
    return jsonResponse({ error: 'Upload session not found or expired' }, { status: 404 });
  }
  if (index >= meta.totalChunks) {
    return jsonResponse({ error: 'Chunk index out of range' }, { status: 400 });
  }

  const bytes = await request.arrayBuffer();
  if (!bytes || bytes.byteLength === 0) {
    return jsonResponse({ error: 'Empty chunk body' }, { status: 400 });
  }

  const expected =
    index === meta.totalChunks - 1
      ? meta.fileSize - meta.chunkSize * (meta.totalChunks - 1)
      : meta.chunkSize;
  if (bytes.byteLength !== expected) {
    return jsonResponse(
      { error: `Unexpected chunk size (got ${bytes.byteLength}, expected ${expected})` },
      { status: 400 }
    );
  }

  await env.img_url.put(chunkKey(uploadId, index), bytes, {
    expirationTtl: UPLOAD_TTL_SECONDS,
  });

  const received = new Set(meta.received || []);
  received.add(index);
  meta.received = Array.from(received).sort((a, b) => a - b);
  meta.updatedAt = Date.now();
  await writeMeta(env, uploadId, meta);

  return jsonResponse({
    ok: true,
    uploadId,
    index,
    received: meta.received.length,
    totalChunks: meta.totalChunks,
  });
}
