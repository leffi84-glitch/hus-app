// Ren logikk uten DOM, slik at den kan testes.
import { CATEGORIES } from './data.js';

export const DAYS = [
  { id: 'man', name: 'Mandag', en: 'MONDAY' }, { id: 'tir', name: 'Tirsdag', en: 'TUESDAY' },
  { id: 'ons', name: 'Onsdag', en: 'WEDNESDAY' }, { id: 'tor', name: 'Torsdag', en: 'THURSDAY' },
  { id: 'fre', name: 'Fredag', en: 'FRIDAY' }, { id: 'lor', name: 'Lørdag', en: 'SATURDAY' },
  { id: 'son', name: 'Søndag', en: 'SUNDAY' },
];

export const MEALS = [
  { id: 'BREAKFAST', name: 'Frokost' }, { id: 'LUNCH', name: 'Lunsj' },
  { id: 'DINNER', name: 'Middag' }, { id: 'SNACK', name: 'Mellommåltid' },
];
export const LEVELS = ['KCAL_1750', 'KCAL_2250', 'KCAL_2750'];
export const levelLabel = (l) => (l ? l.replace('KCAL_', '') + ' kcal' : 'Vanlig porsjon');

// Måltidene for én dag. Eldre data hadde bare middag rett på dagen ({ recipeId }).
export function daySlots(dayDoc) {
  if (!dayDoc) return {};
  if (dayDoc.recipeId) return { DINNER: { recipeId: dayDoc.recipeId, portions: dayDoc.portions } };
  return dayDoc;
}

// Ingredienser for ÉN person. Oppskrifter fra kostholdsplanen har én variant per
// kalorinivå; mangler nivået, skaleres nærmeste variant (samme regel som i planen).
export function ingredientsFor(recipe, level) {
  if (recipe.variants) {
    const avail = Object.keys(recipe.variants);
    if (!avail.length) return [];
    const target = +(level || 'KCAL_2250').replace('KCAL_', '');
    const src = recipe.variants[level] ? level
      : avail.sort((a, b) => Math.abs(+a.slice(5) - target) - Math.abs(+b.slice(5) - target))[0];
    const scale = target / +src.slice(5);
    return recipe.variants[src].ings.map((i) => ({ ...i, amount: (i.amount || 0) * scale }));
  }
  const per = 1 / (recipe.servings || 4);
  return (recipe.ingredients || []).map((i) => ({ ...i, amount: (i.amount || 0) * per }));
}

// ISO-ukenummer (norsk standard, uka starter mandag).
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return { year: d.getUTCFullYear(), week };
}

export const weekKey = ({ year, week }) => `${year}-U${String(week).padStart(2, '0')}`;

export function parseWeekKey(key) {
  const [y, w] = key.split('-U');
  return { year: +y, week: +w };
}

// Mandag i en gitt ISO-uke.
export function mondayOf({ year, week }) {
  const jan4 = new Date(year, 0, 4);
  const day = jan4.getDay() || 7;
  const monday = new Date(jan4);
  monday.setDate(jan4.getDate() - day + 1 + (week - 1) * 7);
  return monday;
}

export function shiftWeek(wk, delta) {
  const m = mondayOf(wk);
  m.setDate(m.getDate() + delta * 7);
  return isoWeek(m);
}

// Er barnet her denne uka? Ukens eget valg vinner over standardrytmen.
export function childHere(weekDoc, household, wk) {
  if (weekDoc && typeof weekDoc.childHere === 'boolean') return weekDoc.childHere;
  if (!household.childWeekParity) return false;
  const even = wk.week % 2 === 0;
  return household.childWeekParity === 'even' ? even : !even;
}

// Antall porsjoner for en uke, basert på hvem som er hjemme.
export function presentMembers(household, isChildHere) {
  return household.members.filter((m) => m.alwaysHome || (m.role === 'child' && isChildHere));
}
export function portionsFor(household, isChildHere) {
  return presentMembers(household, isChildHere).reduce((sum, m) => sum + (m.portion ?? 1), 0);
}

