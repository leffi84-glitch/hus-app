// Kvitteringer: ren logikk (søk, reklamasjonsfrist, eksport). Ingen DOM, så den kan testes med node.
//
// En kvittering (samling «receipts») ser slik ut:
// { id, photos: [sti], status: 'leser'|'lest'|'feil', readError,
//   store, orgNr, date: 'YYYY-MM-DD', time, total, currency, vat,
//   payment: 'kort'|'vipps'|'kontant'|'kreditt'|'faktura'|'gavekort'|'annet'|'ukjent', cardLast4,
//   items: [{ name, qty, amount, category, lifespan: 'forbruk'|'vanlig'|'lang' }],
//   category, tags: [], summary, note, warrantyMonths, returnDays, createdBy, createdAt }
//   + createdByName (hvem som lagret), forWhom (medlem-id i husstanden eller 'felles'), work (jobb/refunderes)

// Kategoriene er laget for et privat årsregnskap. Rekkefølgen er den som vises i appen.
export const RECEIPT_CATEGORIES = [
  { id: 'dagligvarer', name: 'Mat og dagligvarer' },
  { id: 'husholdning', name: 'Husholdning (vask, papir o.l.)' },
  { id: 'restaurant', name: 'Restaurant og kafé' },
  { id: 'bolig', name: 'Bolig, verktøy og hage' },
  { id: 'interior', name: 'Møbler og interiør' },
  { id: 'elektronikk', name: 'Elektronikk og hvitevarer' },
  { id: 'klaer', name: 'Klær og sko' },
  { id: 'barn', name: 'Barn' },
  { id: 'helse', name: 'Helse, apotek og pleie' },
  { id: 'fritid', name: 'Fritid, sport og hobby' },
  { id: 'transport', name: 'Bil og transport' },
  { id: 'hytte', name: 'Hytta' },
  { id: 'gaver', name: 'Gaver' },
  { id: 'tjenester', name: 'Tjenester og reparasjoner' },
  { id: 'annet', name: 'Annet' },
];
export const PAYMENTS = [
  { id: 'kort', name: 'Bankkort' }, { id: 'vipps', name: 'Vipps' }, { id: 'kontant', name: 'Kontant' },
  { id: 'kreditt', name: 'Kredittkort' }, { id: 'faktura', name: 'Faktura / delbetaling' },
  { id: 'gavekort', name: 'Gavekort' }, { id: 'annet', name: 'Annet' }, { id: 'ukjent', name: 'Ukjent' },
];
const catNames = Object.fromEntries(RECEIPT_CATEGORIES.map((c) => [c.id, c.name]));
const payNames = Object.fromEntries(PAYMENTS.map((p) => [p.id, p.name]));
export const categoryName = (id) => catNames[id] || 'Annet';
export const paymentName = (id) => payNames[id] || '';

