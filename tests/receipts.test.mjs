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
assert(j.receipts[0].photos[0].url === 'https://x' && j.receipts[0].claimUntil === '2031-11-02', 'JSON med lenke og frist');