const catIndex = Object.fromEntries(CATEGORIES.map((c, i) => [c.id, i]));

// Enheter man kjøper hele av (stk, pose, boks …) rundes alltid opp.
// Vekt og volum rundes til pene tall.
const MEASURED = new Set(['g', 'kg', 'dl', 'l', 'ml', 'ss', 'ts', 'krm']);
function roundNice(n, unit) {
  if (!MEASURED.has((unit || '').toLowerCase())) return Math.max(1, Math.ceil(n - 0.05));
  if (n >= 100) return Math.round(n / 10) * 10;
  if (n >= 10) return Math.round(n / 5) * 5 || 10;
  return Math.round(n * 4) / 4 || 0.25; // kvarte enheter, aldri 0
}

// Lag handlelistelinjer fra en ukesmeny.
// people: hvem som spiser, som liste [{ level, portion }] (eller bare et antall).
// Et måltid kan overstyre antall porsjoner (f.eks. gjester).
export function buildFromWeek(weekDoc, recipesById, people) {
  if (typeof people === 'number') people = Array.from({ length: people }, () => ({ level: null, portion: 1 }));
  return buildFromDays(DAYS.map((d) => ({ slots: daySlots(weekDoc?.days?.[d.id]), people })), recipesById);
}

// Samme, men for en vilkårlig rekke dager (f.eks. de neste 7 dagene), der hver dag
// har sine egne måltider og sine egne spisende (barnet kan være her bare noen av dagene).
export function buildFromDays(days, recipesById) {
  const merged = new Map();
  const add = (i, factor, recipeName) => {
    if (i.pantry) return;
    const key = i.foodId ? `f${i.foodId}` : `${i.name.trim().toLowerCase()}|${i.unit}`;
    let e = merged.get(key);
    if (!e) {
      const name = i.foodName || i.name;
      e = { name: name[0].toUpperCase() + name.slice(1), category: i.category || 'annet', units: new Map(), gPer: new Map(), grams: 0, gramsKnown: true, recipes: new Set() };
      merged.set(key, e);
    }
    const amt = i.amount * factor;
    e.units.set(i.unit, (e.units.get(i.unit) || 0) + amt);
    if (i.g) { e.grams += amt * i.g; e.gPer.set(i.unit, i.g); } else e.gramsKnown = false;
    e.recipes.add(recipeName);
  };
  for (const { slots, people } of days) {
    for (const slot of Object.values(slots || {})) {
      const r = slot?.recipeId && recipesById[slot.recipeId];
      if (!r) continue;
      const eaters = slot.portions
        ? Array.from({ length: slot.portions }, (_, k) => people[k] || people[0] || { level: null, portion: 1 })
        : people;
      for (const p of eaters) for (const i of ingredientsFor(r, p.level)) add(i, slot.portions ? 1 : (p.portion ?? 1), r.name);
    }
  }
  return [...merged.values()].map((e) => {
    let unit, amount;
    if (e.units.size === 1) [[unit, amount]] = [...e.units];
    else if (e.gramsKnown) {
      // Ulike enheter for samme vare: regn om til den enheten som utgjør mest.
      unit = [...e.units].sort((a, b) => b[1] * e.gPer.get(b[0]) - a[1] * e.gPer.get(a[0]))[0][0];
      amount = e.grams / e.gPer.get(unit);
    } else [[unit, amount]] = [...e.units].sort((a, b) => b[1] - a[1]);
    if (unit === 'g' && amount >= 1000) { unit = 'kg'; amount /= 1000; }
    if (unit === 'dl' && amount >= 10) { unit = 'l'; amount /= 10; }
    return { name: e.name, category: e.category, unit, amount: roundNice(amount, unit), recipes: [...e.recipes] };
  });
}

export function sortByCategory(items) {
  return [...items].sort((a, b) =>
    (catIndex[a.category] ?? 99) - (catIndex[b.category] ?? 99) || a.name.localeCompare(b.name, 'nb'));
}

export function formatAmount(n) {
  if (n == null || n === '') return '';
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
}

