// Innlogging og synk mot Supabase, med vanlig fetch (ingen ekstra biblioteker).
// Appen jobber alltid mot lokal lagring først, og synker i bakgrunnen.
// Endringer gjort uten nett ligger i en kø ("outbox") til nettet er tilbake.
import { LocalAdapter } from './store.js';

const SESSION_KEY = 'husapp:_session';

export class CloudApi {
  constructor(url, key, storage = globalThis.localStorage) {
    this.url = url.replace(/\/$/, '');
    this.key = key;
    this.storage = storage;
    try { this.session = JSON.parse(storage.getItem(SESSION_KEY)); } catch { this.session = null; }
  }
  get user() { return this.session?.user ?? null; }

  _saveSession(s) {
    this.session = s ? { ...s, expires_at: s.expires_at ?? Math.floor(Date.now() / 1000) + (s.expires_in || 3600) } : null;
    try { s ? this.storage.setItem(SESSION_KEY, JSON.stringify(this.session)) : this.storage.removeItem(SESSION_KEY); } catch {}
  }

  async _auth(path, body) {
    const res = await fetch(`${this.url}/auth/v1/${path}`, {
      method: 'POST', headers: { apikey: this.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => { throw new Error(norskFeil('failed to fetch')); });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(norskFeil(json.msg || json.error_description || json.message || `Feil ${res.status}`));
    return json;
  }

  async signUp(email, password) {
    const r = await this._auth('signup', { email, password });
    if (r.access_token) { this._saveSession(r); return { loggedIn: true }; }
    return { loggedIn: false, confirmEmail: true };
  }
  async signIn(email, password) {
    this._saveSession(await this._auth('token?grant_type=password', { email, password }));
  }
  signOut() { this._saveSession(null); }

  async _token() {
    if (!this.session) throw new Error('Ikke innlogget');
    if (this.session.expires_at - 60 < Date.now() / 1000) {
      try { this._saveSession(await this._auth('token?grant_type=refresh_token', { refresh_token: this.session.refresh_token })); }
      catch (e) { if (navigator.onLine) this._saveSession(null); throw e; }
    }
    return this.session.access_token;
  }

  async rest(path, { method = 'GET', body, prefer } = {}) {
    const headers = { apikey: this.key, Authorization: `Bearer ${await this._token()}`, 'Content-Type': 'application/json' };
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(`${this.url}/rest/v1/${path}`, { method, headers, body: body && JSON.stringify(body) });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(norskFeil(j.message || `Feil ${res.status}`));
    }
    return res.status === 204 ? null : res.json().catch(() => null);
  }

  // Bilder i Supabase Storage (privat bøtte «bilder», mappe per husstand).
  async uploadImage(path, blob) {
    const res = await fetch(`${this.url}/storage/v1/object/bilder/${path}`, {
      method: 'POST', body: blob,
      headers: { apikey: this.key, Authorization: `Bearer ${await this._token()}`, 'Content-Type': blob.type || 'image/jpeg', 'x-upsert': 'true' },
    }).catch(() => { throw new Error(norskFeil('failed to fetch')); });
    if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(norskFeil(j.message || j.error || `Feil ${res.status}`)); }
    return path;
  }
  async downloadImage(path) {
    const res = await fetch(`${this.url}/storage/v1/object/authenticated/bilder/${path}`, {
      headers: { apikey: this.key, Authorization: `Bearer ${await this._token()}` },
    });
    if (!res.ok) throw new Error(`Bilde ikke funnet (${res.status})`);
    return res.blob();
  }

  // Les en oppskrift fra bilder med Edge Function «les-oppskrift» (Claude).
  async readRecipe(images) {
    const res = await fetch(`${this.url}/functions/v1/les-oppskrift`, {
      method: 'POST', body: JSON.stringify({ images }),
      headers: { apikey: this.key, Authorization: `Bearer ${await this._token()}`, 'Content-Type': 'application/json' },
    }).catch(() => { throw new Error(norskFeil('failed to fetch')); });
    const j = await res.json().catch(() => ({}));
    if (res.status === 404) throw new Error('Bildelesing er ikke satt opp ennå (funksjonen «les-oppskrift» mangler i Supabase).');
    if (!res.ok || !j.recipe) throw new Error(j.error || `Feil ${res.status}`);
    return j.recipe;
  }

  // Les en kvittering fra bilder med Edge Function «les-kvittering» (Claude).
  async readReceipt(images) {
    const res = await fetch(`${this.url}/functions/v1/les-kvittering`, {
      method: 'POST', body: JSON.stringify({ images }),
      headers: { apikey: this.key, Authorization: `Bearer ${await this._token()}`, 'Content-Type': 'application/json' },
    }).catch(() => { throw new Error(navigator.onLine === false ? norskFeil('failed to fetch')
      : 'Fikk ikke svar fra funksjonen «les-kvittering». Sjekk at den er lagt inn (deployet) i Supabase under Edge Functions.'); });
    const j = await res.json().catch(() => ({}));
    if (res.status === 404) throw new Error('Kvitteringslesing er ikke satt opp ennå (funksjonen «les-kvittering» mangler i Supabase).');
    if (!res.ok || !j.receipt) throw new Error(j.error || `Feil ${res.status}`);
    return j.receipt;
  }