// ---------- datoer ----------
const pad = (n) => String(n).padStart(2, '0');
export function addMonths(ymd, months) {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}
export function addDaysYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
export const fmtDate = (ymd) => (ymd ? ymd.split('-').reverse().join('.') : '');
export const fmtKr = (n) => (n == null || Number.isNaN(+n) ? '' :
  (+n).toLocaleString('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kr');

// ---------- frister ----------
// Reklamasjon etter forbrukerkjøpsloven: 2 år, eller 5 år for ting som skal vare vesentlig lenger
// (hvitevarer, TV, møbler, verktøy o.l.). Forbruksvarer (mat o.l.) gir ingen frist å følge med på.
// Gir { until, years } eller null.
export function claimDeadline(r) {
  if (!r?.date) return null;
  const spans = (r.items || []).map((i) => i.lifespan);
  const years = spans.includes('lang') ? 5 : spans.includes('vanlig') ? 2 : 0;
  return years ? { until: addMonths(r.date, years * 12), years } : null;
}
// Garanti fra butikk/produsent, hvis den står på kvitteringen.
export const warrantyUntil = (r) => (r?.date && r.warrantyMonths ? addMonths(r.date, r.warrantyMonths) : null);
// Bytterett / åpent kjøp.
export const returnUntil = (r) => (r?.date && r.returnDays ? addDaysYmd(r.date, r.returnDays) : null);

// Hovedkategori = kategorien med størst beløp blant varelinjene.
export function mainCategory(items = []) {
  const sum = {};
  for (const i of items) sum[i.category || 'annet'] = (sum[i.category || 'annet'] || 0) + Math.abs(+i.amount || 0);
  return Object.entries(sum).sort((a, b) => b[1] - a[1])[0]?.[0] || 'annet';
}

// Summer per kategori for én kvittering. Rabatter (negative linjer) trekkes fra der de hører hjemme.
// Avvik mellom varelinjene og totalen (pant, avrunding …) legges på kvitteringens hovedkategori.
export function splitByCategory(r) {
  const out = {};
  for (const i of r.items || []) out[i.category || 'annet'] = round2((out[i.category || 'annet'] || 0) + (+i.amount || 0));
  const diff = round2((+r.total || 0) - Object.values(out).reduce((a, b) => a + b, 0));
  if (diff) { const c = r.category || 'annet'; out[c] = round2((out[c] || 0) + diff); }
  return out;
}
const round2 = (n) => Math.round(n * 100) / 100;

// ---------- hvem ----------
// people: { medlem-id: navn } fra husstanden. 'felles' = hele husstanden.
export function forWhomName(r, people = {}) {
  if (!r.forWhom) return '';
  return r.forWhom === 'felles' ? 'Felles' : people[r.forWhom] || r.forWhom;
}

// ---------- søk og filter ----------
export function searchText(r, people = {}) {
  return [r.store, r.summary, r.note, categoryName(r.category), paymentName(r.payment), r.cardLast4,
    forWhomName(r, people), r.createdByName, r.work ? 'jobb refunderes' : '',
    ...(r.tags || []), ...(r.items || []).map((i) => i.name), fmtDate(r.date), r.total != null ? String(r.total).replace('.', ',') : '']
    .filter(Boolean).join(' ').toLowerCase();
}
// month ('01'–'12') gjelder bare sammen med year.
export function filterReceipts(list, { q = '', year = '', month = '', category = '' } = {}) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const prefix = year ? (month ? `${year}-${month}` : year) : '';
  return list
    .filter((r) => !prefix || (r.date || '').startsWith(prefix))
    .filter((r) => !category || r.category === category || (r.items || []).some((i) => i.category === category))
    .filter((r) => { const t = searchText(r); return words.every((w) => t.includes(w)); })
    .sort((a, b) => (b.date || '9999').localeCompare(a.date || '9999') || (b.createdAt || 0) - (a.createdAt || 0));
}
export const MONTHS = ['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'];
export const receiptYears = (list) => [...new Set(list.map((r) => (r.date || '').slice(0, 4)).filter(Boolean))].sort().reverse();

// ---------- fra Claude ----------
// Gjør svaret fra Edge Function «les-kvittering» om til felt på kvitteringen.
// Det brukeren har skrevet selv (notat, egne tagger) beholdes.
export function applyReading(rec, x) {
  const items = (x.items || []).map((i) => ({
    name: i.name, qty: i.quantity ?? null, amount: +i.amount || 0, category: i.category || 'annet', lifespan: i.lifespan || 'forbruk',
  }));
  return {
    ...rec,
    status: 'lest', readError: null, readAt: Date.now(),
    store: x.store || rec.store || '', orgNr: x.orgNr || null,
    date: x.date || rec.date || null, time: x.time || null,
    total: x.total ?? null, currency: x.currency || 'NOK', vat: x.vat ?? null,
    payment: x.paymentMethod || 'ukjent', cardLast4: x.cardLast4 || null,
    items,
    category: x.category || mainCategory(items),
    tags: [...new Set([...(rec.tags || []), ...(x.tags || [])].map((t) => t.toLowerCase().trim()).filter(Boolean))],
    summary: x.summary || '',
    warrantyMonths: x.warrantyMonths || null, returnDays: x.returnDays || null,
  };
}

// ---------- eksport ----------
// CSV med én rad per varelinje, klar for Excel (semikolon, desimalkomma) og for Claude.
// links: { sti: filnavn } – i ZIP-eksporten peker «Bilde» på fila i mappa bilder/.
export const CSV_HEADER = ['Dato', 'Butikk', 'Org.nr', 'Vare', 'Antall', 'Beløp', 'Kategori', 'Varighet',
  'Kvittering totalt', 'Betaling', 'Kort (siste 4)', 'Tagger', 'Reklamasjon til', 'Garanti til', 'Bytterett til',
  'Gjelder', 'Jobb/refunderes', 'Lagret av', 'Notat', 'Kvittering-id', 'Bilde'];
const LIFESPAN = { forbruk: 'forbruksvare', vanlig: 'vanlig (2 år)', lang: 'lang levetid (5 år)' };

