// Falsk Supabase-server i minnet + to "telefoner"
const rows = new Map(); let clock = 0;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},writable:true,configurable:true});
globalThis.fetch = async (url, opt={}) => {
  const u = new URL(url); const ok = (b, s=200) => ({ ok: true, status: s, json: async () => b });
  if (!globalThis.navigator.onLine) throw new Error('Failed to fetch');
  if (u.pathname.endsWith('/items') && opt.method === 'POST') {
    for (const r of JSON.parse(opt.body)) {
      const k = `${r.household_id}|${r.collection}|${r.id}`; const old = rows.get(k);
      if (old && r.updated_at < old.updated_at) continue;
      rows.set(k, { ...r, server_updated_at: new Date(Date.UTC(2026,0,1) + (++clock)*1000).toISOString() });
    }
    return ok(null, 201);
  }
  if (u.pathname.endsWith('/items')) {
    const gt = u.searchParams.get('server_updated_at').slice(3);
    return ok([...rows.values()].filter(r => r.server_updated_at > gt).sort((a,b)=>a.server_updated_at<b.server_updated_at?-1:1));
  }
  throw new Error('ukjent ' + url);
};
class Mem { constructor(){this.m={};} getItem(k){return this.m[k]??null} setItem(k,v){this.m[k]=String(v)} removeItem(k){delete this.m[k]} }
const { CloudApi, SyncAdapter } = await import('../js/cloud.js');
const mk = () => { const s = new Mem(); s.setItem('husapp:_session', JSON.stringify({access_token:'t', expires_at: 9e9, user:{email:'x'}})); const api = new CloudApi('https://x.supabase.co','k',s); return new SyncAdapter(api,'H',s); };
const A = mk(), B = mk();
const assert = (c,m)=>{ console.log(c?'ok':'FEIL', m); if(!c) process.exitCode=1; };
const melk = await A.put('shopping', { id:'melk', name:'Melk', checked:false });
await A.sync(); await B.sync();
assert((await B.get('shopping','melk'))?.name === 'Melk', 'B får Melk fra A');
// B går offline og krysser av, A legger til brød
navigator.onLine = false;
await new Promise(r=>setTimeout(r,5));
await B.put('shopping', { ...(await B.get('shopping','melk')), checked:true });
await B.sync(); assert(B.pending === 1, 'B har 1 endring i kø offline');
navigator.onLine = true;
await A.put('shopping', { id:'brod', name:'Brød' }); await A.sync();
await B.sync(); await A.sync();
assert((await A.get('shopping','melk')).checked === true, 'A ser at B krysset av etter nett igjen');
assert((await B.get('shopping','brod'))?.name === 'Brød', 'B får Brød');
await A.removeWhere('shopping', i => i.checked); await A.sync(); await B.sync();
assert(!(await B.get('shopping','melk')), 'sletting når B');
assert(B.pending === 0 && A.pending === 0, 'køene er tomme');
