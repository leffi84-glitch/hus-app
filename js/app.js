import { CATEGORIES, DEFAULT_HOUSEHOLD, SEED_RECIPES } from './data.js';
import { LocalAdapter, newId } from './store.js';
import { CloudApi, SyncAdapter } from './cloud.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import {
  DAYS, MEALS, LEVELS, levelLabel, isoWeek, weekKey, shiftWeek, mondayOf, childHere, presentMembers,
  daySlots, ingredientsFor, buildFromDays, sortByCategory, formatAmount, formatQty,
  dayRef, RATINGS, suggest, fitsMeal, fridgeMatch,
} from './logic.js';
import { extractData, convert } from './import-kostholdsplan.js';
import { setupCalendar } from './calendar-view.js';
import { setupHouse } from './house-view.js';
import { setupReceipts } from './receipts-view.js';

const COLS = ['recipes', 'weeks', 'shopping', 'settings', 'templates', 'fridge', 'calendar', 'receipts'];
const HH_KEY = 'husapp:_household';
let db = null;   // LocalAdapter eller SyncAdapter
let api = null;  // CloudApi når Supabase er satt opp
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const catName = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.name]));

// Lyst/mørkt tema. 'auto' følger telefonens innstilling (se også skriptet i index.html).
const THEME_KEY = 'husapp:_tema';
const theme = () => localStorage.getItem(THEME_KEY) || 'auto';
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = theme();
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && darkQuery.matches);
  $('meta[name=theme-color]').content = dark ? '#1f3a2b' : '#2f6f4f';
}
function setTheme(t) {
  if (t === 'auto') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t);
  applyTheme();
}
darkQuery.addEventListener('change', applyTheme);

const state = {
  tab: location.hash.slice(1) || 'hjem',
  wk: isoWeek(new Date()),
  editRecipeId: null,
  viewRecipeId: null,
  mealFilter: '',
  viewLevel: null,
  tplId: null,
  draft: null,
  viewPersons: null,
  fridgeSel: null, // valgte kjøleskapsbilder (sti -> true)
  fridgeBusy: '',
  planMode: 'dager', // 'dager' = løpende 7 dager, 'uke' = ukesplan
  editLevel: null,
  recipeFilter: '',
};

// Hvem er logget inn på denne telefonen? Rollen (voksen/barn) hentes fra databasen ved oppstart.
function me() {
  if (!api?.user) return null;
  const hh = cachedHousehold() || {};
  return { userId: api.user.id, role: hh.role || 'adult', name: (api.user.email || '').split('@')[0] };
}
const house = setupHouse({ me, esc, household, render: () => render() });
const calendar = setupCalendar({ db: () => db, api: () => api, me, household, getWeek, esc, render: () => render(), toast: (m) => toast(m) });
const receipts = setupReceipts({
  db: () => db, api: () => api, me, hhId: () => cachedHousehold()?.id, esc, render: () => render(), toast: (m) => toast(m),
  shrinkImage: (f, max) => shrinkImage(f, max), toBase64: (b) => toBase64(b), newId,
});

// ---------- oppstart ----------
async function init() {
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('submit', onSubmit);
  window.addEventListener('hashchange', () => {
    const tab = location.hash.slice(1) || 'hjem';
    if (tab !== state.tab) { state.editRecipeId = null; state.viewRecipeId = null; }
    state.tab = tab; render();
  });
  window.addEventListener('online', renderStatus);
  window.addEventListener('offline', renderStatus);
  if ('serviceWorker' in navigator) {
    // Når en ny versjon tar over, last siden på nytt én gang så alle filene er nye.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded && !document.activeElement?.matches('input,textarea')) { reloaded = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  }

  if (!SUPABASE_URL) { db = new LocalAdapter(); await seedIfEmpty(); return render(); }
  api = new CloudApi(SUPABASE_URL, SUPABASE_KEY);
  if (!api.user) return showAuth();
  const hh = cachedHousehold();
  if (!hh) return showHouseholdSetup();
  await startCloud(hh);
}

async function seedIfEmpty() {
  if (!(await db.get('settings', 'household'))) {
    await db.put('settings', { id: 'household', ...DEFAULT_HOUSEHOLD });
    await db.putMany('recipes', SEED_RECIPES);
  }
}

function cachedHousehold() { try { return JSON.parse(localStorage.getItem(HH_KEY)); } catch { return null; } }

// mode: 'create' = ny husstand (send det som ligger lokalt), 'join' = bli med (hent fra serveren)
async function startCloud(hh, mode) {
  localStorage.setItem(HH_KEY, JSON.stringify(hh));
  db = new SyncAdapter(api, hh.id);
  if (mode === 'join') { db.resetLocal(COLS); await db.sync(); }
  await seedIfEmpty();
  if (mode === 'create') db.enqueueAll(COLS);
  db.subscribe((col) => {
    if (col === '_remote' && !state.editRecipeId && !document.activeElement?.matches('input,textarea')) render();
    else if (col === '_remote' || col === '_status') renderStatus();
  });
  if (!startCloud.bound) {
    startCloud.bound = true;
    setInterval(() => document.visibilityState === 'visible' && db.sync(), 20000);
    window.addEventListener('online', () => db.sync());
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && db.sync());
  }
  document.body.classList.remove('auth');
  db.sync();
  loadRole(hh);
  render();
}

async function loadRole(hh) {
  try {
    const [m] = await api.rest(`members?select=role&household_id=eq.${hh.id}&user_id=eq.${api.user.id}`);
    const cur = cachedHousehold();
    if (m && cur?.id === hh.id && cur.role !== m.role) { localStorage.setItem(HH_KEY, JSON.stringify({ ...cur, role: m.role })); render(); }
  } catch {}
}

// ---------- innlogging ----------
function showAuth(msg = '') {
  document.body.classList.add('auth');
  $('#main').innerHTML = `
    <form id="login-form" class="card auth-card">
      <h2>Logg inn</h2>
      <p class="muted small">Begge voksne lager hver sin konto og blir med i samme husstand.</p>
      <label>E-post <input name="email" type="email" autocomplete="email" required></label>
      <label>Passord <input name="password" type="password" autocomplete="current-password" minlength="6" required></label>
      <p class="error" role="alert">${esc(msg)}</p>
      <button class="primary wide">Logg inn</button>
      <button type="button" class="wide" data-act="signup">Lag ny konto</button>
    </form>`;
}

async function showHouseholdSetup(msg = '') {
  document.body.classList.add('auth');
  $('#main').innerHTML = '<p class="hint">Henter husstand …</p>';
  try {
    const list = await api.myHouseholds();
    if (list?.length) return startCloud(list[0]);
  } catch (e) { msg = e.message; }
  $('#main').innerHTML = `
    <section class="card auth-card">
      <h2>Husstand</h2>
      <p class="muted small">Den første av dere oppretter husstanden. Den andre blir med ved å skrive inn koden som vises under Innstillinger.</p>
      <form id="join-form">
        <label>Har du fått en kode? <input name="code" maxlength="6" autocapitalize="characters" placeholder="F.eks. A1B2C3" required></label>
        <label class="radio"><input type="checkbox" name="child"> Jeg er barnet i husstanden (ser alt, men kan bare endre egne ting)</label>
        <button class="primary wide">Bli med</button>
      </form>
      <hr>
      <form id="create-form">
        <label>Eller opprett ny husstand <input name="name" value="Hjemme"></label>
        <button class="wide">Opprett husstand</button>
      </form>
      <p class="error" role="alert">${esc(msg)}</p>
      <button type="button" class="link" data-act="logout">Logg ut</button>
    </section>`;
}

