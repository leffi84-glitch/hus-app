import { claimDeadline, warrantyUntil, returnUntil, addMonths, filterReceipts, receiptYears, applyReading, splitByCategory, toCsv, toJson, mainCategory } from '../js/receipts.js';
const assert = (c, m) => { if (!c) { console.error('FEIL:', m); process.exitCode = 1; } else console.log('ok', m); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

assert(addMonths('2024-02-29', 12) === '2025-02-28', 'skuddår: 29. februar + 1 år');
assert(addMonths('2026-12-20', 24) === '2028-12-20', '2 år');

const mat = { date: '2026-12-20', items: [{ name: 'Melk', amount: 25, category: 'dagligvarer', lifespan: 'forbruk' }] };
assert(claimDeadline(mat) === null, 'mat gir ingen reklamasjonsfrist');
const tv = { date: '2026-12-20', items: [{ name: 'TV', amount: 9990, category: 'elektronikk', lifespan: 'lang' }, { name: 'Kabel', amount: 199, category: 'elektronikk', lifespan: 'vanlig' }] };
assert(eq(claimDeadline(tv), { until: '2031-12-20', years: 5 }), 'TV gir 5 år');
assert(claimDeadline({ ...tv, date: null }) === null, 'uten dato ingen frist');
assert(warrantyUntil({ date: '2026-01-31', warrantyMonths: 1 }) === '2026-02-28', 'garanti 1 mnd');
assert(returnUntil({ date: '2026-12-20', returnDays: 30 }) === '2027-01-19', 'bytterett 30 dager');

const obs = {
  id: 'a', date: '2026-11-02', store: 'Obs Bygg', total: 520, category: 'bolig', tags: ['hytta'],
  items: [{ name: 'Skrutrekker', amount: 399, category: 'bolig', lifespan: 'lang' }, { name: 'Brus', amount: 30, category: 'dagligvarer', lifespan: 'forbruk' },
    { name: 'Rabatt', amount: -9, category: 'bolig', lifespan: 'forbruk' }, { name: 'Pose', amount: 2, category: 'husholdning', lifespan: 'forbruk' }],
};
assert(eq(splitByCategory(obs), { bolig: 488, dagligvarer: 30, husholdning: 2 }), 'splitt per kategori, differanse på hovedkategori');
assert(mainCategory(obs.items) === 'bolig', 'hovedkategori etter beløp');

const list = [obs, { id: 'b', date: '2025-05-01', store: 'Rema 1000', total: 312.5, category: 'dagligvarer', items: [{ name: 'Kaffe', amount: 312.5, category: 'dagligvarer' }] }, { id: 'c', date: null, store: '', status: 'feil' }];
assert(eq(filterReceipts(list, { q: 'skrutrekker' }).map((r) => r.id), ['a']), 'søk i varelinjer');
assert(eq(filterReceipts(list, { q: 'hytta obs' }).map((r) => r.id), ['a']), 'søk i tagger, alle ord');
assert(eq(filterReceipts(list, { category: 'dagligvarer' }).map((r) => r.id), ['a', 'b']), 'kategori treffer også varelinjer');
assert(eq(filterReceipts(list, { year: '2025' }).map((r) => r.id), ['b']), 'år');
assert(filterReceipts(list)[0].id === 'c', 'uten dato øverst (nylig, ikke lest)');
assert(eq(receiptYears(list), ['2026', '2025']), 'år i lista');

const read = applyReading({ id: 'x', photos: ['p'], tags: ['Jul'], note: 'til Stina' }, {
  store: 'Elkjøp', date: '2026-12-01', total: 100, paymentMethod: 'kort', cardLast4: '1234',
  items: [{ name: 'Mus', quantity: 1, amount: 100, category: 'elektronikk', lifespan: 'vanlig' }], category: 'elektronikk', tags: ['jul', 'gave'], summary: 'Mus',
  warrantyMonths: null, returnDays: 30,
});
assert(read.status === 'lest' && read.note === 'til Stina' && eq(read.tags, ['jul', 'gave']), 'lesing beholder notat og slår sammen tagger');
assert(read.items[0].qty === 1 && read.photos[0] === 'p', 'varelinjer og bilder');

const csv = toCsv([obs], { [`p1`]: 'https://x' });
const lines = csv.trim().split('\r\n');
assert(csv.startsWith('\ufeffDato;Butikk'), 'CSV med BOM og semikolon');
assert(lines.length === 1 + 4 + 1, 'én rad per vare + differanse');
assert(lines[1].includes(';399;') && lines[1].includes('Bolig, verktøy og hage') && lines[1].includes('2031-11-02'), 'CSV-rad med beløp, kategori og frist');
assert(lines.at(-1).includes('Differanse') && lines.at(-1).includes(';98;'), 'differanse 520 - 422 = 98');
assert(toCsv([{ id: 'q', store: 'A;B "C"', total: 1.5 }]).includes('"A;B ""C"""'), 'CSV-escaping');
const j = JSON.parse(toJson([{ ...obs, photos: ['p1'] }], { p1: 'https://x' }));
assert(j.receipts[0].photos[0].file === 'https://x' && j.receipts[0].claimUntil === '2031-11-02', 'JSON med lenke og frist');

import { photoFileName, makeZip } from '../js/receipts.js';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
assert(photoFileName({ id: 'baab77c2-0dc2', date: '2026-12-19', store: 'Obs Bygg Sandnes', photos: ['a'] }, 0) === 'bilder/2026-12-19_obs-bygg-sandnes_baab77c2.jpg', 'filnavn');
assert(photoFileName({ id: 'x', store: 'Bøker & Blå', photos: ['a', 'b'] }, 1) === 'bilder/udatert_boker-bla_x-del2.jpg', 'filnavn uten dato, æøå, flere deler');
const zip = makeZip([{ name: 'kvitteringer.csv', data: new TextEncoder().encode('a;b\r\n') }, { name: 'bilder/ø.jpg', data: new Uint8Array([1, 2, 3, 255]) }]);
const zp = '/tmp/husapp-test.zip';
writeFileSync(zp, zip);
let ok = false;
try { ok = execFileSync('python3', ['-I', '-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip() is None and z.namelist()==["kvitteringer.csv","bilder/ø.jpg"] and z.read("bilder/ø.jpg")==bytes([1,2,3,255]))', zp]).toString().trim() === 'True'; } catch {}
assert(ok, 'ZIP kan åpnes, riktige navn og innhold (CRC ok)');
const ml = [{ id: 'n', date: '2026-11-30' }, { id: 'd', date: '2026-12-01' }, { id: 'o', date: '2025-12-24' }];
assert(eq(filterReceipts(ml, { year: '2026', month: '12' }).map((r) => r.id), ['d']), 'måned innenfor år');
assert(eq(filterReceipts(ml, { month: '12' }).map((r) => r.id), ['d', 'n', 'o']), 'måned uten år filtrerer ikke');

// ---------- gjelder, jobb, lagret av ----------
{
  const { forWhomName, searchText, CSV_HEADER } = await import('../js/receipts.js');
  const people = { voksen1: 'Leif André', barn: 'Leah' };
  const r = { id: 'w1', store: 'Rema', date: '2026-12-01', total: 100, forWhom: 'barn', work: true, createdByName: 'stina', items: [] };
  assert(forWhomName(r, people) === 'Leah', 'gjelder-navn fra husstanden');
  assert(forWhomName({ forWhom: 'felles' }, people) === 'Felles', 'felles');
  assert(forWhomName({}, people) === '', 'ikke valgt');
  const rows = toCsv([r], {}, people).replace('\ufeff', '').trim().split('\r\n').map((l) => l.split(';'));
  const col = (n) => rows[1][CSV_HEADER.indexOf(n)];
  assert(rows[0].length === CSV_HEADER.length && rows[1].length === CSV_HEADER.length, 'like mange kolonner');
  assert(col('Gjelder') === 'Leah' && col('Jobb/refunderes') === 'ja' && col('Lagret av') === 'stina', 'nye CSV-kolonner');
  assert(toCsv([{ ...r, work: false }], {}, people).includes(';nei;'), 'jobb nei');
  const jj = JSON.parse(toJson([r], {}, people)).receipts[0];
  assert(jj.forWhom === 'Leah' && jj.work === true && jj.savedBy === 'stina', 'nye JSON-felt');
  assert(searchText(r, people).includes('leah') && searchText(r, people).includes('jobb'), 'søk på gjelder og jobb');
  console.log('ok gjelder/jobb/lagret av');
}
