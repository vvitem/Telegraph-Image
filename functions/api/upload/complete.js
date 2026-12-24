import { authenticateUploadRequest } from '../../utils/auth.js';
import { jsonResponse } from '../../utils/http.js';
import { createDefaultMetadata, putMetadata } from '../../utils/metadata.js';
import { allocateShortId, isShortUrlsEnabled, putShortLink } from '../../utils/shortlink.js';
import { getUploadProvider } from '../../storage/index.js';
import {
  chunkKey,
  deleteUploadArtifacts,
  ensureUploadId,
  missingChunks,
  parseJsonBody,
  readMeta,
  requireKv,
} from '../../utils/chunked-upload.js';
import { errorHandling, telemetryData } from '../../utils/middleware.js';

export async function onRequestPost(context) {
  const { request, env } = context;

  const authResponse = authenticateUploadRequest(request, env);
  if (authResponse) return authResponse;

  const kvError = requireKv(env);
  if (kvError) return kvError;

  const body = await parseJsonBody(request);
  const uploadId = body && body.uploadId;
  if (!ensureUploadId(uploadId)) {
    return jsonResponse({ error: 'Invalid uploadId' }, { status: 400 });
  }

  const meta = await readMeta(env, uploadId);
  if (!meta) {
    return jsonResponse({ error: 'Upload session not found or expired' }, { status: 404 });
  }

  const missing = missingChunks(meta);
  if (missing.length) {
    return jsonResponse(
      { error: 'Missing chunks', missing },
      { status: 409 }
    );
  }

  try {
    await errorHandling(context);
    telemetryData(context);

    const parts = [];
    for (let index = 0; index < meta.totalChunks; index += 1) {
      const part = await env.img_url.get(chunkKey(uploadId, index), 'arrayBuffer');
      if (!part) {
        return jsonResponse(
          { error: `Chunk ${index} missing from storage`, missing: [index] },
          { status: 409 }
        );
      }
      parts.push(part);
    }

    const blob = new Blob(parts, { type: meta.contentType || 'application/octet-stream' });
    if (blob.size !== meta.fileSize) {
      return jsonResponse(
        { error: `Assembled size mismatch (got ${blob.size}, expected ${meta.fileSize})` },
        { status: 500 }
      );
    }

    const file = new File([blob], meta.fileName, {
      type: meta.contentType || 'application/octet-stream',
    });
    const fileExtension = meta.fileName.includes('.')
      ? meta.fileName.split('.').pop().toLowerCase()
      : 'bin';

    const provider = getUploadProvider(env);
    provider.validateConfig(env);
    const longId = await provider.upload(env, file, {
      fileName: meta.fileName,
      fileExtension,
    });

    let shortId = null;
    if (env.img_url) {
      if (isShortUrlsEnabled(env)) {
        shortId = await allocateShortId(env);
      }
      await putMetadata(env, longId, createDefaultMetadata(longId, {
        fileName: meta.fileName,
        fileSize: meta.fileSize,
        provider: provider.key,
        ...(shortId ? { shortId } : {}),
      }));
      if (shortId) {
        await putShortLink(env, shortId, longId);
      }
    }

    await deleteUploadArtifacts(env, uploadId, meta.totalChunks);

    return jsonResponse([{ src: `/file/${shortId || longId}` }]);
  } catch (error) {
    console.error('Chunked complete error:', error);
    return jsonResponse({ error: error.message || 'Complete failed' }, { status: 500 });
  }
}