export function toCsv(list, links = {}, people = {}) {
  const num = (n) => (n == null || n === '' ? '' : String(round2(+n)).replace('.', ','));
  const cell = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [CSV_HEADER];
  for (const r of list) {
    const claim = claimDeadline(r);
    const common = (name, qty, amount, cat, life) => [
      r.date || '', r.store || '', r.orgNr || '', name, qty ?? '', num(amount), categoryName(cat), LIFESPAN[life] || '',
      num(r.total), paymentName(r.payment), r.cardLast4 || '', (r.tags || []).join(', '),
      claim?.until || '', warrantyUntil(r) || '', returnUntil(r) || '',
      forWhomName(r, people), r.work ? 'ja' : 'nei', r.createdByName || '', r.note || '', r.id,
      (r.photos || []).map((p) => links[p] || p).join(' '),
    ];
    const items = r.items || [];
    for (const i of items) rows.push(common(i.name, i.qty, i.amount, i.category, i.lifespan));
    const diff = round2((+r.total || 0) - items.reduce((a, i) => a + (+i.amount || 0), 0));
    if (!items.length) rows.push(common(r.summary || '(ikke lest)', '', r.total, r.category, ''));
    else if (diff && r.total != null) rows.push(common('Differanse (rabatt, pant, avrunding o.l.)', '', diff, r.category, ''));
  }
  return '\ufeff' + rows.map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';
}

// JSON med alle felt, frister regnet ut, og filnavnet til bildene i ZIP-en.
export function toJson(list, links = {}, people = {}) {
  return JSON.stringify({
    exported: new Date().toISOString(),
    note: 'Kvitteringer fra Hus-appen. Beløp i kroner inkl. mva. Varelinjer har kategori; «split» summerer per kategori. '
      + '«forWhom» er hvem kjøpet gjelder. «work: true» betyr jobbutgift som refunderes (reiseregning) og skal ikke med i det private regnskapet.',
    categories: Object.fromEntries(RECEIPT_CATEGORIES.map((c) => [c.id, c.name])),
    receipts: list.map((r) => ({
      id: r.id, date: r.date, time: r.time, store: r.store, orgNr: r.orgNr, total: r.total, currency: r.currency || 'NOK', vat: r.vat,
      payment: r.payment, cardLast4: r.cardLast4, category: r.category, tags: r.tags || [], summary: r.summary, note: r.note,
      forWhom: forWhomName(r, people) || null, work: !!r.work, savedBy: r.createdByName || null,
      items: r.items || [], split: splitByCategory(r),
      claimUntil: claimDeadline(r)?.until || null, warrantyUntil: warrantyUntil(r), returnUntil: returnUntil(r),
      photos: (r.photos || []).map((p) => ({ path: p, file: links[p] || null })),
    })),
  }, null, 2);
}

// ---------- ZIP ----------
// Filnavn for et kvitteringsbilde i ZIP-en, f.eks. «bilder/2026-12-19_obs-bygg-sandnes_baab77c2.jpg».
export function photoFileName(r, i) {
  const slug = (r.store || 'ukjent').toLowerCase()
    .replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a')
    .normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'ukjent';
  const part = (r.photos || []).length > 1 ? `-del${i + 1}` : '';
  return `bilder/${r.date || 'udatert'}_${slug}_${String(r.id).slice(0, 8)}${part}.jpg`;
}

// Lag en ZIP-fil (uten komprimering; JPEG er allerede komprimert). files: [{ name, data: Uint8Array }].
// Gir Uint8Array. Navn i UTF-8, så æøå vises riktig.
export function makeZip(files, when = new Date()) {
  const enc = new TextEncoder();
  const dosTime = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const dosDate = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const local = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = f.data;
    const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    local.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true); c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const parts = [...local, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0));
  let pos = 0;
  for (const p of parts) { out.set(p, pos); pos += p.length; }
  return out;
}

let CRC_TABLE = null;
function crc32(data) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Forklaring som legges i ZIP-en, så både folk og AI-verktøy forstår innholdet.
export const ZIP_README = `Kvitteringer fra Hus-appen

kvitteringer.csv  – én rad per vare (semikolon, desimalkomma). Kolonnen «Bilde» viser hvilken fil i mappa bilder/ som hører til.
kvitteringer.json – alle felt, inkludert summer per kategori («split») og frister.
bilder/           – bildene av kvitteringene. Lange kvitteringer kan ha flere deler (-del1, -del2 …).

Kolonnen «Gjelder» viser hvem kjøpet var til (eller Felles). «Jobb/refunderes» = ja betyr at kvitteringen også
går i en reiseregning eller refunderes av jobben, og skal ikke telles med i det private regnskapet.
«Lagret av» er hvem som tok bildet.

Beløp er i kroner inkludert mva. Reklamasjonsfrist er regnet ut fra kjøpsdato: 2 år, eller 5 år for ting med lang levetid.
`;
