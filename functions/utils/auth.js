import { isEmptyBinding, jsonResponse, textResponse } from './http.js';

export const DASHBOARD_DISABLED_MESSAGE = 'Dashboard is disabled. Please bind a KV namespace to use this feature.';
export const BASIC_AUTH_CHALLENGE = 'Basic realm="my scope", charset="UTF-8"';

export function basicAuthentication(request) {
  const authorization = request.headers.get('Authorization') || '';
  const [scheme, encoded] = authorization.split(' ');

  if (!encoded || scheme !== 'Basic') {
    return badRequestResponse('Malformed authorization header.');
  }

  const buffer = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
  const decoded = new TextDecoder().decode(buffer).normalize();
  const index = decoded.indexOf(':');

  if (index === -1 || /[\0-\x1F\x7F]/.test(decoded)) {
    return badRequestResponse('Invalid authorization value.');
  }

  return {
    user: decoded.substring(0, index),
    pass: decoded.substring(index + 1),
  };
}

export function dashboardDisabledResponse() {
  return textResponse(DASHBOARD_DISABLED_MESSAGE, { status: 200 });
}

export function basicAuthChallengeResponse() {
  return textResponse('You need to login.', {
    status: 401,
    headers: {
      'WWW-Authenticate': BASIC_AUTH_CHALLENGE,
    },
  });
}

export function unauthorizedResponse(reason) {
  return textResponse(reason, {
    status: 401,
    statusText: 'Unauthorized',
    headers: plainTextHeaders(reason),
  });
}

function badRequestResponse(reason) {
  return textResponse(reason, {
    status: 400,
    statusText: 'Bad Request',
    headers: plainTextHeaders(reason),
  });
}

function plainTextHeaders(reason) {
  return {
    'Content-Type': 'text/plain;charset=UTF-8',
    'Cache-Control': 'no-store',
    'Content-Length': new TextEncoder().encode(reason).length,
  };
}

export function uploadPasswordConfigured(env) {
  return !isEmptyBinding(env.UPLOAD_BASIC_PASS);
}

export function authenticateUploadRequest(request, env) {
  // Password-only upload protection. UPLOAD_BASIC_USER is optional legacy;
  // when unset, clients send X-Upload-Password (homepage form / admin sync).
  if (!uploadPasswordConfigured(env)) {
    return null;
  }

  const headerPass = request.headers.get('X-Upload-Password');
  if (headerPass != null && headerPass === env.UPLOAD_BASIC_PASS) {
    return null;
  }

  if (request.headers.has('Authorization')) {
    const credentials = basicAuthentication(request);
    if (credentials instanceof Response) {
      return credentials;
    }

    // Admin session (same Basic Auth realm) may upload without the form.
    const hasAdmin =
      !isEmptyBinding(env.BASIC_USER) &&
      !isEmptyBinding(env.BASIC_PASS) &&
      env.BASIC_USER === credentials.user &&
      env.BASIC_PASS === credentials.pass;
    if (hasAdmin) {
      return null;
    }

    // Legacy Basic Auth: user optional; password must match UPLOAD_BASIC_PASS.
    const userOk =
      isEmptyBinding(env.UPLOAD_BASIC_USER) ||
      env.UPLOAD_BASIC_USER === credentials.user;
    if (userOk && env.UPLOAD_BASIC_PASS === credentials.pass) {
      return null;
    }

    return unauthorizedResponse('Invalid upload credentials.');
  }

  // No credentials: JSON 401 without WWW-Authenticate so XHR UIs can show a form
  // instead of a browser Basic Auth popup that never appears for XHR.
  return jsonResponse({ error: 'Upload password required' }, { status: 401 });
}
