import { extractR2Key, jsonResponse } from '../../_lib/r2Media.js';
import { verifyAdminRequest } from '../../_lib/adminAuth.js';

async function handleDelete(context) {
  const { request, env } = context;

  if (!env.MEDIA_BUCKET) {
    return jsonResponse({ error: 'El binding R2 MEDIA_BUCKET no está configurado en Cloudflare Pages.' }, 500);
  }

  const auth = await verifyAdminRequest(request, env);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'JSON inválido.' }, 400);
  }

  const key = extractR2Key(body?.key || body?.url || '');
  if (!key) {
    return jsonResponse({ error: 'Ruta o URL de R2 inválida.' }, 400);
  }

  try {
    await env.MEDIA_BUCKET.delete(key);
    return jsonResponse({ ok: true, deleted: key }, 200);
  } catch (err) {
    console.error('Error eliminando archivo en R2:', err);
    return jsonResponse({ error: 'No se pudo eliminar el archivo de R2.' }, 500);
  }
}

export async function onRequestPost(context) {
  return handleDelete(context);
}

export async function onRequestDelete(context) {
  return handleDelete(context);
}
