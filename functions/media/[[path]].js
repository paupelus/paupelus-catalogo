import { getContentTypeForKey, isValidR2Key } from '../_lib/r2Media.js';

function buildMediaHeaders(object, key, contentLength) {
  const headers = new Headers();
  if (typeof object.writeHttpMetadata === 'function') {
    object.writeHttpMetadata(headers);
  }
  if (!headers.get('Content-Type')) {
    headers.set('Content-Type', getContentTypeForKey(key));
  }
  if (object.httpEtag) {
    headers.set('ETag', object.httpEtag);
  }
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('X-Robots-Tag', 'all, index');

  if (typeof contentLength === 'number') {
    headers.set('Content-Length', String(contentLength));
  }
  return headers;
}

export async function onRequest(context) {
  const { request, env, params } = context;

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  if (!env.MEDIA_BUCKET) {
    return new Response('R2 MEDIA_BUCKET binding no configurado.', { status: 500 });
  }

  const rawSegments = Array.isArray(params.path) ? params.path : [params.path].filter(Boolean);
  let key = '';
  try {
    key = rawSegments.map((seg) => decodeURIComponent(seg)).join('/');
  } catch {
    return new Response('Ruta inválida', { status: 400 });
  }

  if (!isValidR2Key(key)) {
    return new Response('Archivo no válido', { status: 400 });
  }

  if (request.method === 'HEAD') {
    const headObj = await env.MEDIA_BUCKET.head(key);
    if (!headObj) {
      return new Response(null, { status: 404 });
    }
    const headers = buildMediaHeaders(headObj, key, headObj.size);
    return new Response(null, { status: 200, headers });
  }

  const rangeHeader = request.headers.get('range');
  const object = await env.MEDIA_BUCKET.get(
    key,
    rangeHeader ? { range: request.headers } : undefined
  );

  if (!object) {
    return new Response('Archivo no encontrado', { status: 404 });
  }

  if (rangeHeader && object.range) {
    const { offset = 0, length = object.size } = object.range;
    const headers = buildMediaHeaders(object, key, length);
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    return new Response(object.body, { status: 206, headers });
  }

  const headers = buildMediaHeaders(object, key, object.size);
  return new Response(object.body, { status: 200, headers });
}
