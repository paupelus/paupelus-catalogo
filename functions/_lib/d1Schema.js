let schemaReady = false;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS productos (
    id TEXT PRIMARY KEY,
    categoria TEXT NOT NULL,
    subcategoria TEXT,
    nombre TEXT NOT NULL,
    color TEXT,
    largo_cm INTEGER,
    tipo TEXT,
    precio REAL NOT NULL DEFAULT 0,
    numero_exhibicion INTEGER,
    descripcion TEXT,
    foto_url TEXT,
    video_url TEXT,
    activo INTEGER NOT NULL DEFAULT 1,
    agotado INTEGER NOT NULL DEFAULT 0,
    eliminado_en TEXT,
    creado_en TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS reels (
    id TEXT PRIMARY KEY,
    posicion INTEGER NOT NULL UNIQUE,
    plataforma TEXT NOT NULL,
    titulo TEXT NOT NULL,
    link TEXT,
    portada_url TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS videos_promocionales (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    descripcion TEXT,
    orden INTEGER DEFAULT 1,
    video_url TEXT NOT NULL,
    portada_url TEXT,
    activo INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS tutoriales (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    descripcion TEXT,
    tipo TEXT NOT NULL,
    link_externo TEXT,
    video_url TEXT,
    portada_url TEXT,
    orden INTEGER DEFAULT 1,
    activo INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS suscriptores_live (
    id TEXT PRIMARY KEY,
    telefono TEXT NOT NULL,
    notificado INTEGER NOT NULL DEFAULT 0,
    fecha_registro TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS visitas_pagina (
    id TEXT PRIMARY KEY,
    pagina TEXT NOT NULL DEFAULT 'index',
    ultima_actividad TEXT NOT NULL DEFAULT (datetime('now')),
    fecha_creacion TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS config_admin (
    clave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  )`
];

/**
 * Inicializa las tablas en Cloudflare D1 de forma idempotente (una vez por isolate).
 */
export async function ensureD1Schema(db) {
  if (!db) {
    throw new Error('El binding D1 DB no está configurado en Cloudflare Pages.');
  }
  if (schemaReady) return;

  await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
  schemaReady = true;
}
