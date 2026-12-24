import { authenticateUploadRequest } from '../../utils/auth.js';
import { jsonResponse } from '../../utils/http.js';
import {
  parseJsonBody,
  requireKv,
  validateInitPayload,
  writeMeta,
} from '../../utils/chunked-upload.js';

export async function onRequestPost(context) {
  const { request, env } = context;

  const authResponse = authenticateUploadRequest(request, env);
  if (authResponse) return authResponse;

  const kvError = requireKv(env);
  if (kvError) return kvError;

  const body = await parseJsonBody(request);
  const validated = validateInitPayload(body);
  if (validated.error) {
    return jsonResponse({ error: validated.error }, { status: 400 });
  }

  const uploadId = crypto.randomUUID();
  const meta = {
    uploadId,
    fileName: validated.value.fileName,
    fileSize: validated.value.fileSize,
    contentType: validated.value.contentType,
    totalChunks: validated.value.totalChunks,
    chunkSize: validated.value.chunkSize,
    received: [],
    createdAt: Date.now(),
  };

  await writeMeta(env, uploadId, meta);

  return jsonResponse({
    uploadId,
    chunkSize: meta.chunkSize,
    totalChunks: meta.totalChunks,
    fileSize: meta.fileSize,
    fileName: meta.fileName,
  });
}
