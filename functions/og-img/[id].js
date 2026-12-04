// Cloudflare Pages Function: Proxy de imágenes para Open Graph y WhatsApp
// Ruta: /og-img/:id (ej: /og-img/6d124074-906e-4eec-8e36-710ccec1d808.jpg)
// Optimización:
// 1. Sirve directamente desde Cloudflare R2 (MEDIA_BUCKET) cuando la imagen está en R2.
// 2. Mismo dominio que la web (paupelus-catalogo.pages.dev) sin bloqueos de x-robots-tag.
// 3. Caché de borde CDN en Cloudflare (max-age 7 días).

import { extractR2Key, getContentTypeForKey } from '../_lib/r2Media.js';
import { ensureD1Schema } from '../_lib/d1Schema.js';

export async function onRequest(context) {
  const { params, request, env } = context;
  const rawId = params.id || '';
  const id = rawId.replace(/\.[^/.]+$/, '');

  if (!id || !env.DB) {
    return Response.redirect(new URL('/og-image.jpg', request.url).href, 302);
  }

  try {
    await ensureD1Schema(env.DB);
    const prod = await env.DB
      .prepare('SELECT foto_url FROM productos WHERE id = ? AND activo = 1 LIMIT 1')
      .bind(id)
      .first();

    if (!prod?.foto_url) {
      return Response.redirect(new URL('/og-image.jpg', request.url).href, 302);
    }

    const fotoUrl = prod.foto_url;
    const headers = new Headers();
    headers.set('Cache-Control', 'public, max-age=604800, s-maxage=2592000');
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('X-Robots-Tag', 'all, index');

    // 2. Si la foto está en Cloudflare R2, leer directo del binding sin subrequest externo
    const r2Key = extractR2Key(fotoUrl);
    if (r2Key && env.MEDIA_BUCKET) {
      if (request.method === 'HEAD') {
        const headObj = await env.MEDIA_BUCKET.head(r2Key);
        if (!headObj) {
          return Response.redirect(new URL('/og-image.jpg', request.url).href, 302);
        }
        if (typeof headObj.writeHttpMetadata === 'function') {
          headObj.writeHttpMetadata(headers);
        }
        if (!headers.get('Content-Type')) {
          headers.set('Content-Type', getContentTypeForKey(r2Key, 'image/webp'));
        }
        headers.set('Content-Length', String(headObj.size));
        return new Response(null, { status: 200, headers });
      }

      const r2Obj = await env.MEDIA_BUCKET.get(r2Key);
      if (!r2Obj) {
        return Response.redirect(new URL('/og-image.jpg', request.url).href, 302);
      }
      if (typeof r2Obj.writeHttpMetadata === 'function') {
        r2Obj.writeHttpMetadata(headers);
      }
      if (!headers.get('Content-Type')) {
        headers.set('Content-Type', getContentTypeForKey(r2Key, 'image/webp'));
      }
      headers.set('Content-Length', String(r2Obj.size));
      return new Response(r2Obj.body, { status: 200, headers });
    }

    // 3. Fallback para URLs externas o heredadas
    const imgRes = await fetch(fotoUrl);
    if (!imgRes.ok) {
      return Response.redirect(new URL('/og-image.jpg', request.url).href, 302);
    }

    headers.set('Content-Type', imgRes.headers.get('content-type') || 'image/jpeg');
    const contentLength = imgRes.headers.get('content-length');
    if (contentLength) {
      headers.set('Content-Length', contentLength);
    }

    if (request.method === 'HEAD') {
      return new Response(null, { status: 200, headers });
    }

    return new Response(imgRes.body, { status: 200, headers });
  } catch (err) {
    console.error('Error en proxy de imagen og-img:', err);
    return Response.redirect(new URL('/og-image.jpg', request.url).href, 302);
  }
}