  // Midlertidige lenker til private bilder (brukes i eksporten). Gir { sti: url }.
  async signImages(paths, expiresIn = 7 * 24 * 3600) {
    if (!paths.length) return {};
    const res = await fetch(`${this.url}/storage/v1/object/sign/bilder`, {
      method: 'POST', body: JSON.stringify({ expiresIn, paths }),
      headers: { apikey: this.key, Authorization: `Bearer ${await this._token()}`, 'Content-Type': 'application/json' },
    });
    if (!res.ok) throw new Error(`Klarte ikke å lage lenker (${res.status})`);
    const out = {};
    for (const x of await res.json()) if (x.signedURL) out[x.path] = `${this.url}/storage/v1${x.signedURL}`;
    return out;
  }

  // Slett bilder fra lagringen (f.eks. gamle kjøleskapsbilder).
  async deleteImages(paths) {
    if (!paths.length) return;
    const res = await fetch(`${this.url}/storage/v1/object/bilder`, {
      method: 'DELETE', body: JSON.stringify({ prefixes: paths }),
      headers: { apikey: this.key, Authorization: `Bearer ${await this._token()}`, 'Content-Type': 'application/json' },
    }).catch(() => { throw new Error(norskFeil('failed to fetch')); });
    if (!res.ok) throw new Error(`Klarte ikke å slette bilder (${res.status})`);
  }

  // Kjøleskap: tolk bilder (mode «analyser») eller foreslå retter (mode «forslag»). Edge Function «kjoleskap».
  async fridge(body) {
    const res = await fetch(`${this.url}/functions/v1/kjoleskap`, {
      method: 'POST', body: JSON.stringify(body),
      headers: { apikey: this.key, Authorization: `Bearer ${await this._token()}`, 'Content-Type': 'application/json' },
    }).catch(() => { throw new Error(navigator.onLine === false ? norskFeil('failed to fetch')
      : 'Fikk ikke svar fra funksjonen «kjoleskap». Sjekk at den er lagt inn (deployet) i Supabase under Edge Functions.'); });
    const j = await res.json().catch(() => ({}));
    if (res.status === 404) throw new Error('Kjøleskapet er ikke satt opp ennå (funksjonen «kjoleskap» mangler i Supabase).');
    if (!res.ok || j.error) throw new Error(j.error || `Feil ${res.status}`);
    return j;
  }

  // Kalender: Google-kalender (mode «ics») og HIM-tømming (mode «him»). Edge Function «kalender».
  async calendar(body) {
    const res = await fetch(`${this.url}/functions/v1/kalender`, {
      method: 'POST', body: JSON.stringify(body),
      headers: { apikey: this.key, Authorization: `Bearer ${await this._token()}`, 'Content-Type': 'application/json' },
    }).catch(() => { throw new Error(navigator.onLine === false ? norskFeil('failed to fetch')
      : 'Fikk ikke svar fra funksjonen «kalender». Sjekk at den er lagt inn (deployet) i Supabase under Edge Functions.'); });
    const j = await res.json().catch(() => ({}));
    if (res.status === 404) throw new Error('Funksjonen «kalender» mangler i Supabase (se oppsettet i README).');
    if (!res.ok || j.error) throw new Error(j.error || `Feil ${res.status}`);
    return j;
  }

  async myHouseholds() { return this.rest('households?select=id,name,invite_code'); }
  async createHousehold(name) { return this.rest('rpc/create_household', { method: 'POST', body: { p_name: name } }); }
  async joinHousehold(code, role = 'adult') { return this.rest('rpc/join_household', { method: 'POST', body: { p_code: code, p_role: role } }); }
}

function norskFeil(msg) {
  const m = String(msg);
  if (/invalid login/i.test(m)) return 'Feil e-post eller passord.';
  if (/email not confirmed/i.test(m)) return 'E-posten er ikke bekreftet ennå. Sjekk innboksen din.';
  if (/already registered/i.test(m)) return 'Det finnes allerede en konto med denne e-posten. Logg inn i stedet.';
  if (/password should be/i.test(m)) return 'Passordet må ha minst 6 tegn.';
  if (/failed to fetch|network/i.test(m)) return 'Får ikke kontakt med serveren.';
  return m;
}

