import { authenticateUploadRequest } from '../../utils/auth.js';
import { jsonResponse } from '../../utils/http.js';
import {
  ensureUploadId,
  missingChunks,
  readMeta,
  requireKv,
} from '../../utils/chunked-upload.js';

export async function onRequestGet(context) {
  const { request, env } = context;

  const authResponse = authenticateUploadRequest(request, env);
  if (authResponse) return authResponse;

  const kvError = requireKv(env);
  if (kvError) return kvError;

  const uploadId = new URL(request.url).searchParams.get('uploadId') || '';
  if (!ensureUploadId(uploadId)) {
    return jsonResponse({ error: 'Invalid uploadId' }, { status: 400 });
  }

  const meta = await readMeta(env, uploadId);
  if (!meta) {
    return jsonResponse({ error: 'Upload session not found or expired' }, { status: 404 });
  }

  return jsonResponse({
    uploadId,
    fileName: meta.fileName,
    fileSize: meta.fileSize,
    contentType: meta.contentType,
    totalChunks: meta.totalChunks,
    chunkSize: meta.chunkSize,
    received: meta.received || [],
    missing: missingChunks(meta),
  });
}
