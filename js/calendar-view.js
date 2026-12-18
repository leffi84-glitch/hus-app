// Kalender: skjermene (Kalender-fanen, forsidekortet og innstillingene).
// app.js kaller setupCalendar(ctx) én gang og bruker funksjonene som returneres.
import { isoWeek, weekKey, shiftWeek, mondayOf, childHere } from './logic.js';
import { REPEATS, ymd, parseYmd, addDays, eventsByDay, wasteText, monthGrid, canEdit } from './calendar.js';

const EXT_KEY = 'husapp:_kalender_ext';
const DAY_NAMES = ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'];
const MONTH_NAMES = ['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const GOOGLE_MAX_AGE = 30 * 60 * 1000;      // Google hentes på nytt etter 30 min
const HIM_MAX_AGE = 12 * 60 * 60 * 1000;    // HIM to ganger i døgnet

// ctx: { db(), api(), me(), household(), getWeek(key), esc, render(), toast(msg) }
export function setupCalendar(ctx) {
  const { esc } = ctx;
  const today = () => ymd(new Date());
  const cal = { mode: 'uke', wk: isoWeek(new Date()), month: null, sel: null, edit: null, busy: false };

  // ---------- eksterne kilder (Google og HIM), mellomlagret på enheten ----------
  const readExt = () => { try { return JSON.parse(localStorage.getItem(EXT_KEY)) || {}; } catch { return {}; } };
  const writeExt = (x) => { try { localStorage.setItem(EXT_KEY, JSON.stringify(x)); } catch {} };
  const settings = async () => (await ctx.db().get('settings', 'calendar')) || { id: 'calendar', icsUrl: '', himAdresse: '' };

  async function refreshExternal(force = false) {
    const api = ctx.api();
    if (!api || !navigator.onLine || cal.busy) return;
    const s = await settings();
    const ext = readExt();
    const jobs = [];
    const stale = (src, key, val, age) => force || !src || src[key] !== val || Date.now() - (src.at || 0) > age;
    if (s.icsUrl && stale(ext.google, 'url', s.icsUrl, GOOGLE_MAX_AGE)) {
      jobs.push(api.calendar({ mode: 'ics', url: s.icsUrl, days: 400 })
        .then((r) => { ext.google = { url: s.icsUrl, events: r.events || [], at: Date.now() }; })
        .catch((e) => { ext.google = { ...(ext.google?.url === s.icsUrl ? ext.google : {}), url: s.icsUrl, at: Date.now(), error: e.message }; }));
    }
    if (s.himAdresse && stale(ext.him, 'adresse', s.himAdresse, HIM_MAX_AGE)) {
      jobs.push(api.calendar({ mode: 'him', adresse: s.himAdresse })
        .then((r) => { ext.him = { adresse: s.himAdresse, name: r.name, days: r.days || [], at: Date.now() }; })
        .catch((e) => { ext.him = { ...(ext.him?.adresse === s.himAdresse ? ext.him : {}), adresse: s.himAdresse, at: Date.now(), error: e.message }; }));
    }
    if (!s.icsUrl) delete ext.google;
    if (!s.himAdresse) delete ext.him;
    if (!jobs.length) return writeExt(ext);
    cal.busy = true;
    try { await Promise.all(jobs); } finally { cal.busy = false; }
    writeExt(ext);
    if (['hjem', 'kalender', 'innstillinger'].includes(location.hash.slice(1) || 'hjem') && !document.activeElement?.matches('input,textarea,select')) ctx.render();
  }

  async function sources() {
    const ext = readExt();
    return { own: await ctx.db().list('calendar'), google: ext.google?.events || [], him: ext.him?.days || [] };
  }

  async function names() {
    const hh = await ctx.household();
    return Object.fromEntries(hh.members.map((m) => [m.id, m.name]));
  }
  const respText = (r, nm) => (r === 'alle' ? 'Alle' : nm[r] || '');

  function itemHtml(i, date, nm) {
    const time = i.time ? `<span class="cal-time">${i.time}${i.endTime ? '–' + i.endTime : ''}</span>` : '';
    if (i.kind === 'him') return `<li class="cal-item him"><span class="cal-time">🗑️</span><span class="t">${esc(i.title)}</span></li>`;
    if (i.kind === 'google') {
      return `<li class="cal-item google">${time}<span class="t">${esc(i.title)}${i.location ? ` <span class="muted small">${esc(i.location)}</span>` : ''}</span><span class="src" title="Fra Google-kalenderen">G</span></li>`;
    }
    const who = respText(i.responsible, nm);
    return `<li class="cal-item own" data-act="cal-open" data-id="${esc(i.id)}" data-date="${date}">${time}<span class="t">${esc(i.title)}${i.ev.repeat ? ' <span class="muted small">↻</span>' : ''}</span>${who ? `<span class="who">${esc(who)}</span>` : ''}</li>`;
  }

  function dayLabel(date) {
    const t = today();
    if (date === t) return 'I dag';
    if (date === addDays(t, 1)) return 'I morgen';
    return cap(DAY_NAMES[parseYmd(date).getDay()]);
  }

  // ---------- forsidekortet ----------
  async function homeCard() {
    refreshExternal();
    const t = today(), end = addDays(t, 2);
    const byDay = eventsByDay(await sources(), t, end);
    const nm = await names();
    const tomorrowWaste = (byDay[addDays(t, 1)] || []).find((i) => i.kind === 'him');
    const rows = [t, addDays(t, 1), end].map((d) => {
      const list = (byDay[d] || []).filter((i) => !(i === tomorrowWaste));
      if (!list.length) return '';
      return `<div class="cal-home-day"><span class="muted small">${dayLabel(d)}</span><ul class="cal-list">${list.slice(0, 4).map((i) => itemHtml(i, d, nm)).join('')}</ul>
        ${list.length > 4 ? `<span class="muted small">+ ${list.length - 4} til</span>` : ''}</div>`;
    }).join('');
    return `<div class="card home-card cal-home">
      <a class="cal-home-head" href="#kalender"><span class="muted small">Kalender</span><span class="link small">Åpne ›</span></a>
      ${tomorrowWaste ? `<div class="waste-alert">🗑️ <b>I morgen tømmes ${esc(wasteText(tomorrowWaste.types))}.</b> Sett ut dunkene i kveld.</div>` : ''}
      ${rows || '<b>Ingenting de neste tre dagene</b>'}
    </div>`;
  }

  // ---------- Kalender-fanen ----------
  async function view() {
    refreshExternal();
    if (cal.edit) return editView();
    const hh = await ctx.household();
    const nm = Object.fromEntries(hh.members.map((m) => [m.id, m.name]));
    const kidName = hh.members.find((m) => m.role === 'child')?.name || 'Barnet';
    const src = await sources();
    const seg = `<div class="seg" role="tablist">
      <button class="${cal.mode === 'uke' ? 'on' : ''}" data-act="cal-mode" data-mode="uke">Uke</button>
      <button class="${cal.mode === 'maned' ? 'on' : ''}" data-act="cal-mode" data-mode="maned">Måned</button></div>`;
    const body = cal.mode === 'uke' ? await weekView(hh, nm, kidName, src) : await monthView(hh, nm, kidName, src);
    return `${seg}${body}${extStatus()}`;
  }

  async function weekView(hh, nm, kidName, src) {
    const mon = ymd(mondayOf(cal.wk)), sun = addDays(mon, 6);
    const byDay = eventsByDay(src, mon, sun);
    const kid = childHere(await ctx.getWeek(weekKey(cal.wk)), hh, cal.wk);
    const t = today();
    const days = [...Array(7)].map((_, i) => {
      const d = addDays(mon, i), dt = parseYmd(d), list = byDay[d] || [];
      return `<li class="day cal-day ${d === t ? 'today' : ''}">
        <div class="day-head"><b>${cap(DAY_NAMES[dt.getDay()])}</b> <span class="muted">${dt.getDate()}.${dt.getMonth() + 1}.</span>
          <button class="link small right" data-act="cal-new" data-date="${d}" aria-label="Ny avtale ${DAY_NAMES[dt.getDay()]}">+ Ny</button></div>
        ${list.length ? `<ul class="cal-list">${list.map((x) => itemHtml(x, d, nm)).join('')}</ul>` : ''}
      </li>`;
    }).join('');
    const a = parseYmd(mon), b = parseYmd(sun);
    return `<div class="weeknav">
        <button data-act="cal-week" data-delta="-1" aria-label="Forrige uke">‹</button>
        <h2>Uke ${cal.wk.week}</h2>
        <button data-act="cal-week" data-delta="1" aria-label="Neste uke">›</button>
      </div>
      <p class="cal-sub muted small">${a.getDate()}. ${a.getMonth() !== b.getMonth() ? MONTH_NAMES[a.getMonth()] + ' ' : ''}– ${b.getDate()}. ${MONTH_NAMES[b.getMonth()]}
        ${kid ? ` · <span class="kid-week">🧒 ${esc(kidName)} er her</span>` : ''}
        ${isoWeek(new Date()).week !== cal.wk.week || isoWeek(new Date()).year !== cal.wk.year ? ' · <button class="link small" data-act="cal-today">Til i dag</button>' : ''}</p>
      <button class="primary wide cal-add" data-act="cal-new" data-date="${mon <= t && t <= sun ? t : mon}">+ Ny avtale</button>
      <ul class="days">${days}</ul>`;
  }

  async function monthView(hh, nm, kidName, src) {
    const now = new Date();
    cal.month ||= { y: now.getFullYear(), m: now.getMonth() };
    const { y, m } = cal.month;
    const grid = monthGrid(y, m, isoWeek);
    const first = ymd(new Date(y, m, 1)), last = ymd(new Date(y, m + 1, 0));
    const byDay = eventsByDay(src, first, last);
    const t = today();
    if (!cal.sel || cal.sel < first || cal.sel > last) cal.sel = t >= first && t <= last ? t : first;
    const rows = await Promise.all(grid.map(async (w) => {
      const ref = w.days.find(Boolean);
      const wk = isoWeek(parseYmd(ref));
      const kid = childHere(await ctx.getWeek(weekKey(wk)), hh, wk);
      return `<tr><th class="wk ${kid ? 'kid' : ''}" title="${kid ? esc(kidName) + ' er her' : ''}">${w.week}${kid ? '<span>🧒</span>' : ''}</th>
        ${w.days.map((d) => {
          if (!d) return '<td></td>';
          const list = byDay[d] || [];
          const waste = list.some((i) => i.kind === 'him');
          const n = list.filter((i) => i.kind !== 'him').length;
          return `<td><button class="mday ${d === t ? 'today' : ''} ${d === cal.sel ? 'sel' : ''}" data-act="cal-sel" data-date="${d}">
            <span>${parseYmd(d).getDate()}</span>
            <span class="dots">${waste ? '<i class="w"></i>' : ''}${'<i></i>'.repeat(Math.min(3, n))}</span></button></td>`;
        }).join('')}</tr>`;
    }));
    const sel = parseYmd(cal.sel), list = byDay[cal.sel] || [];
    return `<div class="weeknav">
        <button data-act="cal-month" data-delta="-1" aria-label="Forrige måned">‹</button>
        <h2>${cap(MONTH_NAMES[m])} ${y}</h2>
        <button data-act="cal-month" data-delta="1" aria-label="Neste måned">›</button>
      </div>
      <table class="month">
        <thead><tr><th class="wk">Uke</th>${['M', 'T', 'O', 'T', 'F', 'L', 'S'].map((x) => `<th>${x}</th>`).join('')}</tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
      <p class="muted small cal-legend"><i class="dot w"></i> tømming <i class="dot"></i> avtale · 🧒 ${esc(kidName)}s uker</p>
      <div class="card cal-selday">
        <div class="day-head"><b>${dayLabel(cal.sel)}</b> <span class="muted">${sel.getDate()}. ${MONTH_NAMES[sel.getMonth()]}</span>
          <button class="link small right" data-act="cal-new" data-date="${cal.sel}">+ Ny avtale</button></div>
        ${list.length ? `<ul class="cal-list">${list.map((x) => itemHtml(x, cal.sel, nm)).join('')}</ul>` : '<p class="muted small">Ingenting denne dagen.</p>'}
      </div>`;
  }

  function extStatus() {
    const ext = readExt();
    const errs = [];
    if (ext.google?.error) errs.push(`Google-kalenderen: ${ext.google.error}`);
    if (ext.him?.error) errs.push(`Tømmekalenderen: ${ext.him.error}`);
    return errs.map((e) => `<p class="hint">⚠️ ${esc(e)}</p>`).join('');
  }

  // ---------- ny / endre ----------
  async function editView() {
    const hh = await ctx.household();
    const me = ctx.me();
    const isNew = cal.edit.id === 'ny';
    const ev = isNew ? { date: cal.edit.date || today(), time: '', endTime: '', responsible: '', repeat: '', repeatUntil: '', note: '', title: '' }
      : await ctx.db().get('calendar', cal.edit.id);
    if (!ev) { cal.edit = null; return view(); }
    const nm = Object.fromEntries(hh.members.map((m) => [m.id, m.name]));
    if (!isNew && !canEdit(ev, me)) {
      return `<button class="link" data-act="cal-cancel">‹ Tilbake</button>
        <section class="card cal-read">
          <h2>${esc(ev.title)}</h2>
          <p>${esc(dateText(cal.edit.date || ev.date))}${ev.time ? `, kl. ${ev.time}${ev.endTime ? '–' + ev.endTime : ''}` : ''}</p>
          ${ev.repeat ? `<p class="muted small">↻ ${esc(REPEATS.find((r) => r.id === ev.repeat)?.name)}</p>` : ''}
          ${ev.responsible ? `<p>Ansvarlig: <b>${esc(respText(ev.responsible, nm))}</b></p>` : ''}
          ${ev.note ? `<p class="pre">${esc(ev.note)}</p>` : ''}
          <p class="muted small">Lagt inn av ${esc(ev.createdByName || 'en voksen')}. Du kan bare endre dine egne avtaler.</p>
        </section>`;
    }
    const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
    return `<button class="link" data-act="cal-cancel">‹ Tilbake</button>
      <form id="cal-form" class="card cal-form">
        <h2>${isNew ? 'Ny avtale' : 'Endre avtale'}</h2>
        <label>Hva <input name="title" value="${esc(ev.title)}" required maxlength="120" placeholder="F.eks. Tannlege, fotballkamp"></label>
        <label>Dato <input name="date" type="date" value="${esc(ev.date)}" required></label>
        <div class="two">
          <label>Fra kl. <input name="time" type="time" value="${esc(ev.time)}"></label>
          <label>Til kl. <input name="endTime" type="time" value="${esc(ev.endTime)}"></label>
        </div>
        <p class="muted small">La klokkeslett stå tomt for en heldagsavtale.</p>
        <label>Ansvarlig
          <select name="responsible">
            ${opt('', 'Ingen bestemt', ev.responsible)}
            ${hh.members.map((m) => opt(m.id, m.name, ev.responsible)).join('')}
            ${opt('alle', 'Alle', ev.responsible)}
          </select></label>
        <div class="two">
          <label>Gjentas <select name="repeat">${REPEATS.map((r) => opt(r.id, r.name, ev.repeat || '')).join('')}</select></label>
          <label>Til og med <input name="repeatUntil" type="date" value="${esc(ev.repeatUntil || '')}"></label>
        </div>
        <label>Notat <textarea name="note" rows="2">${esc(ev.note)}</textarea></label>
        <p class="error" role="alert"></p>
        <button class="primary wide">Lagre</button>
        ${isNew ? '' : `<button type="button" class="wide danger" data-act="cal-del" data-id="${esc(ev.id)}">Slett${ev.repeat ? ' (alle gangene)' : ''}</button>`}
        ${!isNew && ev.createdByName ? `<p class="muted small">Lagt inn av ${esc(ev.createdByName)}.</p>` : ''}
      </form>`;
  }

  function dateText(d) {
    const dt = parseYmd(d);
    return `${cap(DAY_NAMES[dt.getDay()])} ${dt.getDate()}. ${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`;
  }

  async function save(form) {
    const fd = new FormData(form);
    const err = form.querySelector('.error');
    const title = String(fd.get('title')).trim();
    const date = String(fd.get('date'));
    if (!title || !date) { err.textContent = 'Fyll inn hva og dato.'; return; }
    const time = String(fd.get('time') || ''), endTime = time ? String(fd.get('endTime') || '') : '';
    if (endTime && endTime < time) { err.textContent = '«Til kl.» må være etter «Fra kl.».'; return; }
    const repeat = String(fd.get('repeat') || '');
    const me = ctx.me();
    const isNew = cal.edit.id === 'ny';
    const old = isNew ? {} : await ctx.db().get('calendar', cal.edit.id);
    if (!isNew && !canEdit(old, me)) return;
    await ctx.db().put('calendar', {
      ...old,
      ...(isNew ? { createdBy: me?.userId || '', createdByName: await myName(me) } : {}),
      title, date, time, endTime, repeat,
      repeatUntil: repeat ? String(fd.get('repeatUntil') || '') : '',
      responsible: String(fd.get('responsible') || ''),
      note: String(fd.get('note') || '').trim(),
    });
    jumpTo(date);
    cal.edit = null;
    ctx.render();
  }

  // Navnet som vises under «Lagt inn av». Barnet har eget navn i husstanden; voksne vises med e-postnavnet.
  async function myName(me) {
    if (!me) return '';
    if (me.role === 'child') return (await ctx.household()).members.find((m) => m.role === 'child')?.name || me.name;
    return me.name;
  }

  function jumpTo(date) {
    const d = parseYmd(date);
    cal.wk = isoWeek(d);
    cal.month = { y: d.getFullYear(), m: d.getMonth() };
    cal.sel = date;
  }

  // ---------- innstillinger (bare voksne) ----------
  async function settingsCard() {
    if (ctx.me()?.role === 'child') return '';
    const s = await settings();
    const ext = readExt();
    const when = (x) => (x?.at && !x.error ? ` Sist hentet ${new Date(x.at).toLocaleString('nb-NO', { dateStyle: 'short', timeStyle: 'short' })}.` : '');
    return `<section class="card">
      <h3>Kalender</h3>
      <label class="block">Adresse for tømmekalender (HIM)
        <input data-calset="himAdresse" value="${esc(s.himAdresse || '')}" placeholder="F.eks. Storgata 1" autocomplete="off"></label>
      <p class="muted small">${ext.him?.name ? `Funnet: ${esc(ext.him.name)}.` : ''}${when(ext.him)}${ext.him?.error ? ` ⚠️ ${esc(ext.him.error)}` : ''}</p>
      <label class="block">Felles Google-kalender (hemmelig iCal-adresse)
        <input data-calset="icsUrl" type="url" value="${esc(s.icsUrl || '')}" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autocomplete="off"></label>
      <p class="muted small">${ext.google?.events ? `${ext.google.events.length} avtaler hentet.` : ''}${when(ext.google)}${ext.google?.error ? ` ⚠️ ${esc(ext.google.error)}` : ''}</p>
      <details class="help"><summary>Slik finner du adressen</summary>
        <ol class="small">
          <li>Åpne Google Kalender på PC (calendar.google.com).</li>
          <li>I lista til venstre: hold musa over den felles kalenderen, trykk ⋮ og velg «Innstillinger og deling».</li>
          <li>Rull ned til «Integrer kalenderen» og kopier «Hemmelig adresse i iCal-format».</li>
          <li>Lim den inn her. Appen viser avtalene, men endrer ingenting i Google.</li>
        </ol>
        <p class="muted small">Adressen gir lesetilgang til kalenderen, så ikke del den med andre.</p>
      </details>
      <button class="wide" data-act="cal-refresh">Hent på nytt nå</button>
    </section>
    ${feedCard(s)}`;
  }

  // Lenke som Outlook/Google/iPhone kan abonnere på (Edge Function «kalender-feed»).
  function feedCard(s) {
    const api = ctx.api();
    if (!api) return '';
    const link = s.feedToken ? `${api.url}/functions/v1/kalender-feed/${s.feedToken}.ics` : '';
    return `<section class="card">
      <h3>Se avtalene i Outlook</h3>
      <p class="muted small">Appens egne avtaler og tømmedagene som en kalender dere kan abonnere på i Outlook (eller Google/iPhone). Den oppdateres av seg selv, men Outlook henter nytt bare noen ganger i døgnet.</p>
      ${link ? `<input class="feed-link" readonly value="${esc(link)}" aria-label="Kalenderlenke">
        <button class="primary wide" data-act="cal-feed-copy">Kopier lenken</button>
        <details class="help"><summary>Slik legger du den til i Outlook</summary>
          <ol class="small">
            <li>Åpne Outlook på nettet (outlook.office.com) og gå til Kalender.</li>
            <li>Trykk «Legg til kalender» og velg «Abonner fra nettet» (Subscribe from web).</li>
            <li>Lim inn lenken, gi den navnet «Hjemme» og trykk Importer.</li>
          </ol>
          <p class="muted small">Får du ikke lov, har jobben slått av kalenderabonnement. Lenken virker også i Google Kalender («Andre kalendere → + → Fra URL») og på iPhone.</p>
        </details>
        <button class="wide danger-soft" data-act="cal-feed-new">Lag ny lenke (den gamle slutter å virke)</button>`
      : '<button class="primary wide" data-act="cal-feed-new">Lag kalenderlenke</button>'}
    </section>`;
  }

  // ---------- hendelser (returnerer true hvis håndtert) ----------
  async function onClick(t) {
    const act = t.dataset.act;
    if (!act?.startsWith('cal-')) return false;
    if (act === 'cal-mode') { cal.mode = t.dataset.mode; cal.edit = null; }
    else if (act === 'cal-week') cal.wk = shiftWeek(cal.wk, +t.dataset.delta);
    else if (act === 'cal-today') jumpTo(today());
    else if (act === 'cal-month') {
      const d = new Date(cal.month.y, cal.month.m + +t.dataset.delta, 1);
      cal.month = { y: d.getFullYear(), m: d.getMonth() }; cal.sel = null;
    } else if (act === 'cal-sel') cal.sel = t.dataset.date;
    else if (act === 'cal-new') cal.edit = { id: 'ny', date: t.dataset.date };
    else if (act === 'cal-open') cal.edit = { id: t.dataset.id, date: t.dataset.date };
    else if (act === 'cal-cancel') cal.edit = null;
    else if (act === 'cal-refresh') { t.textContent = 'Henter …'; await refreshExternal(true); }
    else if (act === 'cal-feed-new') {
      const s = await settings();
      if (s.feedToken && !t.dataset.armed) { t.dataset.armed = '1'; t.textContent = 'Trykk igjen for å lage ny lenke'; return true; }
      await ctx.db().put('settings', { ...s, feedToken: crypto.randomUUID() });
    } else if (act === 'cal-feed-copy') {
      const inp = document.querySelector('.feed-link');
      try { await navigator.clipboard.writeText(inp.value); t.textContent = '✓ Kopiert'; }
      catch { inp.select(); t.textContent = 'Merk og kopier lenken over'; }
      return true;
    }
    else if (act === 'cal-del') {
      const ev = await ctx.db().get('calendar', t.dataset.id);
      if (!ev || !canEdit(ev, ctx.me())) return true;
      // To trykk i stedet for confirm(), som ikke virker overalt.
      if (!t.dataset.armed) { t.dataset.armed = '1'; t.textContent = 'Trykk igjen for å slette'; return true; }
      await ctx.db().remove('calendar', ev.id); cal.edit = null;
    }
    // Fra forsidekortet: gå til Kalender-fanen (hashchange tegner siden på nytt).
    if (location.hash !== '#kalender' && !['cal-refresh', 'cal-feed-new'].includes(act)) location.hash = 'kalender';
    else ctx.render();
    if (['cal-new', 'cal-open', 'cal-cancel'].includes(act)) scrollTo(0, 0);
    return true;
  }

  async function onChange(t) {
    if (!t.dataset.calset) return false;
    const s = await settings();
    await ctx.db().put('settings', { ...s, [t.dataset.calset]: t.value.trim() });
    await refreshExternal(true);
    ctx.render();
    return true;
  }

  async function onSubmit(form) {
    if (form.id !== 'cal-form') return false;
    await save(form);
    return true;
  }

  return { view, homeCard, settingsCard, onClick, onChange, onSubmit, refreshExternal };
}
