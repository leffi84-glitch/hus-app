// Datalag. Resten av appen snakker bare med dette grensesnittet, slik at vi
// senere kan bytte til Supabase/PocketBase uten å skrive om skjermene.
//
// Samlinger: recipes, weeks, shopping, settings
// Hver post har { id, updatedAt } slik at synk kan bruke "siste endring vinner".

const PREFIX = 'husapp:';

export class LocalAdapter {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.listeners = new Set();
  }
  _read(col) {
    try { return JSON.parse(this.storage.getItem(PREFIX + col)) || {}; }
    catch { return {}; }
  }
  _write(col, data) {
    try { this.storage.setItem(PREFIX + col, JSON.stringify(data)); }
    catch (e) { console.warn('Kunne ikke lagre', e); }
    this.listeners.forEach((fn) => fn(col));
  }
  async list(col) { return Object.values(this._read(col)); }
  async get(col, id) { return this._read(col)[id] ?? null; }
  async put(col, obj) {
    const data = this._read(col);
    const rec = { ...obj, id: obj.id || newId(), updatedAt: Date.now() };
    data[rec.id] = rec;
    this._write(col, data);
    return rec;
  }
  async putMany(col, objs) {
    const data = this._read(col);
    const now = Date.now();
    const recs = objs.map((o) => ({ ...o, id: o.id || newId(), updatedAt: now }));
    for (const rec of recs) data[rec.id] = rec;
    this._write(col, data);
    return recs;
  }
  async remove(col, id) {
    const data = this._read(col);
    delete data[id];
    this._write(col, data);
  }
  async removeWhere(col, pred) {
    const data = this._read(col);
    for (const [id, v] of Object.entries(data)) if (pred(v)) delete data[id];
    this._write(col, data);
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}

export function newId() {
  return (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));
}