// Husstanden, med standardverdier for felt som kom til i senere versjoner.
// ANTAGELSE: voksne 2250 kcal, barnet 1750 kcal, til brukeren sier noe annet.
async function household() {
  const hh = await db.get('settings', 'household');
  hh.meals ??= MEALS.map((m) => m.id);
  for (const m of hh.members) if (m.level === undefined) m.level = m.role === 'child' ? 'KCAL_1750' : 'KCAL_2250';
  return hh;
}
const mainLevel = (hh) => hh.members.find((m) => m.role === 'adult')?.level || 'KCAL_2250';
async function recipesById() { return Object.fromEntries((await db.list('recipes')).map((r) => [r.id, r])); }

// ---------- visning ----------
async function render() {
  if (!db) return;
  // Hovedmenyen nederst. Handleliste og oppskrifter hører til Matplan.
  const section = FOOD_TABS.some((t) => t.id === state.tab) ? 'meny' : state.tab;
  document.querySelectorAll('nav a, .gear').forEach((a) => a.classList.toggle('active', a.dataset.tab === section));
  // Kvitteringer er bare for voksne.
  document.querySelector('nav a[data-tab=kvitteringer]').hidden = me()?.role === 'child';
  const view = { hjem: viewHome, meny: viewMenu, liste: viewList, oppskrifter: viewRecipes, kjoleskap: viewFridge, kalender: calendar.view, kvitteringer: receipts.view, innstillinger: viewSettings }[state.tab] || viewHome;
  const html = await view();
  $('#main').innerHTML = (section === 'meny' ? subNav() : '') + html;
  renderStatus();
  fillPhotos();
  receipts.afterRender();
}

function renderStatus() {
  const pending = db?.pending || 0;
  let txt = '';
  if (!navigator.onLine) txt = 'Frakoblet – endringer lagres på telefonen' + (pending ? ` (${pending} venter)` : '');
  else if (db?.lastError) txt = 'Synk feilet: ' + db.lastError;
  $('#status').textContent = txt;
}

// ---------- forside ----------
// Forsiden er en liste med kort. Nye funksjoner (strøm, kalender …) legger til egne kort her.
async function viewHome() {
  const cards = await Promise.all([house.homeCard(), calendar.homeCard(), dinnerCard(0), dinnerCard(1), shoppingCard()]);
  return `<div class="home">${cards.join('')}</div>`;
}

async function dinnerCard(offset) {
  const d = new Date(); d.setDate(d.getDate() + offset);
  const ref = dayRef(d);
  const week = await getWeek(ref.key);
  const id = daySlots(week.days[ref.day.id]).DINNER?.recipeId;
  const r = id && await db.get('recipes', id);
  const label = offset === 0 ? 'Middag i dag' : `Middag i morgen, ${ref.day.name.toLowerCase()}`;
  if (!r) {
    return `<a class="card home-card empty" href="#meny"><span class="muted small">${label}</span>
      <b>Ingen middag valgt</b><span class="link small">Velg i matplanen ›</span></a>`;
  }
  return `<div class="card home-card dinner" data-act="open-recipe" data-id="${esc(r.id)}" data-go="oppskrifter">
      ${r.photo ? `<img data-photo="${esc(r.photo)}" alt="">` : ''}
      <div><span class="muted small">${label}</span><b>${esc(r.name)}</b>
      ${r.minutes ? `<span class="muted small">${r.minutes} min</span>` : ''}</div>
    </div>`;
}

async function shoppingCard() {
  const left = (await db.list('shopping')).filter((i) => !i.checked).length;
  return `<a class="card home-card" href="#liste"><span class="muted small">Handleliste</span>
    <b>${left ? `${left} ${left === 1 ? 'vare' : 'varer'} igjen` : 'Tom'}</b><span class="link small">Åpne ›</span></a>`;
}

// ---------- kjøleskap ----------
// Alt om kjøleskapet ligger i ett dokument: { photos: [{path, ts}], inventory, suggestions }.
const FRIDGE_MAX = 10;
async function fridgeState() { return (await db.get('fridge', 'state')) || { id: 'state', photos: [] }; }
const ago = (ts) => {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 60) return `${Math.max(1, min)} min siden`;
  if (min < 48 * 60) return `${Math.round(min / 60)} t siden`;
  return new Date(ts).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' });
};

async function viewFridge() {
  if (!api) return '<p class="hint">Kjøleskapet trenger innlogging (Supabase), fordi bildene tolkes på serveren.</p>';
  const fs = await fridgeState();
  const photos = fs.photos || [];
  const sel = state.fridgeSel || {};
  const nSel = photos.filter((p) => sel[p.path]).length;
  const inv = fs.inventory;
  const sug = fs.suggestions;
  const recipes = sug ? await recipesById() : {};
  const busy = state.fridgeBusy;
  const groups = {};
  for (const it of inv?.items || []) (groups[it.category] ||= []).push(it);

  return `
    <section class="card fridge">
      <h3>Bilder av kjøleskapet</h3>
      <p class="muted small">Ta ett eller flere bilder: hyller, dør og skuffer. Velg bildene som hører sammen, og trykk «Se hva vi har».</p>
      <label class="primary wide file-btn">📷 Ta bilder<input type="file" id="fridge-file" accept="image/*" capture="environment" multiple hidden></label>
      <label class="wide file-btn">Velg fra galleriet<input type="file" id="fridge-file2" accept="image/*" multiple hidden></label>
      ${photos.length ? `<ul class="fridge-photos">${photos.map((p) => `
        <li class="${sel[p.path] ? 'on' : ''}" data-act="fridge-pick" data-path="${esc(p.path)}">
          <img data-photo="${esc(p.path)}" alt=""><span class="small">${esc(ago(p.ts))}</span>
        </li>`).join('')}</ul>
        <p class="muted small">De siste ${FRIDGE_MAX} bildene lagres. Trykk på et bilde for å velge det bort eller ta det med.</p>
        <button class="primary wide" data-act="fridge-analyse" ${nSel && !busy ? '' : 'disabled'}>Se hva vi har (${nSel} ${nSel === 1 ? 'bilde' : 'bilder'})</button>` : ''}
      <p class="small" id="fridge-status">${esc(busy)}</p>
    </section>
    ${inv ? `<section class="card">
      <h3>I kjøleskapet <span class="muted small">${esc(ago(inv.ts))}</span></h3>
      ${inv.items.length ? Object.entries(groups).map(([cat, list]) => `
        <h4 class="cat">${esc(catName[cat] || 'Annet')}</h4>
        <ul class="fridge-items">${list.map((it) => `<li><span>${esc(it.name)}${it.sure ? '' : ' <span class="muted small">(usikker)</span>'}</span>
          <span class="muted">${esc(it.amount || '')}</span></li>`).join('')}</ul>`).join('') : '<p class="hint">Fant ingen varer.</p>'}
      ${inv.note ? `<p class="muted small">${esc(inv.note)}</p>` : ''}
      <p class="muted small">Varer i handlelista som ser ut til å være her, får en merknad 🧊.</p>
      <button class="wide" data-act="fridge-suggest" ${inv.items.length && !busy ? '' : 'disabled'}>Foreslå hva vi kan lage</button>
    </section>` : ''}
    ${sug ? `<section class="card">
      <h3>Forslag</h3>
      ${sug.fromRecipes.length ? `<ul class="fridge-sug">${sug.fromRecipes.map((x) => recipes[x.id] ? `
        <li data-act="open-recipe" data-id="${esc(x.id)}" data-go="oppskrifter"><b>${esc(recipes[x.id].name)}</b>
          <span class="small">${esc(x.reason)}</span>
          ${x.missing.length ? `<span class="muted small">Mangler: ${esc(x.missing.join(', '))}</span>` : ''}</li>` : '').join('')}</ul>` : ''}
      ${sug.ideas.length ? `<h4>Andre idéer</h4><ul class="fridge-sug">${sug.ideas.map((x) => `<li><b>${esc(x.name)}</b><span class="small">${esc(x.description)}</span></li>`).join('')}</ul>` : ''}
    </section>` : ''}`;
}

