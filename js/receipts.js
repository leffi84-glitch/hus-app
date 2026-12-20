// Kvitteringer: ren logikk (søk, reklamasjonsfrist, eksport). Ingen DOM, så den kan testes med node.
//
// En kvittering (samling «receipts») ser slik ut:
// { id, photos: [sti], status: 'leser'|'lest'|'feil', readError,
//   store, orgNr, date: 'YYYY-MM-DD', time, total, currency, vat,
//   payment: 'kort'|'vipps'|'kontant'|'kreditt'|'faktura'|'gavekort'|'annet'|'ukjent', cardLast4,
//   items: [{ name, qty, amount, category, lifespan: 'forbruk'|'vanlig'|'lang' }],
//   category, tags: [], summary, note, warrantyMonths, returnDays, createdBy, createdAt }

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

// ---------- søk og filter ----------
export function searchText(r) {
  return [r.store, r.summary, r.note, categoryName(r.category), paymentName(r.payment), r.cardLast4,
    ...(r.tags || []), ...(r.items || []).map((i) => i.name), fmtDate(r.date), r.total != null ? String(r.total).replace('.', ',') : '']
    .filter(Boolean).join(' ').toLowerCase();
}
export function filterReceipts(list, { q = '', year = '', category = '' } = {}) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return list
    .filter((r) => !year || (r.date || '').startsWith(year))
    .filter((r) => !category || r.category === category || (r.items || []).some((i) => i.category === category))
    .filter((r) => { const t = searchText(r); return words.every((w) => t.includes(w)); })
    .sort((a, b) => (b.date || '9999').localeCompare(a.date || '9999') || (b.createdAt || 0) - (a.createdAt || 0));
}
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
// links: { sti: url } med lenker til bildene (valgfritt).
export const CSV_HEADER = ['Dato', 'Butikk', 'Org.nr', 'Vare', 'Antall', 'Beløp', 'Kategori', 'Varighet',
  'Kvittering totalt', 'Betaling', 'Kort (siste 4)', 'Tagger', 'Reklamasjon til', 'Garanti til', 'Bytterett til',
  'Notat', 'Kvittering-id', 'Bilde'];
const LIFESPAN = { forbruk: 'forbruksvare', vanlig: 'vanlig (2 år)', lang: 'lang levetid (5 år)' };

export function toCsv(list, links = {}) {
  const num = (n) => (n == null || n === '' ? '' : String(round2(+n)).replace('.', ','));
  const cell = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [CSV_HEADER];
  for (const r of list) {
    const claim = claimDeadline(r);
    const common = (name, qty, amount, cat, life) => [
      r.date || '', r.store || '', r.orgNr || '', name, qty ?? '', num(amount), categoryName(cat), LIFESPAN[life] || '',
      num(r.total), paymentName(r.payment), r.cardLast4 || '', (r.tags || []).join(', '),
      claim?.until || '', warrantyUntil(r) || '', returnUntil(r) || '', r.note || '', r.id,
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

// JSON med alle felt, frister regnet ut, og lenker til bildene.
export function toJson(list, links = {}) {
  return JSON.stringify({
    exported: new Date().toISOString(),
    note: 'Kvitteringer fra Hus-appen. Beløp i kroner inkl. mva. Varelinjer har kategori; «splitt» summerer per kategori.',
    categories: Object.fromEntries(RECEIPT_CATEGORIES.map((c) => [c.id, c.name])),
    receipts: list.map((r) => ({
      id: r.id, date: r.date, time: r.time, store: r.store, orgNr: r.orgNr, total: r.total, currency: r.currency || 'NOK', vat: r.vat,
      payment: r.payment, cardLast4: r.cardLast4, category: r.category, tags: r.tags || [], summary: r.summary, note: r.note,
      items: r.items || [], split: splitByCategory(r),
      claimUntil: claimDeadline(r)?.until || null, warrantyUntil: warrantyUntil(r), returnUntil: returnUntil(r),
      photos: (r.photos || []).map((p) => ({ path: p, url: links[p] || null })),
    })),
  }, null, 2);
}
