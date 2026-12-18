// Leser en eksportert «Kostholdsplan.html» og gjør den om til oppskrifter og
// ukemaler for appen. Selve fila legges aldri i repoet: den lastes opp i appen,
// og innholdet lagres bare i husstandens egen database.

export const KP_PREFIX = 'kp-';

// Matvaregruppe (Matvaretabellen-kode) -> avdeling i butikken
const GROUP_TO_CAT = [
  [/^1(\.|$)/, 'meieri'], [/^2$/, 'meieri'], [/^3\.5/, 'palegg'], [/^3(\.|$)/, 'kjott'],
  [/^4\.4/, 'palegg'], [/^4(\.|$)/, 'kjott'], [/^5\.6|^5\.7/, 'brod'], [/^5(\.|$)/, 'torr'],
  [/^6\.6/, 'hermetikk'], [/^6(\.|$)/, 'frukt'], [/^7(\.|$)/, 'krydder'], [/^8\.1/, 'meieri'],
  [/^8(\.|$)/, 'hermetikk'], [/^9(\.|$)/, 'drikke'], [/^10\.6/, 'frys'], [/^10\.7/, 'krydder'],
  [/^10(\.|$)/, 'hermetikk'], [/^12(\.|$)/, 'hermetikk'], [/^13\.3/, 'palegg'], [/^13(\.|$)/, 'frukt'],
  [/^14(\.|$)/, 'torr'], [/^15(\.|$)/, 'frukt'], [/^16(\.|$)/, 'krydder'],
];
const catFor = (group) => (GROUP_TO_CAT.find(([re]) => re.test(String(group || ''))) || [, 'annet'])[1];

const UNIT = { gram: 'g', spiseskje: 'ss', teskje: 'ts', desiliter: 'dl', liter: 'l' };
const normUnit = (u) => UNIT[(u || '').trim().toLowerCase()] || (u || '').trim();

// Ting de fleste har i skapet, og som ikke skal på handlelista.
const PANTRY = /^(vann|salt|salt og pepper|pepper|valgfritt krydder)/i;

const VEG = { VEGAN: 'vegansk', VEGETARIAN: 'vegetar', PESCATARIAN: 'fisk', OMNIVOROUS: null };

export function extractData(htmlText) {
  const m = htmlText.match(/<script[^>]*id=["']data["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) throw new Error('Fant ikke oppskriftsdata i fila. Er det riktig Kostholdsplan.html?');
  const db = JSON.parse(m[1]);
  if (!db.dishes || !db.recipes || !db.weeks) throw new Error('Fila mangler oppskrifter eller ukeplaner.');
  return db;
}

export function convert(db) {
  const recipes = Object.entries(db.dishes).map(([key, d]) => {
    const variants = {};
    let base = null;
    for (const [level, rid] of Object.entries(d.v)) {
      const r = db.recipes[rid];
      if (!r) continue;
      if (!base || level === 'KCAL_2250') base = r;
      variants[level] = {
        ings: r.ings.map(([name, , amount, unit, g, fid, note]) => {
          const food = db.foods[fid];
          return {
            name, amount: amount ?? 0, unit: normUnit(unit), g: g ?? null, foodId: fid ?? null,
            foodName: food?.[0] ?? name, category: catFor(food?.[1]),
            note: note || null, pantry: PANTRY.test(name) || undefined,
          };
        }),
      };
    }
    return {
      id: KP_PREFIX + key, name: d.name, source: 'kostholdsplan',
      imageIndex: d.img ?? null, // bildet ligger i db.images; lastes opp separat ved import
      mealTypes: d.types, servings: 1, minutes: base?.time ?? null,
      tags: [...new Set([...(d.cats || []).map((c) => c.toLowerCase()), VEG[d.veg]].filter(Boolean))],
      intro: base?.intro || '', steps: (base?.steps || []).join('\n'), tips: base?.tips || [],
      variants,
    };
  });

  const templates = db.weeks.map((w) => {
    const plans = {};
    for (const [level, days] of Object.entries(w.plans)) {
      plans[level] = {};
      for (const [day, meals] of days) {
        plans[level][day] = Object.fromEntries(meals.map(([meal, dish]) => [meal, KP_PREFIX + dish]));
      }
    }
    return { id: `${KP_PREFIX}uke-${w.week}`, week: w.week, name: `Uke ${w.week}`, theme: w.theme || '', plans };
  });

  return { recipes, templates, levels: db.levels, images: db.images || {} };
}
