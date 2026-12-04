import { jsonResponse } from '../../_lib/r2Media.js';
import { ensureD1Schema } from '../../_lib/d1Schema.js';
import { verifyAdminRequest } from '../../_lib/adminAuth.js';

const TABLE_CONFIG = {
  productos: {
    columns: new Set([
      'id',
      'categoria',
      'subcategoria',
      'nombre',
      'color',
      'largo_cm',
      'tipo',
      'precio',
      'numero_exhibicion',
      'descripcion',
      'foto_url',
      'video_url',
      'activo',
      'agotado',
      'eliminado_en',
      'creado_en'
    ]),
    boolColumns: new Set(['activo', 'agotado']),
    publicOnlyActive: true,
    defaultId: true,
    createdCol: 'creado_en'
  },
  reels: {
    columns: new Set([
      'id',
      'posicion',
      'plataforma',
      'titulo',
      'link',
      'portada_url',
      'updated_at'
    ]),
    boolColumns: new Set(),
    upsertConflictCols: new Set(['posicion', 'id']),
    defaultId: true,
    updatedCol: 'updated_at'
  },
  videos_promocionales: {
    columns: new Set([
      'id',
      'titulo',
      'descripcion',
      'orden',
      'video_url',
      'portada_url',
      'activo',
      'created_at'
    ]),
    boolColumns: new Set(['activo']),
    publicOnlyActive: true,
    defaultId: true,
    createdCol: 'created_at'
  },
  tutoriales: {
    columns: new Set([
      'id',
      'titulo',
      'descripcion',
      'tipo',
      'link_externo',
      'video_url',
      'portada_url',
      'orden',
      'activo',
      'created_at'
    ]),
    boolColumns: new Set(['activo']),
    publicOnlyActive: true,
    defaultId: true,
    createdCol: 'created_at'
  },
  suscriptores_live: {
    columns: new Set(['id', 'telefono', 'notificado', 'fecha_registro']),
    boolColumns: new Set(['notificado']),
    defaultId: true,
    createdCol: 'fecha_registro'
  }
};

function toDbValue(tableCfg, col, val) {
  if (val === undefined) return null;
  if (tableCfg.boolColumns.has(col)) {
    if (val === true || val === 1 || val === '1' || val === 'true') return 1;
    if (val === false || val === 0 || val === '0' || val === 'false') return 0;
  }
  return val;
}

function fromDbRow(tableCfg, row) {
  if (!row) return row;
  const normalized = { ...row };
  for (const col of tableCfg.boolColumns) {
    if (col in normalized && normalized[col] !== null && normalized[col] !== undefined) {
      normalized[col] = Boolean(normalized[col]);
    }
  }
  return normalized;
}

