import { jsonResponse } from '../../_lib/r2Media.js';
import {
  createAdminToken,
  getConfiguredAdminEmail,
  timingSafeStringEqual
} from '../../_lib/adminAuth.js';

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env.ADMIN_PASSWORD) {
    return jsonResponse(
      { error: 'Falta configurar ADMIN_PASSWORD en Cloudflare Pages -> Settings -> Environment variables.' },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Solicitud JSON inválida.' }, 400);
  }

  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');

  if (!email || !password) {
    return jsonResponse({ error: 'Ingresa tu correo y contraseña.' }, 400);
  }

  const expectedEmail = getConfiguredAdminEmail(env);
  const [emailMatches, passwordMatches] = await Promise.all([
    timingSafeStringEqual(email, expectedEmail),
    timingSafeStringEqual(password, String(env.ADMIN_PASSWORD))
  ]);

  if (!emailMatches || !passwordMatches) {
    return jsonResponse({ error: 'Correo o contraseña incorrectos.' }, 401);
  }

  const accessToken = await createAdminToken(expectedEmail, env);
  return jsonResponse({
    session: {
      access_token: accessToken,
      user: {
        id: 'admin',
        email: expectedEmail,
        role: 'admin'
      }
    }
  });
}