// Lokal lagring + synk. Samme grensesnitt som LocalAdapter, så skjermene merker ingen forskjell.
export class SyncAdapter extends LocalAdapter {
  constructor(api, householdId, storage) {
    super(storage);
    this.api = api;
    this.hid = householdId;
    this.syncing = false;
    this.lastError = null;
    this._timer = null;
  }
  _meta() { try { return JSON.parse(this.storage.getItem('husapp:_sync')) || {}; } catch { return {}; } }
  _setMeta(m) { try { this.storage.setItem('husapp:_sync', JSON.stringify(m)); } catch {} }
  _outbox() { try { return JSON.parse(this.storage.getItem('husapp:_outbox')) || {}; } catch { return {}; } }
  _setOutbox(o) { try { this.storage.setItem('husapp:_outbox', JSON.stringify(o)); } catch {} }
  get pending() { return Object.keys(this._outbox()).length; }

  _enqueue(col, rec, deleted = false) {
    const o = this._outbox();
    o[`${col}|${rec.id}`] = { collection: col, id: rec.id, data: rec, updated_at: rec.updatedAt ?? Date.now(), deleted };
    this._setOutbox(o);
    this.scheduleSync();
  }

  async put(col, obj) { const rec = await super.put(col, obj); this._enqueue(col, rec); return rec; }
  async putMany(col, objs) {
    const recs = await super.putMany(col, objs);
    for (const r of recs) this._enqueue(col, r);
    return recs;
  }
  async remove(col, id) {
    await super.remove(col, id);
    this._enqueue(col, { id, updatedAt: Date.now() }, true);
  }
  async removeWhere(col, pred) {
    const gone = Object.values(this._read(col)).filter(pred);
    await super.removeWhere(col, pred);
    const now = Date.now();
    for (const r of gone) this._enqueue(col, { id: r.id, updatedAt: now }, true);
  }

  // Legg alt som finnes lokalt i køen (brukes når man oppretter en ny husstand).
  enqueueAll(cols) {
    for (const col of cols) for (const r of Object.values(this._read(col))) this._enqueue(col, r);
  }

  scheduleSync(delay = 600) {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.sync(), delay);
  }

  async sync() {
    if (this.syncing || !navigator.onLine || !this.api.user) return;
    this.syncing = true;
    let changed = false;
    try {
      // 1) send lokale endringer
      const out = this._outbox();
      const rows = Object.values(out).map((e) => ({
        household_id: this.hid, collection: e.collection, id: e.id,
        data: e.deleted ? {} : e.data, updated_at: e.updated_at, deleted: e.deleted,
      }));
      if (rows.length) {
        await this.api.rest('items?on_conflict=household_id,collection,id', {
          method: 'POST', body: rows, prefer: 'resolution=merge-duplicates,return=minimal',
        });
        const now = this._outbox();
        for (const [k, e] of Object.entries(out)) if (now[k]?.updated_at === e.updated_at) delete now[k];
        this._setOutbox(now);
      }
      // 2) hent det som er nytt fra de andre
      const meta = this._meta();
      let cursor = meta.cursor || '1970-01-01T00:00:00Z';
      for (;;) {
        const batch = await this.api.rest(
          `items?select=collection,id,data,updated_at,deleted,server_updated_at&household_id=eq.${this.hid}` +
          `&server_updated_at=gt.${encodeURIComponent(cursor)}&order=server_updated_at.asc&limit=500`);
        if (!batch.length) break;
        changed = this._apply(batch) || changed;
        cursor = batch[batch.length - 1].server_updated_at;
        if (batch.length < 500) break;
      }
      this._setMeta({ ...meta, cursor, lastSync: Date.now() });
      this.lastError = null;
    } catch (e) {
      this.lastError = e.message;
    } finally {
      this.syncing = false;
      this.listeners.forEach((fn) => fn(changed ? '_remote' : '_status'));
    }
  }

  _apply(rows) {
    const out = this._outbox();
    const byCol = {};
    for (const r of rows) (byCol[r.collection] ||= []).push(r);
    let changed = false;
    for (const [col, list] of Object.entries(byCol)) {
      const data = this._read(col);
      for (const r of list) {
        const pend = out[`${col}|${r.id}`];
        if (pend && pend.updated_at > r.updated_at) continue; // vår endring er nyere
        const local = data[r.id];
        if (r.deleted) { if (local && (local.updatedAt || 0) <= r.updated_at) { delete data[r.id]; changed = true; } }
        else if (!local || (local.updatedAt || 0) <= r.updated_at) { data[r.id] = { ...r.data, updatedAt: r.updated_at }; changed = true; }
      }
      try { this.storage.setItem('husapp:' + col, JSON.stringify(data)); } catch {}
    }
    return changed;
  }

  // Tøm lokale data (når man blir med i en eksisterende husstand).
  resetLocal(cols) {
    for (const c of cols) this.storage.removeItem('husapp:' + c);
    this.storage.removeItem('husapp:_outbox');
    this.storage.removeItem('husapp:_sync');
  }
}