function parseJsonParam(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function buildWhereClause(tableCfg, filters) {
  if (!Array.isArray(filters) || filters.length === 0) {
    return { sql: '', params: [] };
  }

  const clauses = [];
  const params = [];

  for (const f of filters) {
    const col = String(f?.col || '');
    const op = String(f?.op || '');
    if (!tableCfg.columns.has(col)) {
      throw new Error(`Columna no permitida en filtro: ${col}`);
    }

    if (op === 'eq') {
      if (f.val === null) {
        clauses.push(`${col} IS NULL`);
      } else {
        clauses.push(`${col} = ?`);
        params.push(toDbValue(tableCfg, col, f.val));
      }
    } else if (op === 'lt') {
      clauses.push(`${col} < ?`);
      params.push(toDbValue(tableCfg, col, f.val));
    } else {
      throw new Error(`Operador de filtro no soportado: ${op}`);
    }
  }

  return {
    sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
}

function buildOrderClause(tableCfg, orders) {
  if (!Array.isArray(orders) || orders.length === 0) return '';
  const parts = [];
  for (const ord of orders) {
    const col = String(ord?.col || '');
    if (!tableCfg.columns.has(col)) {
      throw new Error(`Columna no permitida en ordenamiento: ${col}`);
    }
    const dir = ord?.ascending === false ? 'DESC' : 'ASC';
    if (ord?.nullsFirst === false) {
      parts.push(`${col} IS NULL ASC, ${col} ${dir}`);
    } else if (ord?.nullsFirst === true) {
      parts.push(`${col} IS NULL DESC, ${col} ${dir}`);
    } else {
      parts.push(`${col} ${dir}`);
    }
  }
  return parts.length ? `ORDER BY ${parts.join(', ')}` : '';
}

function parseSelectCols(tableCfg, selectParam) {
  if (!selectParam || selectParam.trim() === '*') return '*';
  const cols = selectParam
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);

  if (cols.length === 0) return '*';
  for (const col of cols) {
    if (!tableCfg.columns.has(col)) {
      throw new Error(`Columna no permitida en select: ${col}`);
    }
  }
  return cols.join(', ');
}

async function isAuthenticatedAdmin(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader) return { isAdmin: false, authError: null };
  const check = await verifyAdminRequest(request, env);
  if (!check.ok) {
    return { isAdmin: false, authError: check };
  }
  return { isAdmin: true, authError: null };
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const table = String(params.table || '').trim();
  const tableCfg = TABLE_CONFIG[table];

  if (!tableCfg) {
    return jsonResponse({ error: 'Tabla no permitida.' }, 404);
  }

  try {
    await ensureD1Schema(env.DB);
  } catch (err) {
    console.error('Error inicializando D1:', err);
    return jsonResponse({ error: err.message || 'Error conectando con base de datos D1.' }, 500);
  }

  const url = new URL(request.url);
  const method = request.method.toUpperCase();

  try {
    if (method === 'GET') {
      const { isAdmin, authError } = await isAuthenticatedAdmin(request, env);
      if (table === 'suscriptores_live') {
        const auth = authError ? authError : (!isAdmin ? await verifyAdminRequest(request, env) : { ok: true });
        if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);
      }

      const filters = parseJsonParam(url.searchParams.get('filters'), []);
      const orders = parseJsonParam(url.searchParams.get('orders'), []);
      if (filters === null || orders === null) {
        return jsonResponse({ error: 'Parámetros de consulta inválidos.' }, 400);
      }

      const effectiveFilters = [...filters];
      if (!isAdmin && tableCfg.publicOnlyActive) {
        const hasActivo = effectiveFilters.some((f) => f?.col === 'activo' && f?.op === 'eq');
        if (!hasActivo) {
          effectiveFilters.push({ op: 'eq', col: 'activo', val: 1 });
        }
      }

      const selectCols = parseSelectCols(tableCfg, url.searchParams.get('select'));
      const where = buildWhereClause(tableCfg, effectiveFilters);
      const orderSql = buildOrderClause(tableCfg, orders);
      const limitRaw = url.searchParams.get('limit');
      const limitNum = limitRaw ? parseInt(limitRaw, 10) : null;
      const limitSql = limitNum && limitNum > 0 ? `LIMIT ${Math.min(limitNum, 500)}` : '';

      const sql = `SELECT ${selectCols} FROM ${table} ${where.sql} ${orderSql} ${limitSql}`.trim();
      const stmt = env.DB.prepare(sql);
      const result = where.params.length > 0
        ? await stmt.bind(...where.params).all()
        : await stmt.all();

      const rows = (result.results || []).map((row) => fromDbRow(tableCfg, row));
      return jsonResponse({ data: rows });
    }

    if (method === 'POST') {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
      }

      // Inserción pública permitida únicamente para registrar teléfono de suscriptores_live
      if (table === 'suscriptores_live') {
        const rawRows = Array.isArray(body.rows) ? body.rows : [body.rows].filter(Boolean);
        if (rawRows.length !== 1) {
          return jsonResponse({ error: 'Solo se permite registrar un teléfono a la vez.' }, 400);
        }
        const rawPhone = String(rawRows[0]?.telefono || '').replace(/[\s\-\(\)\+\.]/g, '');
        if (!/^\d{10,15}$/.test(rawPhone)) {
          return jsonResponse({ error: 'Número de WhatsApp inválido.' }, 400);
        }

        const newId = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        await env.DB
          .prepare('INSERT INTO suscriptores_live (id, telefono, notificado, fecha_registro) VALUES (?, ?, 0, ?)')
          .bind(newId, rawPhone, nowIso)
          .run();

        return jsonResponse({
          data: [{ id: newId, telefono: rawPhone, notificado: false, fecha_registro: nowIso }]
        });
      }

      const auth = await verifyAdminRequest(request, env);
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);

      const action = body.action === 'upsert' ? 'upsert' : 'insert';
      const rawRows = Array.isArray(body.rows) ? body.rows : [body.rows].filter(Boolean);
      if (rawRows.length === 0 || rawRows.length > 50) {
        return jsonResponse({ error: 'Cantidad de registros inválida.' }, 400);
      }

      const insertedRows = [];
      for (const rowInput of rawRows) {
        if (!rowInput || typeof rowInput !== 'object') {
          return jsonResponse({ error: 'Registro inválido.' }, 400);
        }

        const row = { ...rowInput };
        if (tableCfg.defaultId && !row.id) {
          row.id = crypto.randomUUID();
        }
        if (tableCfg.createdCol && !row[tableCfg.createdCol]) {
          row[tableCfg.createdCol] = new Date().toISOString();
        }
        if (tableCfg.updatedCol) {
          row[tableCfg.updatedCol] = new Date().toISOString();
        }

        const cols = Object.keys(row).filter((col) => tableCfg.columns.has(col));
        if (cols.length === 0) {
          return jsonResponse({ error: 'No hay columnas válidas para guardar.' }, 400);
        }

        const placeholders = cols.map(() => '?').join(', ');
        const values = cols.map((col) => toDbValue(tableCfg, col, row[col]));

        if (action === 'upsert') {
          const conflictCol = String(body.onConflict || '');
          if (!tableCfg.upsertConflictCols?.has(conflictCol)) {
            return jsonResponse({ error: 'Columna de conflicto no permitida para upsert.' }, 400);
          }
          const updateCols = cols.filter((c) => c !== 'id' && c !== conflictCol);
          const updateSql = updateCols.map((c) => `${c} = excluded.${c}`).join(', ');
          const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${conflictCol}) DO UPDATE SET ${updateSql} RETURNING *`;
          const resRow = await env.DB.prepare(sql).bind(...values).first();
          insertedRows.push(fromDbRow(tableCfg, resRow));
        } else {
          const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`;
          const resRow = await env.DB.prepare(sql).bind(...values).first();
          insertedRows.push(fromDbRow(tableCfg, resRow));
        }
      }

      return jsonResponse({ data: body.single ? insertedRows[0] || null : insertedRows });
    }

    if (method === 'PATCH') {
      const auth = await verifyAdminRequest(request, env);
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);

      const body = await request.json().catch(() => null);
      const valuesObj = body?.values;
      const filters = parseJsonParam(url.searchParams.get('filters'), body?.filters || []);
      if (!valuesObj || typeof valuesObj !== 'object' || !Array.isArray(filters) || filters.length === 0) {
        return jsonResponse({ error: 'Actualización inválida: requiere valores y al menos un filtro.' }, 400);
      }

      const updateCols = Object.keys(valuesObj).filter((col) => col !== 'id' && tableCfg.columns.has(col));
      if (updateCols.length === 0) {
        return jsonResponse({ error: 'No hay columnas válidas para actualizar.' }, 400);
      }

      const valuesToUpdate = { ...valuesObj };
      if (tableCfg.updatedCol && !updateCols.includes(tableCfg.updatedCol)) {
        updateCols.push(tableCfg.updatedCol);
        valuesToUpdate[tableCfg.updatedCol] = new Date().toISOString();
      }

      const setSql = updateCols.map((col) => `${col} = ?`).join(', ');
      const setParams = updateCols.map((col) => toDbValue(tableCfg, col, valuesToUpdate[col]));
      const where = buildWhereClause(tableCfg, filters);

      const sql = `UPDATE ${table} SET ${setSql} ${where.sql} RETURNING *`;
      const result = await env.DB.prepare(sql).bind(...setParams, ...where.params).all();
      const rows = (result.results || []).map((row) => fromDbRow(tableCfg, row));
      return jsonResponse({ data: rows });
    }

    if (method === 'DELETE') {
      const auth = await verifyAdminRequest(request, env);
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);

      const filters = parseJsonParam(url.searchParams.get('filters'), []);
      if (!Array.isArray(filters) || filters.length === 0) {
        return jsonResponse({ error: 'Eliminación inválida: requiere al menos un filtro.' }, 400);
      }

      const where = buildWhereClause(tableCfg, filters);
      const sql = `DELETE FROM ${table} ${where.sql}`;
      await env.DB.prepare(sql).bind(...where.params).run();
      return jsonResponse({ data: [] });
    }

    return jsonResponse({ error: 'Método HTTP no soportado.' }, 405);
  } catch (err) {
    console.error(`Error en /api/db/${table}:`, err);
    return jsonResponse({ error: err.message || 'Error en la base de datos D1.' }, 500);
  }
}