const toBase64 = (blob) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });

// Nye bilder: krympes (1568 px er det Claude uansett bruker), lastes opp, og de eldste over 10 slettes.
async function addFridgePhotos(files) {
  state.fridgeBusy = `Laster opp ${files.length} ${files.length === 1 ? 'bilde' : 'bilder'} …`; render();
  try {
    const hhId = cachedHousehold().id;
    const ts = Date.now();
    const added = await Promise.all(files.map(async (f, i) => {
      const blob = await shrinkImage(f, 1568);
      const path = await api.uploadImage(`${hhId}/kjoleskap/${ts}-${i}.jpg`, blob);
      // Legg bildet rett i cachen, så det vises uten å lastes ned igjen.
      try { (await caches.open('husapp-bilder')).put(new Request(`/_bilder/${path}`), new Response(blob, { headers: { 'Content-Type': 'image/jpeg' } })); } catch {}
      return { path, ts };
    }));
    const fs = await fridgeState();
    const all = [...added, ...(fs.photos || [])];
    const keep = all.slice(0, FRIDGE_MAX), drop = all.slice(FRIDGE_MAX);
    await db.put('fridge', { ...fs, photos: keep });
    // De nye bildene velges, de gamle velges bort.
    state.fridgeSel = Object.fromEntries(added.map((p) => [p.path, true]));
    api.deleteImages(drop.map((p) => p.path)).catch(() => {});
    state.fridgeBusy = '';
  } catch (e) {
    state.fridgeBusy = 'Klarte ikke å laste opp: ' + e.message;
  }
  render();
}

async function analyseFridge() {
  const fs = await fridgeState();
  const chosen = (fs.photos || []).filter((p) => state.fridgeSel?.[p.path]);
  if (!chosen.length) return;
  state.fridgeBusy = `Ser på ${chosen.length} ${chosen.length === 1 ? 'bilde' : 'bilder'} … (tar gjerne 20–60 sekunder)`; render();
  try {
    const images = await Promise.all(chosen.map(async (p) => {
      let blob = null;
      try { blob = await (await caches.open('husapp-bilder')).match(new Request(`/_bilder/${p.path}`)).then((r) => r?.blob()); } catch {}
      blob ||= await api.downloadImage(p.path);
      return { media_type: 'image/jpeg', data: await toBase64(blob) };
    }));
    const { inventory } = await api.fridge({ mode: 'analyser', images });
    await db.put('fridge', { ...(await fridgeState()), inventory: { ...inventory, ts: Date.now() }, suggestions: null });
    state.fridgeBusy = '';
  } catch (e) {
    state.fridgeBusy = 'Klarte ikke å tolke bildene: ' + e.message;
  }
  render();
}

async function suggestFromFridge() {
  const fs = await fridgeState();
  if (!fs.inventory?.items?.length) return;
  state.fridgeBusy = 'Finner forslag …'; render();
  try {
    const hh = await household();
    const recipes = (await db.list('recipes')).filter((r) => r.rating !== 'aldri').map((r) => ({
      id: r.id, name: r.name, meal: (r.mealTypes || ['DINNER']).join('/'),
      ings: ingredientsFor(r, mainLevel(hh)).map((i) => i.foodName || i.name),
    }));
    const { suggestions } = await api.fridge({ mode: 'forslag', items: fs.inventory.items.map((i) => i.name), recipes });
    await db.put('fridge', { ...(await fridgeState()), suggestions });
    state.fridgeBusy = '';
  } catch (e) {
    state.fridgeBusy = 'Klarte ikke å lage forslag: ' + e.message;
  }
  render();
}

// ---------- matplan ----------
const FOOD_TABS = [
  { id: 'meny', name: 'Plan' }, { id: 'liste', name: 'Handleliste' }, { id: 'oppskrifter', name: 'Oppskrifter' },
  { id: 'kjoleskap', name: 'Kjøleskap' },
];
const subNav = () => `<nav class="subnav">${FOOD_TABS.map((t) =>
  `<a href="#${t.id}" class="${state.tab === t.id ? 'on' : ''}">${t.name}</a>`).join('')}</nav>`;

// De 7 dagene som vises: fra i dag (løpende) eller mandag–søndag i valgt uke.
function planRefs() {
  const start = state.planMode === 'uke' ? mondayOf(state.wk) : new Date();
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return dayRef(d); });
}
async function loadWeeks(refs) {
  const weeks = {};
  for (const r of refs) weeks[r.key] ||= (await db.get('weeks', r.key)) || { id: r.key, days: {} };
  return weeks;
}
async function getWeek(key) { return (await db.get('weeks', key)) || { id: key, days: {} }; }