// Mengde i oppskrifter: brøker for små tall (1/4, 1/2 …), ellers pene tall.
export function formatQty(x, unit) {
  if (x == null) return '';
  if (['g', 'ml'].includes(unit)) return String(Math.round(x / 5) * 5 || Math.round(x));
  const whole = Math.floor(x + 1e-9), frac = x - whole;
  const fr = [[0, ''], [0.25, '1/4'], [1 / 3, '1/3'], [0.5, '1/2'], [2 / 3, '2/3'], [0.75, '3/4'], [1, '']];
  const [v, s] = fr.reduce((best, f) => (Math.abs(frac - f[0]) < Math.abs(frac - best[0]) ? f : best));
  const w = v === 1 ? whole + 1 : whole;
  return w ? `${w}${s ? ' ' + s : ''}` : (s || '1/4');
}

// Datoen som (ISO-uke, ukedag), slik ukesplanene er lagret.
export function dayRef(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const wk = isoWeek(d);
  return { date: d, wk, key: weekKey(wk), day: DAYS[(d.getDay() + 6) % 7] };
}

// Hvor ofte en rett skal foreslås.
export const RATINGS = [
  { id: 'ofte', name: 'Ofte', weight: 4 },
  { id: 'innimellom', name: 'Innimellom', weight: 2 },
  { id: 'sjelden', name: 'Sjelden', weight: 1 },
  { id: 'aldri', name: 'Aldri', weight: 0 },
];
export const ratingWeight = (r) => (RATINGS.find((x) => x.id === r.rating) || RATINGS[1]).weight;
export const fitsMeal = (r, meal) => (r.mealTypes ? r.mealTypes.includes(meal) : meal === 'DINNER');

// Foreslå retter til tomme plasser. current: liste med recipeId eller null per dag.
// Fylles bare de tomme; er alle fylt fra før, lages et helt nytt forslag.
// Trekker vektet etter rangering og unngår gjentakelser så langt det går.
export function suggest(current, recipes, meal, rand = Math.random) {
  const pool0 = recipes.filter((r) => fitsMeal(r, meal) && ratingWeight(r) > 0);
  if (!pool0.length) return current.slice();
  const fillAll = current.every(Boolean);
  const out = fillAll ? current.map(() => null) : current.slice();
  const used = new Set(out.filter(Boolean));
  let pool = pool0.filter((r) => !used.has(r.id));
  for (let i = 0; i < out.length; i++) {
    if (out[i]) continue;
    if (!pool.length) pool = pool0.slice();
    const total = pool.reduce((s, r) => s + ratingWeight(r), 0);
    let x = rand() * total, k = 0;
    while (k < pool.length - 1 && (x -= ratingWeight(pool[k])) >= 0) k++;
    out[i] = pool[k].id;
    pool.splice(k, 1);
  }
  return out;
}

// ---------- kjøleskap ----------
// Normaliser et varenavn for enkel sammenligning: små bokstaver, uten tall/tegn og vanlige ord.
const STOP = new Set(['ca', 'stk', 'pk', 'pakke', 'g', 'kg', 'l', 'dl', 'ml', 'fersk', 'ferske', 'frisk', 'og', 'med', 'i', 'av']);
export function normName(s) {
  return String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-zæøå ]+/g, ' ')
    .split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).join(' ');
}
// Finn en vare fra kjøleskapet som ser ut til å passe en vare i handlelista.
// «lettmelk» passer «melk», «kokt skinke» passer «skinke», men «sukker» passer ikke «sukkererter».
export function fridgeMatch(name, fridgeItems) {
  const n = normName(name);
  if (!n) return null;
  const words = n.split(' ');
  let best = null;
  for (const it of fridgeItems || []) {
    const f = normName(it.name);
    if (!f) continue;
    const fw = f.split(' ');
    let score = 0;
    if (f === n) score = 3;
    else if (words.some((w) => w.length >= 3 && fw.some((x) => x === w || (x.endsWith(w) && w.length >= 4) || (w.endsWith(x) && x.length >= 4)))) score = 2;
    if (score && (!best || score > best.score)) best = { score, item: it };
  }
  return best?.item || null;
}
