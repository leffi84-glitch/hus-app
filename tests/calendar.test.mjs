import { occurrences, eventsByDay, wasteText, monthGrid, canEdit, addDays } from '../js/calendar.js';
import { isoWeek } from '../js/logic.js';
const assert = (c, m) => { if (!c) { console.error('FEIL:', m); process.exitCode = 1; } else console.log('ok', m); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

assert(addDays('2026-12-31', 1) === '2027-01-01', 'addDays over nyttår');
assert(eq(occurrences({ date: '2026-12-20' }, '2026-12-14', '2026-12-20'), ['2026-12-20']), 'enkel avtale');
assert(eq(occurrences({ date: '2026-12-01', repeat: 'weekly' }, '2026-12-10', '2026-12-31'), ['2026-12-15', '2026-12-22', '2026-12-29']), 'hver uke');
assert(eq(occurrences({ date: '2026-12-01', repeat: 'biweekly' }, '2026-12-01', '2026-12-31'), ['2026-12-01', '2026-12-15', '2026-12-29']), 'annenhver uke');
assert(eq(occurrences({ date: '2026-12-01', repeat: 'weekly', repeatUntil: '2026-12-16' }, '2026-12-01', '2026-12-31'), ['2026-12-01', '2026-12-08', '2026-12-15']), 'til og med');
assert(eq(occurrences({ date: '2027-01-31', repeat: 'monthly' }, '2027-01-01', '2027-04-30'), ['2027-01-31', '2027-03-31']), 'månedlig hopper over korte måneder');
assert(eq(occurrences({ date: '2015-05-03', repeat: 'yearly' }, '2027-01-01', '2027-12-31'), ['2027-05-03']), 'bursdag hvert år');

const days = eventsByDay({
  own: [{ id: 'a', title: 'Tannlege', date: '2026-12-15', time: '14:00', responsible: 'voksen2' }],
  google: [
    { id: 'g1', title: 'Juleferie', start: '2026-12-21', end: '2026-12-24', allDay: true },
    { id: 'g2', title: 'Middag', start: new Date(2026, 11, 15, 18, 0).toISOString(), end: new Date(2026, 11, 15, 20, 0).toISOString(), allDay: false },
  ],
  him: [{ date: '2026-12-15', types: ['matavfall', 'restavfall'] }],
}, '2026-12-14', '2026-12-31');
assert(eq(days['2026-12-15'].map((i) => i.kind), ['him', 'own', 'google']), 'sortering: tømming, så etter klokkeslett');
assert(days['2026-12-15'][2].time === '18:00' && days['2026-12-15'][2].endTime === '20:00', 'Google-tid i lokal tid');
assert(days['2026-12-21'] && days['2026-12-23'] && !days['2026-12-24'], 'heldag over flere dager, slutt eksklusiv');
assert(wasteText(['matavfall', 'restavfall', 'papir']) === 'mat, rest og papir', 'tømmetekst');

const g = monthGrid(2026, 11, isoWeek);
assert(g[0].week === 49 && g[0].days[0] === null && g[0].days[1] === '2026-12-01', 'desember 2026 starter tirsdag i uke 49');
assert(g.at(-1).days[3] === '2026-12-31' && g.at(-1).week === 53, 'siste uke er uke 53');

const child = { userId: 'leah', role: 'child' }, adult = { userId: 'x', role: 'adult' };
assert(canEdit({ createdBy: 'leah' }, child) && !canEdit({ createdBy: 'mor' }, child), 'barnet endrer bare egne');
assert(canEdit({ createdBy: 'leah' }, adult) && canEdit({}, null), 'voksne og lokal modus kan alt');
