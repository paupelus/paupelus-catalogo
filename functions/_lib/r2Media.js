export const ALLOWED_FOLDERS = new Set([
  'fotos-pelucas',
  'videos-pelucas',
  'videos-galeria',
  'portadas-reels',
  'videos-tutoriales/portadas',
  'videos-tutoriales/videos'
]);

export const MIME_BY_EXT = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  avif: 'image/avif',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4'
};

export const ALLOWED_MIME_TYPES = new Set(Object.values(MIME_BY_EXT));

export const MAX_UPLOAD_BYTES = 95 * 1024 * 1024; // 95 MB (por debajo del límite de 100 MB de Cloudflare Pages)

export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export function getFileExtension(filename = '') {
  const clean = String(filename).split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('.');
  if (idx === -1) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function getContentTypeForKey(key, fallback = 'application/octet-stream') {
  const ext = getFileExtension(key);
  return MIME_BY_EXT[ext] || fallback;
}

export function sanitizeFilename(filename = '') {
  const base = String(filename).split('/').pop().split('\\').pop() || 'archivo';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
}

export function isValidR2Key(key) {
  if (!key || typeof key !== 'string') return false;
  if (/[\x00-\x1f\x7f]/.test(key)) return false;
  if (key.includes('..') || key.startsWith('/') || key.includes('\\')) return false;
  for (const folder of ALLOWED_FOLDERS) {
    if (key.startsWith(`${folder}/`) && key.length > folder.length + 1) {
      return true;
    }
  }
  return false;
}

/**
 * Extrae una clave R2 válida desde una ruta `/media/...`, URL completa o key directa.
 */
export function extractR2Key(input) {
  if (!input || typeof input !== 'string') return null;
  let pathStr = input.trim();

  if (/^https?:\/\//i.test(pathStr)) {
    try {
      pathStr = new URL(pathStr).pathname;
    } catch {
      return null;
    }
  }

  pathStr = pathStr.split('?')[0].split('#')[0];
  if (pathStr.startsWith('/media/')) {
    pathStr = pathStr.slice('/media/'.length);
  } else if (pathStr.startsWith('media/')) {
    pathStr = pathStr.slice('media/'.length);
  } else if (pathStr.startsWith('/')) {
    pathStr = pathStr.slice(1);
  }

  try {
    pathStr = decodeURIComponent(pathStr);
  } catch {
    return null;
  }

  return isValidR2Key(pathStr) ? pathStr : null;
}
