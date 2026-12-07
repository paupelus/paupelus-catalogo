import { jsonResponse } from '../_lib/r2Media.js';
import { ensureD1Schema } from '../_lib/d1Schema.js';
import { verifyAdminRequest } from '../_lib/adminAuth.js';

export async function onRequestGet(context) {
  const { request, env } = context;

  try {
    const auth = await verifyAdminRequest(request, env);
    if (!auth.ok) {
      return jsonResponse({ error: auth.error || 'No autorizado' }, auth.status || 401);
    }

    await ensureD1Schema(env.DB);

    const resetRow = await env.DB.prepare(
      `SELECT valor FROM config_admin WHERE clave = 'visitas_live_desde'`
    ).first();
    const desde = resetRow?.valor || null;

    const [enVivoRow, hoyRow, totalRow] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS count FROM visitas_pagina WHERE ultima_actividad >= datetime('now', '-3 minutes')`
      ).first(),
      desde
        ? env.DB.prepare(
            `SELECT COUNT(*) AS count FROM visitas_pagina WHERE ultima_actividad >= ?`
          )
            .bind(desde)
            .first()
        : env.DB.prepare(
            `SELECT COUNT(*) AS count FROM visitas_pagina WHERE date(fecha_creacion) = date('now')`
          ).first(),
      env.DB.prepare(`SELECT COUNT(*) AS count FROM visitas_pagina`).first()
    ]);

    return jsonResponse({
      enVivo: Number(enVivoRow?.count ?? 0),
      hoy: Number(hoyRow?.count ?? 0),
      total: Number(totalRow?.count ?? 0)
    });
  } catch (err) {
    return jsonResponse({ error: err.message || 'Error al consultar visitas' }, 500);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    await ensureD1Schema(env.DB);

    let body = {};
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'JSON inválido' }, 400);
    }

    if (body.action === 'reset') {
      const auth = await verifyAdminRequest(request, env);
      if (!auth.ok) {
        return jsonResponse({ error: auth.error || 'No autorizado' }, auth.status || 401);
      }
      await env.DB.prepare(
        `INSERT INTO config_admin (clave, valor)
         VALUES ('visitas_live_desde', datetime('now'))
         ON CONFLICT(clave) DO UPDATE SET valor = datetime('now')`
      ).run();
      return jsonResponse({ ok: true, reset: true });
    }

    const rawId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
    if (!rawId || rawId.length > 80) {
      return jsonResponse({ error: 'sessionId inválido' }, 400);
    }

    const rawPagina = typeof body.pagina === 'string' ? body.pagina.trim().slice(0, 60) : 'index';
    const pagina = rawPagina || 'index';

    await env.DB.prepare(
      `INSERT INTO visitas_pagina (id, pagina, ultima_actividad, fecha_creacion)
       VALUES (?, ?, datetime('now'), datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         pagina = excluded.pagina,
         ultima_actividad = datetime('now')`
    )
      .bind(rawId, pagina)
      .run();

    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({ error: err.message || 'Error al registrar visita' }, 500);
  }
}
