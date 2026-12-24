import { jsonResponse } from './http.js';

export const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MiB
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024; // client/chunk session cap (Telegram still ~50MB)
export const UPLOAD_TTL_SECONDS = 24 * 60 * 60;

export function metaKey(uploadId) {
  return `upload:meta:${uploadId}`;
}

export function chunkKey(uploadId, index) {
  return `upload:chunk:${uploadId}:${index}`;
}

export function requireKv(env) {
  if (!env.img_url) {
    return jsonResponse(
      { error: 'Chunked upload requires the img_url KV binding' },
      { status: 500 }
    );
  }
  return null;
}

export function parseJsonBody(request) {
  return request.json().catch(() => null);
}

export async function readMeta(env, uploadId) {
  const raw = await env.img_url.get(metaKey(uploadId));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (error) {
    return null;
  }
}

export async function writeMeta(env, uploadId, meta) {
  await env.img_url.put(metaKey(uploadId), JSON.stringify(meta), {
    expirationTtl: UPLOAD_TTL_SECONDS,
  });
}

export async function deleteUploadArtifacts(env, uploadId, totalChunks) {
  const deletions = [env.img_url.delete(metaKey(uploadId))];
  for (let index = 0; index < totalChunks; index += 1) {
    deletions.push(env.img_url.delete(chunkKey(uploadId, index)));
  }
  await Promise.all(deletions);
}

export function missingChunks(meta) {
  const received = new Set(meta.received || []);
  const missing = [];
  for (let index = 0; index < meta.totalChunks; index += 1) {
    if (!received.has(index)) missing.push(index);
  }
  return missing;
}

export function validateInitPayload(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Invalid JSON body' };
  }

  const fileName = String(body.fileName || '').trim();
  const fileSize = Number(body.fileSize);
  const contentType = String(body.contentType || 'application/octet-stream');

  if (!fileName) return { error: 'fileName is required' };
  if (!Number.isFinite(fileSize) || fileSize <= 0) return { error: 'fileSize must be a positive number' };
  if (fileSize > MAX_UPLOAD_BYTES) {
    return { error: `File too large (max ${MAX_UPLOAD_BYTES} bytes)` };
  }

  const totalChunks = Math.ceil(fileSize / CHUNK_SIZE);
  return {
    value: {
      fileName,
      fileSize,
      contentType,
      totalChunks,
      chunkSize: CHUNK_SIZE,
    },
  };
}

export function ensureUploadId(uploadId) {
  return typeof uploadId === 'string' && /^[0-9a-f-]{36}$/i.test(uploadId);
}
