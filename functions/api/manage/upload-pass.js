import { isEmptyBinding, jsonResponse } from '../../utils/http.js';

// Admin-only: return the upload password so the homepage can auto-fill after
// the operator logs into /admin (browser reuses Basic Auth credentials).
export async function onRequestGet({ env }) {
  if (isEmptyBinding(env.UPLOAD_BASIC_PASS)) {
    return jsonResponse({ configured: false, password: '' }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  return jsonResponse({
    configured: true,
    password: env.UPLOAD_BASIC_PASS,
  }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
