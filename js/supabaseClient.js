const SESSION_STORAGE_KEY = 'paupelus_admin_session';

function readStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.access_token ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredSession(session) {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignorar si storage está bloqueado
  }
}

class D1QueryBuilder {
  constructor(table) {
    this.table = table;
    this.action = 'select';
    this.selectCols = '*';
    this.filters = [];
    this.orders = [];
    this.payload = null;
    this.onConflict = null;
    this.isSingle = false;
    this.limitCount = null;
  }

  select(columns = '*') {
    this.selectCols = columns;
    return this;
  }

  insert(rows) {
    this.action = 'insert';
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }

  upsert(rows, options = {}) {
    this.action = 'upsert';
    this.payload = Array.isArray(rows) ? rows : [rows];
    this.onConflict = options.onConflict || null;
    return this;
  }

  update(values) {
    this.action = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.action = 'delete';
    return this;
  }

  eq(col, val) {
    this.filters.push({ op: 'eq', col, val });
    return this;
  }

  lt(col, val) {
    this.filters.push({ op: 'lt', col, val });
    return this;
  }

  order(col, options = {}) {
    this.orders.push({
      col,
      ascending: options.ascending !== false,
      nullsFirst: options.nullsFirst
    });
    return this;
  }

  limit(n) {
    this.limitCount = n;
    return this;
  }

  single() {
    this.isSingle = true;
    return this;
  }

  async execute() {
    const session = readStoredSession();
    const headers = {};
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }

    const baseUrl = `/api/db/${encodeURIComponent(this.table)}`;
    let url = baseUrl;
    const fetchOpts = { method: 'GET', headers };

    if (this.action === 'select') {
      const params = new URLSearchParams();
      if (this.selectCols && this.selectCols !== '*') params.set('select', this.selectCols);
      if (this.filters.length) params.set('filters', JSON.stringify(this.filters));
      if (this.orders.length) params.set('orders', JSON.stringify(this.orders));
      if (this.limitCount) params.set('limit', String(this.limitCount));
      const qs = params.toString();
      if (qs) url = `${baseUrl}?${qs}`;
    } else if (this.action === 'insert' || this.action === 'upsert') {
      fetchOpts.method = 'POST';
      headers['Content-Type'] = 'application/json';
      fetchOpts.body = JSON.stringify({
        action: this.action,
        rows: this.payload,
        onConflict: this.onConflict,
        single: this.isSingle
      });
    } else if (this.action === 'update') {
      fetchOpts.method = 'PATCH';
      headers['Content-Type'] = 'application/json';
      const params = new URLSearchParams();
      if (this.filters.length) params.set('filters', JSON.stringify(this.filters));
      const qs = params.toString();
      if (qs) url = `${baseUrl}?${qs}`;
      fetchOpts.body = JSON.stringify({
        values: this.payload,
        filters: this.filters
      });
    } else if (this.action === 'delete') {
      fetchOpts.method = 'DELETE';
      const params = new URLSearchParams();
      if (this.filters.length) params.set('filters', JSON.stringify(this.filters));
      const qs = params.toString();
      if (qs) url = `${baseUrl}?${qs}`;
    }

    try {
      const res = await fetch(url, fetchOpts);
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 401 && session) {
          writeStoredSession(null);
        }
        return {
          data: null,
          error: new Error(json?.error || `Error de servidor (HTTP ${res.status})`)
        };
      }
      return {
        data: json?.data ?? null,
        error: null
      };
    } catch (err) {
      return {
        data: null,
        error: err instanceof Error ? err : new Error(String(err))
      };
    }
  }

  then(onFulfilled, onRejected) {
    return this.execute().then(onFulfilled, onRejected);
  }
}

export const supabaseClient = {
  from(table) {
    return new D1QueryBuilder(table);
  },

  auth: {
    async signInWithPassword({ email, password }) {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.session?.access_token) {
          return {
            data: { session: null, user: null },
            error: { message: json?.error || 'Credenciales incorrectas.' }
          };
        }
        writeStoredSession(json.session);
        return {
          data: { session: json.session, user: json.session.user },
          error: null
        };
      } catch (err) {
        return {
          data: { session: null, user: null },
          error: { message: err?.message || 'Error de conexión al iniciar sesión.' }
        };
      }
    },

    async signOut() {
      writeStoredSession(null);
      try {
        await fetch('/api/auth/logout', { method: 'POST' });
      } catch {
        // Ignorar errores de red al cerrar sesión local
      }
      return { error: null };
    },

    async getSession() {
      const stored = readStoredSession();
      if (!stored) {
        return { data: { session: null }, error: null };
      }

      try {
        const res = await fetch('/api/auth/session', {
          headers: { Authorization: `Bearer ${stored.access_token}` }
        });
        if (res.status === 401 || res.status === 403 || res.status === 503) {
          writeStoredSession(null);
          return { data: { session: null }, error: null };
        }
        if (!res.ok) {
          return { data: { session: stored }, error: null };
        }
        const json = await res.json().catch(() => null);
        if (!json?.session?.user) {
          writeStoredSession(null);
          return { data: { session: null }, error: null };
        }
        return {
          data: {
            session: {
              ...stored,
              user: json.session.user
            }
          },
          error: null
        };
      } catch {
        return { data: { session: stored }, error: null };
      }
    }
  }
};