async function viewMenu() {
  const hh = await household();
  const refs = planRefs();
  const weeks = await loadWeeks(refs);
  const recipes = await recipesById();
  const all = Object.values(recipes).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  const meals = MEALS.filter((m) => hh.meals.includes(m.id));
  const todayKey = dayRef(new Date()).date.getTime();
  const isWeek = state.planMode === 'uke';
  const wkDoc = weeks[weekKey(state.wk)];
  const kid = isWeek ? childHere(wkDoc, hh, state.wk) : null;
  const templates = isWeek ? (await db.list('templates')).sort((a, b) => a.week - b.week) : [];

  const days = refs.map((ref) => {
    const week = weeks[ref.key];
    const slots = daySlots(week.days[ref.day.id]);
    const people = presentMembers(hh, childHere(week, hh, ref.wk));
    const today = ref.date.getTime() === todayKey;
    return `<li class="day ${today ? 'today' : ''}">
      <div class="day-head"><b>${today ? 'I dag' : ref.day.name}</b> <span class="muted">${ref.date.getDate()}.${ref.date.getMonth() + 1}.</span>
        <span class="muted small right">${people.length} pers.</span></div>
      ${meals.map((m) => {
        const slot = slots[m.id] || {};
        const opts = all.filter((r) => r.id === slot.recipeId || fitsMeal(r, m.id));
        return `<div class="meal">
          <span class="meal-name">${m.name}</span>
          <select data-week="${ref.key}" data-day="${ref.day.id}" data-meal="${m.id}" aria-label="${m.name} ${ref.day.name}">
            <option value="">–</option>
            ${opts.map((r) => `<option value="${esc(r.id)}" ${slot.recipeId === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
          </select>
          ${slot.recipeId && m.id === 'DINNER' ? `<label class="small portions">Porsjoner <input type="number" min="1" max="20" inputmode="numeric" data-week="${ref.key}" data-portions="${ref.day.id}" value="${slot.portions ?? ''}" placeholder="${people.length}"></label>` : ''}
        </div>`;
      }).join('')}
    </li>`;
  }).join('');

  const first = refs[0].date, last = refs[6].date;
  return `
    <div class="seg" role="tablist">
      <button class="${isWeek ? '' : 'on'}" data-act="plan-mode" data-mode="dager">Neste 7 dager</button>
      <button class="${isWeek ? 'on' : ''}" data-act="plan-mode" data-mode="uke">Ukesplan</button>
    </div>
    ${isWeek ? `
      <div class="weeknav">
        <button data-act="week" data-delta="-1" aria-label="Forrige uke">‹</button>
        <h2>Uke ${state.wk.week}</h2>
        <button data-act="week" data-delta="1" aria-label="Neste uke">›</button>
      </div>
      <label class="toggle card">
        <input type="checkbox" data-act="child" ${kid ? 'checked' : ''}>
        <span>Barnet er her denne uka <span class="muted">(${presentMembers(hh, kid).length} personer)</span></span>
      </label>
      ${hh.childWeekParity ? '' : '<p class="hint">Tips: sett hvilke uker barnet er her under Innstillinger, så fylles dette ut automatisk.</p>'}`
    : `<h2 class="period">${first.getDate()}.${first.getMonth() + 1}. – ${last.getDate()}.${last.getMonth() + 1}.</h2>`}
    <div class="chips suggest">
      ${meals.map((m) => `<button class="chip" data-act="suggest" data-meal="${m.id}">Foreslå ${m.name.toLowerCase()}</button>`).join('')}
    </div>
    <ul class="days">${days}</ul>
    <button class="primary wide" data-act="to-list">Legg ${isWeek ? 'ukas' : 'de 7 dagenes'} ingredienser i handlelista</button>
    <button class="wide danger-soft" data-act="clear-plan">Tøm ${isWeek ? 'uka' : 'de 7 dagene'}</button>
    ${templates.length ? `<details class="tpl"><summary>Fyll uka fra en ferdig uke</summary>
      <div class="add-row fill">
        <select id="tpl" aria-label="Ferdig uke">
          ${templates.map((t) => `<option value="${esc(t.id)}" ${state.tplId === t.id ? 'selected' : ''}>Ferdig uke ${t.week}</option>`).join('')}
        </select>
        <button data-act="fill-template">Fyll uka</button>
      </div></details>` : ''}`;
}

async function viewList() {
  const items = sortByCategory(await db.list('shopping'));
  const inv = (await fridgeState()).inventory;
  const fridgeNote = (i) => {
    const hit = !i.checked && inv?.items?.length && fridgeMatch(i.name, inv.items);
    return hit ? `<div class="fridge-note">🧊 Kanskje i kjøleskapet: ${esc(hit.name)}${hit.amount ? ` (${esc(hit.amount)})` : ''}</div>` : '';
  };
  const open = items.filter((i) => !i.checked);
  const done = items.filter((i) => i.checked);
  const groups = {};
  for (const i of open) (groups[i.category] ||= []).push(i);
  const row = (i) => `<li class="item ${i.checked ? 'checked' : ''}">
      <label><input type="checkbox" data-check="${i.id}" ${i.checked ? 'checked' : ''}>
      <span class="name">${esc(i.name)}</span>
      <span class="amt">${esc(formatAmount(i.amount))} ${esc(i.unit || '')}</span></label>
      ${i.recipes?.length ? `<div class="from muted">${esc(i.recipes.join(', '))}</div>` : ''}
      ${fridgeNote(i)}
    </li>`;

  return `
    <form id="add-item" class="add-row">
      <input name="name" placeholder="Legg til vare …" autocomplete="off" required>
      <button class="primary">+</button>
    </form>
    ${open.length === 0 ? '<p class="hint">Lista er tom. Legg til varer over, eller fra matplanen.</p>' : ''}
    ${Object.entries(groups).map(([cat, list]) => `
      <h3 class="cat">${esc(catName[cat] || 'Annet')}</h3><ul class="items">${list.map(row).join('')}</ul>`).join('')}
    ${done.length ? `<details class="done"><summary>I handlekurven (${done.length})</summary>
      <ul class="items">${done.map(row).join('')}</ul>
      <button class="wide" data-act="clear-checked">Fjern varene i handlekurven</button></details>` : ''}`;
}

async function viewRecipes() {
  if (state.editRecipeId) return viewRecipeEdit();
  if (state.viewRecipeId) return viewRecipe();
  const f = state.recipeFilter.toLowerCase();
  const mf = state.mealFilter;
  const list = (await db.list('recipes'))
    .filter((r) => !f || r.name.toLowerCase().includes(f) || (r.tags || []).some((t) => t.includes(f)))
    .filter((r) => !mf || (r.mealTypes ? r.mealTypes.includes(mf) : mf === 'DINNER'))
    .sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  const mealNames = Object.fromEntries(MEALS.map((m) => [m.id, m.name]));
  return `
    <div class="add-row">
      <input type="search" data-act="filter" placeholder="Søk i oppskrifter" value="${esc(state.recipeFilter)}">
      <button class="primary" data-act="new-recipe">Ny</button>
    </div>
    <div class="chips">
      ${[{ id: '', name: 'Alle' }, ...MEALS].map((m) => `<button class="chip ${mf === m.id ? 'on' : ''}" data-act="meal-filter" data-meal="${m.id}">${m.name}</button>`).join('')}
    </div>
    <ul class="recipes">${list.map((r) => `
      <li class="card recipe ${r.photo ? 'has-photo' : ''}" data-act="open-recipe" data-id="${esc(r.id)}">
        ${r.photo ? `<img class="thumb" data-photo="${esc(r.photo)}" alt="" loading="lazy">` : ''}
        <b>${esc(r.name)}</b>
        <div class="muted small">${r.rating && r.rating !== 'innimellom' ? `<span class="rate-${r.rating}">${RATINGS.find((x) => x.id === r.rating).name}</span> · ` : ''}${r.minutes ? r.minutes + ' min · ' : ''}${r.mealTypes ? r.mealTypes.map((m) => mealNames[m]).join(', ') : r.servings + ' porsjoner'}</div>
        ${(r.tags || []).length ? `<div class="tags">${r.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
      </li>`).join('') || '<p class="hint">Ingen oppskrifter funnet.</p>'}</ul>`;
}

async function viewRecipe() {
  const r = await db.get('recipes', state.viewRecipeId);
  if (!r) { state.viewRecipeId = null; return viewRecipes(); }
  const hh = await household();
  const level = state.viewLevel || mainLevel(hh);
  const persons = state.viewPersons || presentMembers(hh, childHere(null, hh, state.wk)).length || 2;
  const ings = ingredientsFor(r, level).map((i) => ({ ...i, amount: i.amount * persons }));
  const steps = String(r.steps || '').split('\n').filter((x) => x.trim());
  return `
    <article class="recipe-view">
      <button type="button" class="link" data-act="back">‹ Tilbake</button>
      ${r.photo ? `<img class="hero" data-photo="${esc(r.photo)}" alt="${esc(r.name)}">` : ''}
      <h2>${esc(r.name)}</h2>
      <p class="muted small">${r.minutes ? r.minutes + ' min' : ''}${r.source === 'kostholdsplan' ? ' · fra kostholdsplanen' : ''}${r.edited && r.source ? ' (endret)' : ''}</p>
      ${r.intro ? `<p>${esc(r.intro)}</p>` : ''}
      ${r.variants ? `<div class="chips">${LEVELS.map((l) => `<button class="chip ${l === level ? 'on' : ''}" data-act="view-level" data-level="${l}">${levelLabel(l)}</button>`).join('')}</div>` : ''}
      <div class="rating"><span class="muted small">Foreslås</span>
        <div class="chips">${RATINGS.map((x) => `<button class="chip ${(r.rating || 'innimellom') === x.id ? 'on' : ''}" data-act="rate" data-id="${esc(r.id)}" data-rating="${x.id}">${x.name}</button>`).join('')}</div>
      </div>
      <div class="persons">
        <span>Antall personer</span>
        <button type="button" data-act="persons" data-delta="-1" aria-label="Færre" ${persons <= 1 ? 'disabled' : ''}>−</button>
        <b>${persons}</b>
        <button type="button" data-act="persons" data-delta="1" aria-label="Flere">+</button>
      </div>
      <h3>Ingredienser <span class="muted small">(${persons} ${persons === 1 ? 'person' : 'personer'}${r.variants ? ', ' + levelLabel(level) + ' per person' : ''})</span></h3>
      <ul class="ings">${ings.map((i) => `<li><span>${esc(i.name)}</span> <span class="muted">${esc(formatQty(i.amount, i.unit))} ${esc(i.unit)}</span>
        ${i.note ? `<div class="muted small">${esc(i.note)}</div>` : ''}</li>`).join('')}</ul>
      <h3>Slik gjør du</h3>
      <ol class="steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
      ${(r.tips || []).length ? `<h3>Tips</h3>${r.tips.map((t) => `<p class="small">${esc(t)}</p>`).join('')}` : ''}
      <button class="wide" data-act="edit-recipe" data-id="${esc(r.id)}">Endre oppskrift</button>
    </article>`;
}

function ingredientRow(i = {}) {
  // Ekstra felt (matvare-id, gram per enhet, merknad) følger med usynlig, så de ikke går tapt.
  const { name, amount, unit, category, ...rest } = i;
  const meta = Object.keys(rest).length ? JSON.stringify({ ...rest, origName: name }) : '';
  return `<div class="ing-row">
    <input name="ingName" placeholder="Ingrediens" value="${esc(name)}">
    <input name="ingAmount" type="number" step="any" inputmode="decimal" placeholder="Mengde" value="${esc(amount == null ? '' : Math.round(amount * 100) / 100)}">
    <input name="ingUnit" placeholder="Enhet" value="${esc(unit)}">
    <select name="ingCat">${CATEGORIES.map((c) => `<option value="${c.id}" ${(category || 'annet') === c.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
    <input type="hidden" name="ingMeta" value="${esc(meta)}">
    <button type="button" data-act="del-ing" aria-label="Fjern">✕</button>
  </div>`;
}

async function viewRecipeEdit() {
  const hh = await household();
  const r = state.editRecipeId === 'ny'
    ? (state.draft || { name: '', servings: 4, minutes: '', tags: [], mealTypes: ['DINNER'], ingredients: [{}, {}, {}], steps: '' })
    : await db.get('recipes', state.editRecipeId);
  const level = state.editLevel || mainLevel(hh);
  const ings = r.variants ? (r.variants[level]?.ings || []) : r.ingredients;
  const meals = r.mealTypes || ['DINNER'];
  return `
    <form id="recipe-form" class="recipe-form">
      <button type="button" class="link" data-act="back">‹ Tilbake</button>
      ${state.editRecipeId === 'ny' && api ? `<div class="card scan">
        <b>Les oppskrift fra bilde</b>
        <p class="muted small">Ta bilde av oppskriften i kokeboka (opptil 4 sider), så fyller appen ut skjemaet. Sjekk alltid resultatet før du lagrer.</p>
        <div class="two">
          <label class="primary file-btn">📷 Ta bilde<input type="file" id="scan-cam" accept="image/*" capture="environment" hidden></label>
          <label class="file-btn">Fra galleriet<input type="file" id="scan-file" accept="image/*" multiple hidden></label>
        </div>
        <p class="small" id="scan-status" role="status">${state.draft ? 'Skjemaet er fylt ut fra bildet. Se over og trykk Lagre.' : ''}</p>
      </div>` : ''}
      <label>Navn <input name="name" required value="${esc(r.name)}"></label>
      <div class="photo-edit">
        ${r.photo ? `<img data-photo="${esc(r.photo)}" alt="">` : ''}
        <span>${r.photo ? 'Bytt bilde av retten' : 'Bilde av retten'}</span>
        <div class="two">
          <label class="file-btn">📷 Ta bilde<input type="file" name="photo" accept="image/*" capture="environment" hidden></label>
          <label class="file-btn">Fra galleriet<input type="file" name="photo" accept="image/*" hidden></label>
        </div>
        <p class="small" id="photo-status"></p>
        ${api ? '' : '<p class="muted small">Bilder krever innlogging.</p>'}
      </div>
      <div class="two">
        ${r.variants ? '' : `<label>Porsjoner <input name="servings" type="number" min="1" required value="${esc(r.servings)}"></label>`}
        <label>Minutter <input name="minutes" type="number" min="0" value="${esc(r.minutes)}"></label>
      </div>
      <fieldset><legend>Passer til</legend>
        <div class="chips">${MEALS.map((m) => `<label class="chip-check"><input type="checkbox" name="meal" value="${m.id}" ${meals.includes(m.id) ? 'checked' : ''}> ${m.name}</label>`).join('')}</div>
      </fieldset>
      <label>Stikkord <input name="tags" placeholder="f.eks. rask, fisk, barnevennlig" value="${esc((r.tags || []).join(', '))}"></label>
      <fieldset><legend>Ingredienser ${r.variants ? `for 1 porsjon` : `(for ${esc(r.servings)} porsjoner)`}</legend>
        ${r.variants ? `<div class="chips">${LEVELS.filter((l) => r.variants[l]).map((l) => `<button type="button" class="chip ${l === level ? 'on' : ''}" data-act="edit-level" data-level="${l}">${levelLabel(l)}</button>`).join('')}</div>
          <p class="muted small">Hvert kalorinivå har egne mengder. Lagre før du bytter nivå.</p>` : ''}
        <div id="ings">${ings.map(ingredientRow).join('')}</div>
        <button type="button" data-act="add-ing">+ Ingrediens</button>
      </fieldset>
      <label>Kort om retten <textarea name="intro" rows="2">${esc(r.intro || '')}</textarea></label>
      <label>Fremgangsmåte <span class="muted small">(ett steg per linje)</span><textarea name="steps" rows="6">${esc(r.steps)}</textarea></label>
      <p class="error" role="alert"></p>
      <button class="primary wide">Lagre</button>
      ${r.id ? `<button type="button" class="danger wide" data-act="del-recipe" data-id="${esc(r.id)}">Slett oppskrift</button>` : ''}
    </form>`;
}

async function viewSettings() {
  const hh = await household();
  const cur = state.wk.week;
  return `
    <section class="card">
      <h3>Barnets uker</h3>
      <p class="muted small">Brukes til å regne ut porsjoner automatisk. Du kan alltid overstyre en enkelt uke i ukesplanen.</p>
      <label class="radio"><input type="radio" name="parity" value="even" ${hh.childWeekParity === 'even' ? 'checked' : ''}> Partallsuker ${cur % 2 === 0 ? '(denne uka)' : ''}</label>
      <label class="radio"><input type="radio" name="parity" value="odd" ${hh.childWeekParity === 'odd' ? 'checked' : ''}> Oddetallsuker ${cur % 2 === 1 ? '(denne uka)' : ''}</label>
      <label class="radio"><input type="radio" name="parity" value="" ${!hh.childWeekParity ? 'checked' : ''}> Ikke fast</label>
    </section>
    <section class="card">
      <h3>Utseende</h3>
      <p class="muted small">Gjelder bare denne enheten.</p>
      ${[['auto', 'Følg telefonen'], ['light', 'Lyst'], ['dark', 'Mørkt']].map(([v, n]) =>
        `<label class="radio"><input type="radio" name="tema" value="${v}" ${theme() === v ? 'checked' : ''}> ${n}</label>`).join('')}
    </section>
    <section class="card">
      <h3>Husstanden</h3>
      <p class="muted small">Kalorinivået bestemmer mengdene i oppskriftene fra kostholdsplanen. Porsjon brukes for vanlige oppskrifter (1 = en voksenporsjon).</p>
      ${hh.members.map((m, i) => `<div class="member">
        <input data-member="${i}" data-field="name" value="${esc(m.name)}" aria-label="Navn">
        <select data-member="${i}" data-field="level" aria-label="Kalorinivå">
          ${LEVELS.map((l) => `<option value="${l}" ${m.level === l ? 'selected' : ''}>${levelLabel(l)}</option>`).join('')}
        </select>
        <label class="small">Porsjon <input type="number" step="0.25" min="0" data-member="${i}" data-field="portion" value="${m.portion}"></label>
      </div>`).join('')}
    </section>
    <section class="card">
      <h3>Måltider i ukesmenyen</h3>
      ${MEALS.map((m) => `<label class="radio"><input type="checkbox" data-mealtoggle="${m.id}" ${hh.meals.includes(m.id) ? 'checked' : ''}> ${m.name}</label>`).join('')}
    </section>
    <section class="card">
      <h3>Kostholdsplan</h3>
      <p class="muted small">Last opp Kostholdsplan.html for å hente inn oppskriftene og de 13 ukeplanene. De lagres bare i husstandens database, ikke i koden. Du kan laste opp på nytt senere; da oppdateres oppskriftene.</p>
      <input type="file" id="kp-file" accept=".html,text/html">
      <p class="small" id="kp-result" role="status"></p>
    </section>
    ${await calendar.settingsCard()}
    ${api ? cloudSettings() : `<section class="card">
      <h3>Om appen</h3>
      <p class="muted small">Versjon 0.2. Dataene ligger bare på denne enheten.</p>
    </section>`}`;
}

function cloudSettings() {
  const hh = cachedHousehold() || {};
  const meta = (() => { try { return JSON.parse(localStorage.getItem('husapp:_sync')) || {}; } catch { return {}; } })();
  const last = meta.lastSync ? new Date(meta.lastSync).toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' }) : 'aldri';
  return `<section class="card">
      <h3>Deling</h3>
      <p class="small">Husstand: <b>${esc(hh.name)}</b></p>
      <p class="small">Kode for å bli med: <b class="code">${esc(hh.invite_code)}</b></p>
      <p class="muted small">Innlogget som ${esc(api.user?.email)}. Sist synket ${esc(last)}${db?.pending ? `, ${db.pending} endringer venter` : ''}.</p>
      <button class="wide" data-act="sync-now">Synk nå</button>
      <button class="wide" data-act="logout">Logg ut</button>
    </section>`;
}

// ---------- hendelser ----------
async function onClick(e) {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  if (await calendar.onClick(t)) return;
  if (await receipts.onClick(t)) return;
  const act = t.dataset.act;
  if (act === 'signup') return doAuth(t.closest('form'), true);
  if (act === 'logout') {
    api.signOut(); localStorage.removeItem(HH_KEY);
    db?.resetLocal?.(COLS); db = null; return showAuth();
  }
  if (act === 'sync-now') { await db.sync(); render(); }
  if (act === 'week') { state.wk = shiftWeek(state.wk, +t.dataset.delta); render(); }
  if (act === 'to-list') await addPlanToList();
  if (act === 'plan-mode') { state.planMode = t.dataset.mode; if (t.dataset.mode === 'uke') state.wk = isoWeek(new Date()); render(); }
  if (act === 'suggest') await suggestMeal(t.dataset.meal);
  if (act === 'clear-plan') await clearPlan(t);
  if (act === 'rate') {
    const r = await db.get('recipes', t.dataset.id);
    await db.put('recipes', { ...r, rating: t.dataset.rating }); render();
  }
  if (act === 'clear-checked') { await db.removeWhere('shopping', (i) => i.checked); render(); }
  if (act === 'new-recipe') { state.editRecipeId = 'ny'; state.draft = null; state.scanPages = []; render(); }
  if (act === 'scan-read' && state.scanPages?.length) { const pages = state.scanPages; state.scanPages = []; await scanRecipe(pages); }
  if (act === 'edit-recipe') { state.editRecipeId = t.dataset.id; state.editLevel = state.viewLevel; render(); }
  if (act === 'open-recipe') {
    state.viewRecipeId = t.dataset.id; state.viewLevel = null; state.viewPersons = null;
    if (t.dataset.go && state.tab !== t.dataset.go) { state.tab = t.dataset.go; history.replaceState(null, '', '#' + t.dataset.go); }
    render(); scrollTo(0, 0);
  }
  if (act === 'fridge-pick') {
    state.fridgeSel ||= {};
    state.fridgeSel[t.dataset.path] = !state.fridgeSel[t.dataset.path]; render();
  }
  if (act === 'fridge-analyse') await analyseFridge();
  if (act === 'fridge-suggest') await suggestFromFridge();
  if (act === 'edit-level') { state.editLevel = t.dataset.level; render(); }
  if (act === 'persons') { state.viewPersons = Math.max(1, Math.min(20, (+$('.persons b').textContent) + +t.dataset.delta)); render(); }
  if (act === 'view-level') { state.viewLevel = t.dataset.level; render(); }
  if (act === 'meal-filter') { state.mealFilter = t.dataset.meal; render(); }
  if (act === 'fill-template') await fillFromTemplate(t);
  if (act === 'back') {
    if (state.editRecipeId && state.viewRecipeId && state.editRecipeId !== 'ny') state.editRecipeId = null;
    else { state.editRecipeId = null; state.viewRecipeId = null; }
    render();
  }
  if (act === 'add-ing') $('#ings').insertAdjacentHTML('beforeend', ingredientRow());
  if (act === 'del-ing') t.closest('.ing-row').remove();
  if (act === 'del-recipe') {
    // To trykk i stedet for confirm(), som ikke virker overalt.
    if (!t.dataset.armed) { t.dataset.armed = '1'; t.textContent = 'Trykk igjen for å slette'; return; }
    await db.remove('recipes', t.dataset.id); state.editRecipeId = null; state.viewRecipeId = null; render();
  }
}

async function onChange(e) {
  const t = e.target;
  if (await calendar.onChange(t)) return;
  if (await receipts.onChange(t)) return;
  if (t.dataset.day) {
    const week = await getWeek(t.dataset.week);
    const slots = { ...daySlots(week.days[t.dataset.day]) };
    if (t.value) slots[t.dataset.meal] = { recipeId: t.value }; else delete slots[t.dataset.meal];
    week.days[t.dataset.day] = slots;
    await db.put('weeks', week); render();
  } else if (t.dataset.portions) {
    const week = await getWeek(t.dataset.week);
    const slots = { ...daySlots(week.days[t.dataset.portions]) };
    if (slots.DINNER) slots.DINNER.portions = t.value ? +t.value : undefined;
    week.days[t.dataset.portions] = slots;
    await db.put('weeks', week);
  } else if (t.dataset.mealtoggle) {
    const hh = await household();
    const on = new Set(hh.meals);
    t.checked ? on.add(t.dataset.mealtoggle) : on.delete(t.dataset.mealtoggle);
    await db.put('settings', { ...hh, meals: MEALS.map((m) => m.id).filter((id) => on.has(id)) });
  } else if (t.name === 'photo' && t.files.length) {
    // Bare ett bilde gjelder: tøm det andre feltet, og vis hva som er valgt.
    document.querySelectorAll('input[name=photo]').forEach((x) => { if (x !== t) x.value = ''; });
    $('#photo-status').textContent = '✓ Bilde valgt. Lagres når du trykker Lagre.';
  } else if (t.id === 'scan-cam' && t.files.length) {
    // Kamera gir ett bilde om gangen; tidligere tatte sider legges til (opptil 4).
    state.scanPages = [...(state.scanPages || []), t.files[0]].slice(0, 4);
    const n = state.scanPages.length;
    $('#scan-status').innerHTML = `${n} ${n === 1 ? 'side' : 'sider'} tatt. Ta en side til, eller
      <button type="button" class="primary" data-act="scan-read">Les oppskriften</button>`;
  } else if (t.id === 'scan-file' && t.files.length) {
    await scanRecipe([...t.files].slice(0, 4));
  } else if ((t.id === 'fridge-file' || t.id === 'fridge-file2') && t.files.length) {
    await addFridgePhotos([...t.files].slice(0, FRIDGE_MAX));
  } else if (t.id === 'tpl') {
    state.tplId = t.value;
  } else if (t.id === 'kp-file' && t.files[0]) {
    await importPlan(t.files[0]);
  } else if (t.dataset.act === 'child') {
    const week = await currentWeek();
    week.childHere = t.checked;
    await db.put('weeks', week); render();
  } else if (t.dataset.check) {
    const item = await db.get('shopping', t.dataset.check);
    await db.put('shopping', { ...item, checked: t.checked }); render();
  } else if (t.name === 'tema') {
    setTheme(t.value);
  } else if (t.name === 'parity') {
    const hh = await household();
    await db.put('settings', { ...hh, childWeekParity: t.value || null }); render();
  } else if (t.dataset.member) {
    const hh = await household();
    const m = hh.members[+t.dataset.member];
    m[t.dataset.field] = t.dataset.field === 'portion' ? +t.value : t.value;  // name, level eller portion
    await db.put('settings', hh);
  } else if (t.dataset.act === 'filter') {
    state.recipeFilter = t.value; render();
  }
}

async function doAuth(form, signup) {
  if (!form.reportValidity()) return;
  const email = form.elements.email.value.trim(), password = form.elements.password.value;
  const err = $('.error', form);
  err.textContent = signup ? 'Lager konto …' : 'Logger inn …';
  try {
    if (signup) {
      const r = await api.signUp(email, password);
      if (!r.loggedIn) { err.textContent = 'Konto laget. Bekreft e-posten via lenken vi sendte, og logg så inn her.'; return; }
    } else await api.signIn(email, password);
    await showHouseholdSetup();
  } catch (e2) { err.textContent = e2.message; }
}

async function onSubmit(e) {
  e.preventDefault();
  const form = e.target;
  if (await calendar.onSubmit(form)) return;
  if (await receipts.onSubmit(form)) return;
  if (form.id === 'login-form') return doAuth(form, false);
  if (form.id === 'join-form' || form.id === 'create-form') {
    const err = $('.auth-card .error');
    try {
      if (form.id === 'join-form') await startCloud(await api.joinHousehold(form.elements.code.value, form.elements.child.checked ? 'child' : 'adult'), 'join');
      else await startCloud(await api.createHousehold(form.elements.name.value), 'create');
    } catch (e2) { err.textContent = e2.message; }
    return;
  }
  if (form.id === 'add-item') {
    const name = form.elements.name.value.trim();
    if (!name) return;
    await db.put('shopping', { name, amount: null, unit: '', category: await guessCategory(name), checked: false, weekKey: null });
    render();
    setTimeout(() => $('#add-item input')?.focus(), 0);
  }
  if (form.id === 'recipe-form') {
    const fd = new FormData(form);
    const err = $('.error', form);
    const names = fd.getAll('ingName'), amounts = fd.getAll('ingAmount'), units = fd.getAll('ingUnit'),
      cats = fd.getAll('ingCat'), metas = fd.getAll('ingMeta');
    const ingredients = names.map((n, i) => {
      const { origName, ...meta } = metas[i] ? JSON.parse(metas[i]) : {};
      const name = n.trim();
      // Nytt navn = ny vare; da gjelder ikke den gamle matvarekoblingen lenger.
      if (origName !== undefined && origName !== name) { delete meta.foodId; delete meta.foodName; delete meta.g; }
      return { ...meta, name, amount: +amounts[i] || 0, unit: units[i].trim(), category: cats[i] };
    }).filter((i) => i.name);
    const isNew = state.editRecipeId === 'ny';
    const old = isNew ? {} : await db.get('recipes', state.editRecipeId);
    const r = {
      ...old,
      id: isNew ? newId() : old.id,
      name: fd.get('name').trim(), minutes: +fd.get('minutes') || null,
      mealTypes: fd.getAll('meal'), intro: fd.get('intro').trim(),
      tags: fd.get('tags').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
      steps: fd.get('steps'), edited: true,
    };
    if (r.variants) {
      const level = state.editLevel || mainLevel(await household());
      r.variants = { ...r.variants, [level]: { ...r.variants[level], ings: ingredients } };
    } else {
      r.servings = +fd.get('servings') || 4;
      r.ingredients = ingredients;
    }
    const file = fd.getAll('photo').filter((f) => f?.size).pop();
    if (file && file.size) {
      if (!api) { err.textContent = 'Logg inn for å lagre bilder.'; return; }
      err.textContent = 'Laster opp bilde …';
      try {
        const hhId = cachedHousehold().id;
        r.photo = await api.uploadImage(`${hhId}/oppskrifter/${r.id}-${Date.now()}.jpg`, await shrinkImage(file));
      } catch (e2) { err.textContent = 'Bildet ble ikke lagret: ' + e2.message; return; }
    }
    await db.put('recipes', r);
    state.editRecipeId = null; state.draft = null; state.viewRecipeId = r.id; render();
  }
}

async function currentWeek() {
  const key = weekKey(state.wk);
  return (await db.get('weeks', key)) || { id: key, days: {} };
}

// Legger ingrediensene for dagene som vises i handlelista. Varer som kom fra matplanen
// tidligere byttes ut (så ingenting dobles), men det som er krysset av beholdes,
// og varer dere har skrevet inn selv røres ikke.
async function addPlanToList() {
  const hh = await household();
  const refs = planRefs();
  const weeks = await loadWeeks(refs);
  const days = refs.map((ref) => ({
    slots: daySlots(weeks[ref.key].days[ref.day.id]),
    people: presentMembers(hh, childHere(weeks[ref.key], hh, ref.wk)),
  }));
  const lines = buildFromDays(days, await recipesById());
  if (!lines.length) { toast('Velg minst én rett først.'); return; }
  const old = (await db.list('shopping')).filter((i) => i.weekKey);
  const wasChecked = new Set(old.filter((i) => i.checked).map((i) => `${i.name.toLowerCase()}|${i.unit}`));
  await db.removeWhere('shopping', (i) => !!i.weekKey);
  await db.putMany('shopping', lines.map((l) => ({
    ...l, weekKey: 'matplan', checked: wasChecked.has(`${l.name.toLowerCase()}|${l.unit}`),
  })));
  location.hash = 'liste';
}

// Foreslå retter for ett måltid på dagene som vises, vektet etter rangeringen.
async function suggestMeal(meal) {
  const refs = planRefs();
  const weeks = await loadWeeks(refs);
  const current = refs.map((ref) => daySlots(weeks[ref.key].days[ref.day.id])[meal]?.recipeId || null);
  const picks = suggest(current, await db.list('recipes'), meal);
  if (picks.every((p, i) => p === current[i]) && !picks.some(Boolean)) {
    toast('Ingen oppskrifter å foreslå for dette måltidet.'); return;
  }
  refs.forEach((ref, i) => {
    const w = weeks[ref.key];
    const slots = { ...daySlots(w.days[ref.day.id]) };
    if (picks[i] && picks[i] !== current[i]) slots[meal] = { recipeId: picks[i] };
    w.days[ref.day.id] = slots;
  });
  for (const w of Object.values(weeks)) await db.put('weeks', w);
  render();
}

async function clearPlan(btn) {
  if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = 'Trykk igjen for å tømme'; return; }
  const refs = planRefs();
  const weeks = await loadWeeks(refs);
  for (const ref of refs) delete weeks[ref.key].days[ref.day.id];
  for (const w of Object.values(weeks)) await db.put('weeks', w);
  render();
}

// Fyll uka fra en av ukeplanene i kostholdsplanen. Bare måltidene dere planlegger tas med.
async function fillFromTemplate(btn) {
  const tpl = await db.get('templates', $('#tpl').value);
  if (!tpl) return;
  const week = await currentWeek();
  const hasContent = Object.values(week.days || {}).some((d) => Object.keys(daySlots(d)).length);
  if (hasContent && !btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = 'Erstatt ukas meny?'; return; }
  const hh = await household();
  const plan = tpl.plans[mainLevel(hh)] || Object.values(tpl.plans)[0];
  for (const d of DAYS) {
    const src = plan[d.en] || {};
    week.days[d.id] = Object.fromEntries(hh.meals.filter((m) => src[m]).map((m) => [m, { recipeId: src[m] }]));
  }
  await db.put('weeks', week);
  render();
}

async function importPlan(file) {
  const out = $('#kp-result');
  out.textContent = 'Leser fila …';
  try {
    const { recipes, templates, images } = convert(extractData(await file.text()));
    const existing = Object.fromEntries((await db.list('recipes')).map((r) => [r.id, r]));
    // Bildene lastes opp til husstandens private bildemappe (ett bilde kan deles av flere retter).
    const photoPath = {};
    if (api) {
      const hhId = cachedHousehold().id;
      const idx = [...new Set(recipes.map((r) => r.imageIndex).filter((i) => i != null && images[i]))];
      let done = 0;
      const queue = [...idx];
      const worker = async () => {
        for (let i; (i = queue.shift()) !== undefined;) {
          const path = `${hhId}/kostholdsplan/bilde-${i}.jpg`;
          try {
            await api.uploadImage(path, await (await fetch(images[i])).blob());
            photoPath[i] = path;
          } catch (e) { console.warn('Bilde', i, e); }
          out.textContent = `Laster opp bilder … ${++done} av ${idx.length}`;
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    }
    for (const r of recipes) {
      if (photoPath[r.imageIndex] && !existing[r.id]?.photo) r.photo = photoPath[r.imageIndex];
      if (existing[r.id]?.photo) r.photo = existing[r.id].photo;
      if (existing[r.id]?.rating) r.rating = existing[r.id].rating;
      delete r.imageIndex;
    }
    // Oppskrifter dere har endret selv beholdes som de er (men får bilde hvis de mangler det).
    const edited = new Set(Object.values(existing).filter((r) => r.edited).map((r) => r.id));
    const fresh = recipes.filter((r) => !edited.has(r.id));
    await db.putMany('recipes', fresh);
    const needPhoto = recipes.filter((r) => edited.has(r.id) && r.photo && !existing[r.id].photo);
    for (const r of needPhoto) await db.put('recipes', { ...existing[r.id], photo: r.photo });
    await db.putMany('templates', templates);
    // Eksempeloppskriftene fra første versjon trengs ikke lenger.
    await db.removeWhere('recipes', (r) => r.id.startsWith('r-'));
    const nPhotos = Object.keys(photoPath).length;
    out.textContent = `Ferdig: ${fresh.length} oppskrifter${nPhotos ? `, ${nPhotos} bilder` : ''} og ${templates.length} ukeplaner er lagt inn`
      + (edited.size ? ` (${recipes.length - fresh.length} som dere har endret ble beholdt).` : '.');
  } catch (e) {
    out.textContent = 'Klarte ikke å lese fila: ' + e.message;
  }
}

// ---------- bilder ----------
const photoCache = new Map();
// Bildene lagres også i nettleserens cache, så de lastes ned én gang og vises uten nett.
async function photoUrl(path) {
  if (photoCache.has(path)) return photoCache.get(path);
  const key = new Request(`/_bilder/${path}`);
  let cache = null;
  try { cache = await caches.open('husapp-bilder'); } catch {}
  let blob = cache && await cache.match(key).then((r) => r?.blob());
  if (!blob) {
    blob = await api.downloadImage(path);
    cache?.put(key, new Response(blob, { headers: { 'Content-Type': blob.type } })).catch(() => {});
  }
  const url = URL.createObjectURL(blob);
  photoCache.set(path, url);
  return url;
}
async function fillPhotos() {
  if (!api) return;
  await Promise.all([...document.querySelectorAll('img[data-photo]')].map(async (img) => {
    try { img.src = await photoUrl(img.dataset.photo); } catch { img.remove(); }
  }));
}

// Gjør bildet mindre før opplasting (maks 1280 px, JPEG), så det går raskt på mobil.
async function shrinkImage(file, max = 1280) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82));
}

async function scanRecipe(files) {
  const out = $('#scan-status');
  out.textContent = 'Leser oppskriften … (tar gjerne 20–40 sekunder)';
  try {
    const images = await Promise.all(files.map(async (f) => {
      const blob = await shrinkImage(f, 1800); // litt større enn vanlig, så teksten er lesbar
      const data = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
      return { media_type: 'image/jpeg', data };
    }));
    const r = await api.readRecipe(images);
    state.draft = {
      name: r.name, servings: r.servings || 4, minutes: r.minutes || '', tags: r.tags || [],
      mealTypes: r.mealTypes?.length ? r.mealTypes : ['DINNER'], intro: r.intro || '',
      ingredients: r.ingredients.map((i) => ({ name: i.name, amount: i.amount ?? '', unit: i.unit || '', category: i.category || 'annet' })),
      steps: (r.steps || []).join('\n'),
    };
    render();
  } catch (e) {
    out.textContent = 'Klarte ikke å lese bildet: ' + e.message;
  }
}

function toast(msg) {
  const el = $('#status');
  el.textContent = msg;
  setTimeout(renderStatus, 3000);
}

async function guessCategory(name) {
  const n = name.toLowerCase();
  for (const r of await db.list('recipes')) for (const i of ingredientsFor(r)) if (i.name.toLowerCase() === n || i.foodName?.toLowerCase() === n) return i.category;
  return 'annet';
}

init();
