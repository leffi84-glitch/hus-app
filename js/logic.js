// Ren logikk uten DOM, slik at den kan testes.
import { CATEGORIES } from './data.js';

export const DAYS = [
  { id: 'man', name: 'Mandag' }, { id: 'tir', name: 'Tirsdag' }, { id: 'ons', name: 'Onsdag' },
  { id: 'tor', name: 'Torsdag' }, { id: 'fre', name: 'Fredag' }, { id: 'lor', name: 'Lørdag' },
  { id: 'son', name: 'Søndag' },
];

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
export function portionsFor(household, isChildHere) {
  return household.members
    .filter((m) => m.alwaysHome || (m.role === 'child' && isChildHere))
    .reduce((sum, m) => sum + (m.portion ?? 1), 0);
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
// Hver dag kan overstyre porsjoner (f.eks. gjester), ellers brukes ukens antall.
export function buildFromWeek(weekDoc, recipesById, defaultPortions) {
  const merged = new Map();
  for (const day of DAYS) {
    const slot = weekDoc?.days?.[day.id];
    if (!slot?.recipeId) continue;
    const r = recipesById[slot.recipeId];
    if (!r) continue;
    const portions = slot.portions ?? defaultPortions;
    const factor = portions / (r.servings || 4);
    for (const i of r.ingredients) {
      const key = `${i.name.trim().toLowerCase()}|${i.unit}`;
      const prev = merged.get(key);
      if (prev) {
        prev.amount += i.amount * factor;
        prev.recipes.add(r.name);
      } else {
        merged.set(key, { name: i.name, unit: i.unit, category: i.category || 'annet', amount: i.amount * factor, recipes: new Set([r.name]) });
      }
    }
  }
  return [...merged.values()].map((x) => ({ ...x, amount: roundNice(x.amount, x.unit), recipes: [...x.recipes] }));
}

export function sortByCategory(items) {
  return [...items].sort((a, b) =>
    (catIndex[a.category] ?? 99) - (catIndex[b.category] ?? 99) || a.name.localeCompare(b.name, 'nb'));
}

export function formatAmount(n) {
  if (n == null || n === '') return '';
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
}
