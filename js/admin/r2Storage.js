import { supabaseClient } from '../supabaseClient.js';

const R2_MEDIA_FOLDERS = [
  'fotos-pelucas',
  'videos-pelucas',
  'videos-galeria',
  'portadas-reels',
  'videos-tutoriales/portadas',
  'videos-tutoriales/videos'
];

async function getSessionAccessToken() {
  const { data: { session }, error } = await supabaseClient.auth.getSession();
  if (error || !session?.access_token) {
    throw new Error('Tu sesión expiró. Recarga la página e inicia sesión de nuevo.');
  }
  return session.access_token;
}

export function isR2MediaUrl(url) {
  if (!url || typeof url !== 'string') return false;
  let pathname = url.trim();
  if (/^https?:\/\//i.test(pathname)) {
    try {
      pathname = new URL(pathname).pathname;
    } catch {
      return false;
    }
  }
  return R2_MEDIA_FOLDERS.some((folder) => pathname.startsWith(`/media/${folder}/`));
}

/**
 * Sube una foto o video al bucket R2 mediante `/api/media/upload`.
 */
export async function uploadMediaToR2(fileOrBlob, folder, filename = null) {
  if (!fileOrBlob) {
    throw new Error('No se seleccionó ningún archivo para subir.');
  }

  const token = await getSessionAccessToken();
  const formData = new FormData();
  formData.append('folder', folder);

  const resolvedName = filename || fileOrBlob.name || 'archivo.bin';
  formData.append('file', fileOrBlob, resolvedName);

  const res = await fetch('/api/media/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`
    },
    body: formData
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || !data?.url) {
    throw new Error(data?.error || `Error al subir archivo (HTTP ${res.status})`);
  }

  return data.url;
}

/**
 * Elimina un archivo en R2 (o en Supabase Storage si es una URL heredada).
 * Es best-effort: no detiene la operación principal si el archivo antiguo ya no existe.
 */
export async function deleteMediaByUrl(url, legacySupabaseBucket = null) {
  if (!url || typeof url !== 'string') return;

  if (isR2MediaUrl(url)) {
    try {
      const token = await getSessionAccessToken();
      await fetch('/api/media/delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ url })
      });
    } catch (err) {
      console.warn('Aviso al eliminar archivo en R2:', err);
    }
    return;
  }

  if (legacySupabaseBucket && supabaseClient.storage) {
    const tokenMarker = `/${legacySupabaseBucket}/`;
    const idx = url.indexOf(tokenMarker);
    if (idx !== -1) {
      const ruta = decodeURIComponent(url.substring(idx + tokenMarker.length).split('?')[0]);
      if (!ruta) return;
      try {
        const { error } = await supabaseClient.storage.from(legacySupabaseBucket).remove([ruta]);
        if (error) console.warn(`Aviso al borrar ${ruta} de ${legacySupabaseBucket}:`, error);
      } catch (err) {
        console.warn(`Error al intentar borrar ${ruta} de storage:`, err);
      }
    }
  }
}
