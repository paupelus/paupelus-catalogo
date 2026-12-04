import {
  ALLOWED_FOLDERS,
  ALLOWED_MIME_TYPES,
  MAX_UPLOAD_BYTES,
  MIME_BY_EXT,
  getFileExtension,
  jsonResponse,
  sanitizeFilename
} from '../../_lib/r2Media.js';
import { verifyAdminRequest } from '../../_lib/adminAuth.js';

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!env.MEDIA_BUCKET) {
    return jsonResponse({ error: 'El binding R2 MEDIA_BUCKET no está configurado en Cloudflare Pages.' }, 500);
  }

  const auth = await verifyAdminRequest(request, env);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return jsonResponse({ error: 'Cuerpo multipart/form-data inválido.' }, 400);
  }

  const folder = String(formData.get('folder') || '').trim();
  if (!ALLOWED_FOLDERS.has(folder)) {
    return jsonResponse({ error: 'Carpeta de destino no permitida.' }, 400);
  }

  const file = formData.get('file');
  if (!file || typeof file.stream !== 'function' || typeof file.size !== 'number' || file.size <= 0) {
    return jsonResponse({ error: 'Archivo vacío o inválido.' }, 400);
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return jsonResponse({ error: 'El archivo supera el límite máximo permitido de 95 MB.' }, 413);
  }

  const ext = getFileExtension(file.name || '');
  const detectedMime = (file.type || '').toLowerCase().split(';')[0].trim();
  const contentType = ALLOWED_MIME_TYPES.has(detectedMime)
    ? detectedMime
    : (MIME_BY_EXT[ext] || '');

  if (!contentType || !ALLOWED_MIME_TYPES.has(contentType)) {
    return jsonResponse({ error: 'Formato de archivo no soportado. Usa WebP, JPG, PNG, MP4, WebM o MOV.' }, 415);
  }

  let cleanName = sanitizeFilename(file.name || '');
  if (!cleanName || cleanName === 'blob') {
    const defaultExt = ext || (contentType === 'image/webp' ? 'webp' : 'bin');
    cleanName = `${crypto.randomUUID()}.${defaultExt}`;
  } else {
    cleanName = `${crypto.randomUUID()}-${cleanName}`;
  }

  const key = `${folder}/${cleanName}`;

  try {
    await env.MEDIA_BUCKET.put(key, file.stream(), {
      httpMetadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable'
      }
    });

    const reqUrl = new URL(request.url);
    const isLocal = reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1';
    const origin = isLocal ? reqUrl.origin : reqUrl.origin.replace(/^http:/, 'https:');
    const publicUrl = `${origin}/media/${key}`;

    return jsonResponse({ ok: true, key, url: publicUrl }, 200);
  } catch (err) {
    console.error('Error subiendo archivo a R2:', err);
    return jsonResponse({ error: 'Error interno al guardar el archivo en R2.' }, 500);
  }
}
