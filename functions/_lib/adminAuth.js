const DEFAULT_ADMIN_EMAIL = 'paupelus8401@gmail.com';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 días

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function sha256Bytes(text) {
  const data = new TextEncoder().encode(String(text));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

export async function timingSafeStringEqual(a, b) {
  const [hashA, hashB] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < hashA.length; i++) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

async function getSigningKey(env = {}) {
  const rawSecret = env.ADMIN_SESSION_SECRET || (env.ADMIN_PASSWORD ? `paupelus-d1:${env.ADMIN_PASSWORD}` : '');
  if (!rawSecret) {
    return null;
  }
  const keyMaterial = await sha256Bytes(rawSecret);
  return crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export function getConfiguredAdminEmail(env = {}) {
  return (env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
}

export async function createAdminToken(email, env = {}) {
  const key = await getSigningKey(env);
  if (!key) {
    throw new Error('Falta configurar ADMIN_PASSWORD en las variables de entorno de Cloudflare Pages.');
  }

  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        sub: 'admin',
        email,
        role: 'admin',
        iat: now,
        exp: now + SESSION_TTL_SECONDS
      })
    )
  );

  const signingInput = `${header}.${payload}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput))
  );

  return `${signingInput}.${toBase64Url(sig)}`;
}

/**
 * Verifica el token JWT firmado del panel administrador.
 */
export async function verifyAdminRequest(request, env = {}) {
  if (!env.ADMIN_PASSWORD) {
    return {
      ok: false,
      status: 503,
      error: 'Falta configurar ADMIN_PASSWORD en Cloudflare Pages (Settings -> Environment variables).'
    };
  }

  const authHeader = request.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return { ok: false, status: 401, error: 'Token de sesión requerido.' };
  }

  const token = match[1].trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, error: 'Token inválido.' };
  }

  const key = await getSigningKey(env);
  if (!key) {
    return { ok: false, status: 503, error: 'Clave de sesión no disponible.' };
  }

  try {
    const signingInput = `${parts[0]}.${parts[1]}`;
    const signature = fromBase64Url(parts[2]);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      signature,
      new TextEncoder().encode(signingInput)
    );

    if (!valid) {
      return { ok: false, status: 401, error: 'Sesión inválida o expirada.' };
    }

    const payloadJson = new TextDecoder().decode(fromBase64Url(parts[1]));
    const payload = JSON.parse(payloadJson);
    const now = Math.floor(Date.now() / 1000);
    if (!payload?.exp || payload.exp < now || payload.role !== 'admin') {
      return { ok: false, status: 401, error: 'Tu sesión expiró. Inicia sesión nuevamente.' };
    }

    return {
      ok: true,
      user: {
        id: payload.sub || 'admin',
        email: payload.email || getConfiguredAdminEmail(env),
        role: 'admin'
      }
    };
  } catch {
    return { ok: false, status: 401, error: 'Token de sesión inválido.' };
  }
}
