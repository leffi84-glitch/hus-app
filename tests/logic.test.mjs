import { isoWeek, childHere, portionsFor, buildFromWeek, shiftWeek, mondayOf } from '../js/logic.js';
import { DEFAULT_HOUSEHOLD, SEED_RECIPES } from '../js/data.js';
const assert = (c, m) => { if (!c) { console.error('FEIL:', m); process.exitCode = 1; } else console.log('ok', m); };
assert(isoWeek(new Date(2026,11,18)).week === 51, 'uke 51');
assert(isoWeek(new Date(2027,0,1)).week === 53, '1. jan 2027 = uke 53 2026');
assert(mondayOf({year:2026,week:51}).getDate() === 14, 'mandag uke 51 = 14.12');
assert(shiftWeek({year:2026,week:53},1).week === 1, 'uke 53 -> 1');
const hh = {...DEFAULT_HOUSEHOLD, childWeekParity:'odd'};
assert(childHere(null, hh, {week:51}) === true, 'oddetall');
assert(childHere({childHere:false}, hh, {week:51}) === false, 'overstyring');
assert(portionsFor(hh,true) === 3 && portionsFor(hh,false) === 2, 'porsjoner');
const byId = Object.fromEntries(SEED_RECIPES.map(r=>[r.id,r]));
const lines = buildFromWeek({days:{man:{recipeId:'r-taco'},tir:{recipeId:'r-pasta'}}}, byId, 2);
const kd = lines.find(l=>l.name==='Kjøttdeig');
assert(kd.amount === 400 && kd.recipes.length === 2, 'kjøttdeig slått sammen: '+kd.amount);

// --- forslag og 7-dagersvisning
import { suggest, dayRef, buildFromDays } from '../js/logic.js';
const R = [
  { id: 'a', name: 'A', mealTypes: ['DINNER'], rating: 'ofte' },
  { id: 'b', name: 'B', mealTypes: ['DINNER'], rating: 'sjelden' },
  { id: 'c', name: 'C', mealTypes: ['DINNER'], rating: 'aldri' },
  { id: 'd', name: 'D', mealTypes: ['LUNCH'] },
];
const s1 = suggest([null, 'b', null, null, null, null, null], R, 'DINNER');
assert(s1[1] === 'b' && s1.every(Boolean) && !s1.includes('c') && !s1.includes('d'), 'forslag fyller tomme, aldri/feil måltid utelatt');
let countA = 0; for (let i = 0; i < 2000; i++) if (suggest([null], R, 'DINNER')[0] === 'a') countA++;
assert(countA > 1450 && countA < 1750, 'ofte (4) vs sjelden (1) ≈ 80 %: ' + countA);
const s2 = suggest(['a', 'a', 'a'], R, 'DINNER');
assert(s2.every(Boolean) && new Set(s2.slice(0, 2)).size === 2, 'alle fylt -> nytt forslag uten gjentakelse først');
const ref = dayRef(new Date(2026, 11, 31));
assert(ref.key === '2026-U53' && ref.day.id === 'tor', '31.12.2026 = torsdag uke 53');
const L = buildFromDays([{ slots: { DINNER: { recipeId: 'r-taco' } }, people: [{}, {}] }, { slots: { DINNER: { recipeId: 'r-taco' } }, people: [{}, {}, {}, {}] }], byId);
assert(L.find((l) => l.name === 'Kjøttdeig').amount === 600, 'buildFromDays: 2+4 porsjoner taco = 600 g kjøttdeig');

// Kjøleskap: enkel navnematching mot handlelista
{
  const { fridgeMatch } = await import('../js/logic.js');
  const f = [{ name: 'lettmelk' }, { name: 'kokt skinke' }, { name: 'egg' }, { name: 'sukker' }];
  assert(fridgeMatch('Melk', f)?.name === 'lettmelk', 'kjøleskap: melk ~ lettmelk');
  assert(fridgeMatch('Skinke', f)?.name === 'kokt skinke', 'kjøleskap: skinke ~ kokt skinke');
  assert(!fridgeMatch('Sukkererter', f), 'kjøleskap: sukkererter passer ikke sukker');
}
