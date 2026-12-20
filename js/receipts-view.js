// Kvitteringer: skjermene (liste, ny kvittering med kamera, detaljer og eksport).
// app.js kaller setupReceipts(ctx) én gang og bruker funksjonene som returneres.
// Bare voksne ser kvitteringene; det håndheves også i databasen (supabase/05-kvitteringer.sql).
import {
  RECEIPT_CATEGORIES, PAYMENTS, categoryName, paymentName, fmtDate, fmtKr, claimDeadline, warrantyUntil, returnUntil,
  filterReceipts, receiptYears, searchText, applyReading, toCsv, toJson, forWhomName, photoFileName, makeZip, ZIP_README, MONTHS,
} from './receipts.js';
import { findReceipt, outputSize, warp, scaleCorners } from './crop.js';

const COL = 'receipts';
const MAX_PARTS = 4;   // lange kvitteringer kan tas i opptil fire deler
const IMG_MAX = 2000;  // px på lengste side: små skrifttyper må kunne leses senere
const SRC_MAX = 3200;  // originalen skaleres hit før beskjæring (nok for skarp tekst, sparer minne)
const FIND_MAX = 400;  // kvitteringen letes etter i en liten kopi (raskt)

// ctx: { db(), api(), me(), household(), hhId(), esc, render(), toast(msg), toBase64(blob), newId() }
export function setupReceipts(ctx) {
  const { esc } = ctx;
  // pick: null = vanlig visning, Set = velger enkeltkvitteringer til eksport
  // parts: ferdig beskårne deler [{ blob, url }]. crop: bildet som justeres nå. queue: bilder som venter på beskjæring.
  const st = { sel: null, q: '', year: '', month: '', cat: '', parts: [], busy: '', pick: null, crop: null, queue: [] };
  let cropSrc = null;    // ImageData for bildet som beskjæres (holdes utenfor st, det er stort)
  let dragK = null;      // hjørnet som dras nå
  const isChild = () => ctx.me()?.role === 'child';
  const today = () => new Date().toISOString().slice(0, 10);
  // { medlem-id: navn } fra husstanden (samme navn som i matplanen og kalenderen).
  const people = async () => Object.fromEntries(((await ctx.household())?.members || []).map((m) => [m.id, m.name]));
  let nm = {};           // people() for siste tegning av lista

  // ---------- liste ----------
  async function view() {
    if (isChild()) return '<p class="hint">Kvitteringene er bare for de voksne.</p>';
    if (!ctx.api()) return '<p class="hint">Kvitteringer trenger innlogging (Supabase), fordi bildene lagres og leses på serveren.</p>';
    if (st.crop) return viewCrop();
    if (st.sel) return viewOne();
    const all = await ctx.db().list(COL);
    nm = await people();
    const list = filterReceipts(all, { q: '', year: st.year, month: st.month, category: st.cat });
    const nPick = st.pick?.size || 0;
    const years = receiptYears(all);
    const n = st.parts.length;
    return `
      <section class="card">
        <h3>Ny kvittering</h3>
        <p class="muted small">Legg kvitteringen på et mørkt bord og ta bildet rett ovenfra. Lang kvittering? Ta den i flere deler.</p>
        <label class="primary wide file-btn">📷 ${n ? 'Ta neste del' : 'Ta bilde av kvittering'}<input type="file" id="rc-cam" accept="image/*" capture="environment" hidden></label>
        <label class="wide file-btn">Velg fra galleriet<input type="file" id="rc-file" accept="image/*" multiple hidden></label>
        ${n ? `<div class="rc-parts">${st.parts.map((p, i) => `<img src="${p.url}" alt="Del ${i + 1}">`).join('')}</div>
          <p class="small">${n} ${n === 1 ? 'del' : 'deler'} klar. ${n < MAX_PARTS ? 'Ta en del til, eller lagre.' : ''}</p>
          <div class="two"><button class="primary" data-act="rc-save" ${st.busy ? 'disabled' : ''}>Lagre og les</button>
          <button data-act="rc-cancel" ${st.busy ? 'disabled' : ''}>Avbryt</button></div>` : ''}
        <p class="small" id="rc-status" role="status">${esc(st.busy)}</p>
      </section>
      <input type="search" id="rc-q" placeholder="Søk i butikk, varer, tagger, beløp …" value="${esc(st.q)}" autocomplete="off">
      <div class="two rc-filter">
        <select id="rc-year" aria-label="År"><option value="">Alle år</option>${years.map((y) => `<option ${y === st.year ? 'selected' : ''}>${y}</option>`).join('')}</select>
        <select id="rc-month" aria-label="Måned" ${st.year ? '' : 'disabled'}><option value="">${st.year ? 'Hele året' : 'Velg år først'}</option>${MONTHS.map((m, i) => {
          const v = String(i + 1).padStart(2, '0');
          return `<option value="${v}" ${v === st.month ? 'selected' : ''}>${m.charAt(0).toUpperCase() + m.slice(1)}</option>`;
        }).join('')}</select>
      </div>
      <div class="rc-filter">
        <select id="rc-cat" aria-label="Kategori"><option value="">Alle kategorier</option>${RECEIPT_CATEGORIES.map((c) =>
          `<option value="${c.id}" ${c.id === st.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      </div>
      <p class="muted small" id="rc-count"></p>
      ${list.length ? `<ul class="rc-list">${list.map(row).join('')}</ul>`
        : `<p class="hint">${all.length ? 'Ingen kvitteringer passer.' : 'Ingen kvitteringer ennå. Ta bilde av den første!'}</p>`}
      ${all.length ? `<section class="card">
        <h3>Eksport til regnskap</h3>
        <p class="muted small">${st.pick ? (nPick ? (nPick === 1 ? 'Gjelder kvitteringen du har krysset av.' : `Gjelder de ${nPick} kvitteringene du har krysset av.`) : 'Trykk på kvitteringene du vil ha med.')
          : 'Gjelder kvitteringene som vises over (år, måned, kategori og søk).'} ZIP-fila har CSV (én rad per vare, åpnes i Excel),
          JSON og selve bildene. Gi hele ZIP-fila til Claude sammen med bankutskriften, så slipper den å hente noe fra nettet.</p>
        ${st.pick ? `<div class="two"><button data-act="rc-pick-all">Velg alle som vises</button><button data-act="rc-pick-off">Avslutt valg</button></div>`
          : '<button class="wide" data-act="rc-pick-on">Velg enkeltkvitteringer …</button>'}
        <button class="primary wide" data-act="rc-export" data-fmt="zip" ${st.busy || (st.pick && !nPick) ? 'disabled' : ''}>Last ned ZIP (CSV + bilder)${st.pick ? ` – ${nPick} valgt` : ''}</button>
        <div class="two"><button data-act="rc-export" data-fmt="csv">Bare CSV</button><button data-act="rc-export" data-fmt="json">Bare JSON</button></div>
        <p class="small" role="status">${esc(st.exportBusy || '')}</p>
      </section>` : ''}`;
  }

  function row(r) {
    const claim = claimDeadline(r);
    const active = claim && claim.until >= today();
    const picked = st.pick?.has(r.id);
    return `<li class="card rc-row ${st.pick ? 'picking' : ''} ${picked ? 'picked' : ''}" data-act="${st.pick ? 'rc-pick' : 'rc-open'}" data-id="${esc(r.id)}" data-text="${esc(searchText(r, nm))}" data-total="${+r.total || 0}">
      ${st.pick ? `<span class="rc-check" aria-hidden="true">${picked ? '✓' : ''}</span>` : ''}
      ${r.photos?.[0] ? `<img data-photo="${esc(r.photos[0])}" alt="">` : '<span class="rc-noimg">🧾</span>'}
      <div class="rc-main">
        <b>${esc(r.store || (r.status === 'leser' ? 'Leser …' : 'Ukjent butikk'))}</b>
        <span class="muted small">${esc(fmtDate(r.date))}${r.summary ? ' · ' + esc(r.summary) : ''}</span>
        <span class="tags"><span class="tag">${esc(categoryName(r.category))}</span>
          ${r.forWhom ? `<span class="tag">${esc(forWhomName(r, nm))}</span>` : ''}
          ${r.work ? '<span class="tag rc-work">Jobb</span>' : ''}
          ${active ? `<span class="tag rc-claim">Reklamasjon til ${esc(fmtDate(claim.until))}</span>` : ''}
          ${r.status === 'feil' ? '<span class="tag rc-err">Ikke lest</span>' : ''}</span>
      </div>
      <b class="rc-sum">${esc(fmtKr(r.total))}</b>
    </li>`;
  }

  // Søk filtrerer lista mens man skriver, uten å tegne siden på nytt (så tastaturet blir stående).
  function applySearch() {
    const words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0, sum = 0;
    document.querySelectorAll('.rc-row').forEach((li) => {
      const show = words.every((w) => li.dataset.text.includes(w));
      li.hidden = !show;
      if (show) { n++; sum += +li.dataset.total; }
    });
    const c = document.getElementById('rc-count');
    if (c) c.textContent = n ? `${n} ${n === 1 ? 'kvittering' : 'kvitteringer'} · ${fmtKr(sum)}` : '';
  }
  document.addEventListener('input', (e) => {
    if (e.target.id === 'rc-q') { st.q = e.target.value; applySearch(); }
  });

  // ---------- én kvittering ----------
  async function viewOne() {
    const r = await ctx.db().get(COL, st.sel);
    if (!r) { st.sel = null; return view(); }
    const claim = claimDeadline(r), warr = warrantyUntil(r), ret = returnUntil(r);
    const opt = (list, cur) => list.map((x) => `<option value="${x.id}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
    const itemsSum = (r.items || []).reduce((a, i) => a + (+i.amount || 0), 0);
    const hh = await ctx.household();
    const who = [{ id: '', name: '– ikke valgt –' }, ...(hh?.members || []).map((m) => ({ id: m.id, name: m.name })), { id: 'felles', name: 'Felles' }];
    const savedBy = r.createdByName || (r.createdBy && r.createdBy === ctx.me()?.userId ? ctx.me()?.name : '');
    return `
      <button class="link" data-act="rc-back">‹ Alle kvitteringer</button>
      <div class="rc-photos">${(r.photos || []).map((p) => `<img data-photo="${esc(p)}" data-act="rc-zoom" alt="Kvittering">`).join('')}</div>
      ${r.status === 'leser' ? '<p class="small">Leser kvitteringen …</p>' : ''}
      ${r.status === 'feil' ? `<p class="error">Ble ikke lest: ${esc(r.readError || 'ukjent feil')}</p>` : ''}
      <section class="card rc-dates">
        ${claim ? `<p>🛡️ Reklamasjon til <b>${esc(fmtDate(claim.until))}</b> <span class="muted small">(${claim.years} år)</span></p>` : ''}
        ${warr ? `<p>📄 Garanti til <b>${esc(fmtDate(warr))}</b></p>` : ''}
        ${ret ? `<p>↩️ Bytterett til <b>${esc(fmtDate(ret))}</b></p>` : ''}
        ${!claim && !warr && !ret ? '<p class="muted small">Ingen frister å følge med på (forbruksvarer).</p>' : ''}
      </section>
      <form id="rc-form" class="card recipe-form">
        <label>Butikk <input name="store" value="${esc(r.store || '')}"></label>
        <div class="two">
          <label>Dato <input type="date" name="date" value="${esc(r.date || '')}"></label>
          <label>Totalt (kr) <input name="total" inputmode="decimal" value="${r.total ?? ''}"></label>
        </div>
        <div class="two">
          <label>Betaling <select name="payment">${opt(PAYMENTS, r.payment || 'ukjent')}</select></label>
          <label>Kort (siste 4) <input name="cardLast4" inputmode="numeric" maxlength="4" value="${esc(r.cardLast4 || '')}"></label>
        </div>
        <div class="two">
          <label>Kategori <select name="category">${opt(RECEIPT_CATEGORIES, r.category || 'annet')}</select></label>
          <label>Gjelder <select name="forWhom">${opt(who, r.forWhom || '')}</select></label>
        </div>
        <label class="radio"><input type="checkbox" name="work" ${r.work ? 'checked' : ''}> Jobb / refunderes (holdes utenfor privatregnskapet)</label>
        <label>Tagger (komma mellom) <input name="tags" value="${esc((r.tags || []).join(', '))}" placeholder="f.eks. jul, hytta, garanti"></label>
        <div class="two">
          <label>Garanti (mnd) <input name="warrantyMonths" inputmode="numeric" value="${r.warrantyMonths ?? ''}"></label>
          <label>Bytterett (dager) <input name="returnDays" inputmode="numeric" value="${r.returnDays ?? ''}"></label>
        </div>
        <label>Notat <textarea name="note" rows="2" placeholder="f.eks. serienummer, hvem det var til">${esc(r.note || '')}</textarea></label>
        ${(r.items || []).length ? `<h4>Varer</h4><ul class="rc-items">${r.items.map((i, k) => `<li>
          <span>${esc(i.name)}${i.qty && i.qty !== 1 ? ` <span class="muted small">× ${esc(String(i.qty).replace('.', ','))}</span>` : ''}</span>
          <b>${esc(fmtKr(i.amount))}</b>
          <select name="itemCat" data-k="${k}" aria-label="Kategori for ${esc(i.name)}">${opt(RECEIPT_CATEGORIES, i.category)}</select>
          <select name="itemLife" data-k="${k}" aria-label="Varighet">${opt([{ id: 'forbruk', name: 'Forbruk' }, { id: 'vanlig', name: 'Varig (2 år)' }, { id: 'lang', name: 'Lang levetid (5 år)' }], i.lifespan)}</select>
        </li>`).join('')}</ul>
        ${r.total != null && Math.abs(itemsSum - r.total) >= 0.01 ? `<p class="muted small">Varene summerer til ${esc(fmtKr(itemsSum))}. Differansen (rabatt, pant, avrunding) føres på hovedkategorien i eksporten.</p>` : ''}` : ''}
        ${savedBy ? `<p class="muted small">Lagret av ${esc(savedBy)}${r.createdAt ? ' ' + esc(fmtDate(new Date(r.createdAt).toISOString().slice(0, 10))) : ''}</p>` : ''}
        <button class="primary wide">Lagre</button>
        <p class="error" role="alert"></p>
      </form>
      <button class="wide" data-act="rc-reread" ${st.busy ? 'disabled' : ''}>Les kvitteringen på nytt</button>
      <p class="small" role="status">${esc(st.busy)}</p>
      <button class="wide danger" data-act="rc-del" data-id="${esc(r.id)}">Slett kvittering</button>`;
  }

  // ---------- lagre og lese ----------
  // Bildene lastes opp først. Da er kvitteringen trygg selv om lesingen feiler (kan leses på nytt senere).
  async function save() {
    const files = st.parts;
    if (!files.length) return;
    const api = ctx.api();
    if (!navigator.onLine) { st.busy = 'Du er uten nett. Kvitteringen må lastes opp når du har nett.'; return ctx.render(); }
    st.busy = 'Laster opp …'; ctx.render();
    const id = ctx.newId();
    let rec;
    try {
      const blobs = files.map((p) => p.blob);
      const photos = await Promise.all(blobs.map(async (blob, i) => {
        const path = await api.uploadImage(`${ctx.hhId()}/kvitteringer/${id}-${i}.jpg`, blob);
        try { (await caches.open('husapp-bilder')).put(new Request(`/_bilder/${path}`), new Response(blob, { headers: { 'Content-Type': 'image/jpeg' } })); } catch {}
        return path;
      }));
      rec = await ctx.db().put(COL, {
        id, photos, status: 'leser', store: '', date: today(), total: null, items: [], category: 'annet', tags: [],
        createdBy: ctx.me()?.userId, createdByName: ctx.me()?.name || null, createdAt: Date.now(),
      });
      clearParts();
    } catch (e) {
      st.busy = 'Klarte ikke å laste opp: ' + e.message; return ctx.render();
    }
    st.busy = 'Leser kvitteringen … (tar gjerne 20–60 sekunder)'; ctx.render();
    await read(rec);
  }

  // Bildet fra cachen på telefonen, ellers fra Supabase.
  async function photoBlob(p) {
    let blob = null;
    try { blob = await (await caches.open('husapp-bilder')).match(new Request(`/_bilder/${p}`)).then((x) => x?.blob()); } catch {}
    return blob || ctx.api().downloadImage(p);
  }

  async function read(rec) {
    try {
      const images = await Promise.all(rec.photos.map(async (p) => ({ media_type: 'image/jpeg', data: await ctx.toBase64(await photoBlob(p)) })));
      const x = await ctx.api().readReceipt(images);
      const cur = (await ctx.db().get(COL, rec.id)) || rec;
      await ctx.db().put(COL, applyReading(cur, x));
      st.busy = '';
      st.sel = rec.id; // vis resultatet så det kan sjekkes
    } catch (e) {
      const cur = (await ctx.db().get(COL, rec.id)) || rec;
      await ctx.db().put(COL, { ...cur, status: 'feil', readError: e.message });
      st.busy = 'Bildet er lagret, men ble ikke lest: ' + e.message;
    }
    ctx.render(); scrollTo(0, 0);
  }

  async function saveForm(form) {
    const fd = new FormData(form);
    const r = await ctx.db().get(COL, st.sel);
    const items = (r.items || []).map((i, k) => ({
      ...i,
      category: form.querySelector(`select[name=itemCat][data-k="${k}"]`)?.value || i.category,
      lifespan: form.querySelector(`select[name=itemLife][data-k="${k}"]`)?.value || i.lifespan,
    }));
    const num = (v) => { const s = String(v || '').replace(/\s/g, '').replace(',', '.'); return s === '' || Number.isNaN(+s) ? null : +s; };
    await ctx.db().put(COL, {
      ...r, items,
      store: fd.get('store').trim(), date: fd.get('date') || null, total: num(fd.get('total')),
      payment: fd.get('payment'), cardLast4: fd.get('cardLast4').trim() || null, category: fd.get('category'),
      tags: [...new Set(fd.get('tags').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))],
      warrantyMonths: num(fd.get('warrantyMonths')), returnDays: num(fd.get('returnDays')),
      forWhom: fd.get('forWhom') || null, work: fd.get('work') === 'on',
      note: fd.get('note').trim(), status: r.status === 'leser' ? 'lest' : r.status, edited: true,
    });
    ctx.toast('Kvitteringen er lagret');
    st.sel = null; ctx.render();
  }

  // ---------- beskjæring ----------
  // Hvert nytt bilde vises med en foreslått ramme. Hjørnene kan dras før bildet rettes opp og legges til.
  function clearParts() { st.parts.forEach((p) => URL.revokeObjectURL(p.url)); st.parts = []; }

  async function nextCrop() {
    const file = st.queue.shift();
    if (!file) { ctx.render(); return; }
    st.busy = 'Finner kvitteringen i bildet …'; ctx.render();
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, SRC_MAX / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
      const big = canvas(w, h); big.getContext('2d').drawImage(bmp, 0, 0, w, h);
      cropSrc = big.getContext('2d').getImageData(0, 0, w, h);
      const ks = Math.min(1, FIND_MAX / Math.max(w, h));
      const sw = Math.round(w * ks), sh = Math.round(h * ks);
      const small = canvas(sw, sh); small.getContext('2d').drawImage(big, 0, 0, sw, sh);
      const { corners, found } = findReceipt(small.getContext('2d').getImageData(0, 0, sw, sh).data, sw, sh);
      const blob = await new Promise((res) => big.toBlob(res, 'image/jpeg', 0.85));
      st.crop = { w, h, url: URL.createObjectURL(blob), found, corners: scaleCorners(corners, 1 / ks).map((c) => ({ x: Math.min(w, c.x), y: Math.min(h, c.y) })) };
      st.busy = '';
    } catch (e) {
      st.busy = 'Klarte ikke å åpne bildet: ' + e.message;
    }
    ctx.render(); scrollTo(0, 0);
  }
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

  async function finishCrop(corners) {
    const c = st.crop;
    st.busy = 'Retter opp bildet …'; setCropStatus();
    await new Promise((r) => setTimeout(r, 20)); // la teksten vises før det tunge arbeidet
    const { w, h } = outputSize(corners, IMG_MAX);
    const out = canvas(w, h);
    out.getContext('2d').putImageData(new ImageData(warp(cropSrc.data, c.w, c.h, corners, w, h), w, h), 0, 0);
    const blob = await new Promise((res) => out.toBlob(res, 'image/jpeg', 0.85));
    st.parts.push({ blob, url: URL.createObjectURL(blob) });
    URL.revokeObjectURL(c.url); st.crop = null; cropSrc = null; st.busy = '';
    nextCrop();
  }
  const setCropStatus = () => { const el = document.getElementById('rc-crop-status'); if (el) el.textContent = st.busy; };

  function viewCrop() {
    const { w, h, url, corners, found } = st.crop;
    const r = Math.max(w, h) * 0.025;
    return `<section class="card rc-crop">
      <h3>Juster rammen</h3>
      <p class="muted small">${found ? 'Dra i hjørnene hvis rammen ikke treffer kanten av kvitteringen.'
        : 'Fant ikke kvitteringen automatisk. Dra de fire hjørnene ut til kantene av kvitteringen.'}${st.queue.length ? ` (${st.queue.length} bilde${st.queue.length === 1 ? '' : 'r'} til etter dette)` : ''}</p>
      <svg id="rc-crop" viewBox="0 0 ${w} ${h}" style="aspect-ratio:${w}/${h}">
        <image href="${url}" width="${w}" height="${h}"/>
        <path class="rc-shade" fill-rule="evenodd" d="${shadePath(corners, w, h)}"/>
        <polygon class="rc-frame" points="${corners.map((c) => `${c.x},${c.y}`).join(' ')}" style="stroke-width:${r / 4}"/>
        ${corners.map((c, k) => `<circle class="rc-handle" data-k="${k}" cx="${c.x}" cy="${c.y}" r="${r}" style="stroke-width:${r / 4}"/>`).join('')}
      </svg>
      <p class="small" id="rc-crop-status" role="status">${esc(st.busy)}</p>
      <div class="two"><button class="primary" data-act="rc-crop-ok">Bruk rammen</button><button data-act="rc-crop-full">Bruk hele bildet</button></div>
      <button class="wide danger-soft" data-act="rc-crop-cancel">Forkast bildet</button>
    </section>`;
  }
  const shadePath = (c, w, h) => `M0 0H${w}V${h}H0Z M${c.map((p) => `${p.x} ${p.y}`).join(' L')}Z`;

  // Dra hjørner (mus og finger). Nærmeste hjørne tas, så man ikke må treffe sirkelen nøyaktig.
  function svgPoint(svg, e) {
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return { x: Math.max(0, Math.min(st.crop.w, pt.x)), y: Math.max(0, Math.min(st.crop.h, pt.y)) };
  }
  document.addEventListener('pointerdown', (e) => {
    const svg = e.target.closest?.('#rc-crop');
    if (!svg || !st.crop) return;
    const p = svgPoint(svg, e);
    const d = st.crop.corners.map((c) => Math.hypot(c.x - p.x, c.y - p.y));
    const k = d.indexOf(Math.min(...d));
    if (d[k] > Math.max(st.crop.w, st.crop.h) * 0.2) return;
    dragK = k; svg.setPointerCapture(e.pointerId); e.preventDefault();
    moveCorner(svg, p);
  });
  document.addEventListener('pointermove', (e) => {
    if (dragK === null || !st.crop) return;
    const svg = document.getElementById('rc-crop');
    if (svg) moveCorner(svg, svgPoint(svg, e));
  });
  const endDrag = () => { dragK = null; };
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
  function moveCorner(svg, p) {
    const c = st.crop.corners;
    c[dragK] = p;
    svg.querySelector('.rc-frame').setAttribute('points', c.map((q) => `${q.x},${q.y}`).join(' '));
    svg.querySelector('.rc-shade').setAttribute('d', shadePath(c, st.crop.w, st.crop.h));
    const h = svg.querySelector(`.rc-handle[data-k="${dragK}"]`);
    h.setAttribute('cx', p.x); h.setAttribute('cy', p.y);
  }

  // ---------- eksport ----------
  const setStatus = () => { const el = document.querySelector('[data-fmt=zip] ~ p[role=status]'); if (el) el.textContent = st.exportBusy || ''; };
  async function exportFile(fmt) {
    const all = await ctx.db().list(COL);
    const list = st.pick ? filterReceipts(all.filter((r) => st.pick.has(r.id)))
      : filterReceipts(all, { q: st.q, year: st.year, month: st.month, category: st.cat });
    if (!list.length) return ctx.toast('Ingen kvitteringer å eksportere');
    const name = st.pick ? `kvitteringer-utvalg-${list.length}-${today()}.${fmt}`
      : `kvitteringer-${st.year || 'alle'}${st.year && st.month ? '-' + st.month : ''}${st.cat ? '-' + st.cat : ''}-${today()}.${fmt}`;
    const who = await people();
    let file;
    if (fmt === 'zip') {
      // Bildene hentes ett og ett (fra cachen hvis mulig) og legges i mappa bilder/ i ZIP-en.
      const names = {}, files = [];
      const photos = list.flatMap((r) => (r.photos || []).map((p, i) => ({ p, name: photoFileName(r, i) })));
      const missing = [];
      for (const [k, x] of photos.entries()) {
        st.exportBusy = `Henter bilde ${k + 1} av ${photos.length} …`; setStatus();
        try { files.push({ name: x.name, data: new Uint8Array(await (await photoBlob(x.p)).arrayBuffer()) }); names[x.p] = x.name; }
        catch { missing.push(x.name); }
      }
      const enc = new TextEncoder();
      files.unshift(
        { name: 'LES-MEG.txt', data: enc.encode(ZIP_README + (missing.length ? `\nDisse bildene kunne ikke hentes: ${missing.join(', ')}\n` : '')) },
        { name: 'kvitteringer.csv', data: enc.encode(toCsv(list, names, who)) },
        { name: 'kvitteringer.json', data: enc.encode(toJson(list, names, who)) },
      );
      file = new File([makeZip(files)], name, { type: 'application/zip' });
      st.exportBusy = missing.length ? `${missing.length} bilder kunne ikke hentes (står i LES-MEG.txt).` : ''; setStatus();
    } else {
      const text = fmt === 'csv' ? toCsv(list, {}, who) : toJson(list, {}, who);
      file = new File([text], name, { type: fmt === 'csv' ? 'text/csv' : 'application/json' });
    }
    // På mobil: del-menyen (lagre i Filer, send på e-post …). På PC: vanlig nedlasting.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  // ---------- hendelser (returnerer true hvis hendelsen er håndtert her) ----------
  async function onClick(t) {
    const act = t.dataset.act;
    if (!act?.startsWith('rc-')) return false;
    if (act === 'rc-open') { st.sel = t.dataset.id; st.busy = ''; ctx.render(); scrollTo(0, 0); }
    if (act === 'rc-back') { st.sel = null; st.busy = ''; ctx.render(); }
    if (act === 'rc-cancel') { clearParts(); st.busy = ''; ctx.render(); }
    if (act === 'rc-crop-ok') await finishCrop(st.crop.corners);
    if (act === 'rc-crop-full') { const { w, h } = st.crop; await finishCrop([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]); }
    if (act === 'rc-crop-cancel') { URL.revokeObjectURL(st.crop.url); st.crop = null; cropSrc = null; nextCrop(); }
    if (act === 'rc-save') await save();
    if (act === 'rc-pick-on') { st.pick = new Set(); ctx.render(); }
    if (act === 'rc-pick-off') { st.pick = null; ctx.render(); }
    if (act === 'rc-pick') { st.pick.has(t.dataset.id) ? st.pick.delete(t.dataset.id) : st.pick.add(t.dataset.id); ctx.render(); }
    if (act === 'rc-pick-all') { document.querySelectorAll('.rc-row:not([hidden])').forEach((li) => st.pick.add(li.dataset.id)); ctx.render(); }
    if (act === 'rc-zoom') t.classList.toggle('zoom');
    if (act === 'rc-export') await exportFile(t.dataset.fmt);
    if (act === 'rc-reread') {
      const r = await ctx.db().get(COL, st.sel);
      st.busy = 'Leser kvitteringen … (tar gjerne 20–60 sekunder)'; ctx.render();
      await read(r);
    }
    if (act === 'rc-del') {
      // To trykk i stedet for confirm(), som ikke virker overalt.
      if (!t.dataset.armed) { t.dataset.armed = '1'; t.textContent = 'Trykk igjen for å slette kvitteringen og bildet'; return true; }
      const r = await ctx.db().get(COL, t.dataset.id);
      await ctx.db().remove(COL, t.dataset.id);
      ctx.api().deleteImages(r?.photos || []).catch(() => {});
      st.sel = null; ctx.render();
    }
    return true;
  }

  async function onChange(t) {
    if ((t.id === 'rc-cam' || t.id === 'rc-file') && t.files.length) {
      st.queue = [...t.files].slice(0, MAX_PARTS - st.parts.length); st.busy = ''; t.value = '';
      nextCrop(); return true;
    }
    if (t.id === 'rc-year') { st.year = t.value; if (!t.value) st.month = ''; ctx.render(); return true; }
    if (t.id === 'rc-month') { st.month = t.value; ctx.render(); return true; }
    if (t.id === 'rc-cat') { st.cat = t.value; ctx.render(); return true; }
    if (t.id === 'rc-q') return true;
    return !!t.closest?.('#rc-form');
  }

  async function onSubmit(form) {
    if (form.id !== 'rc-form') return false;
    await saveForm(form);
    return true;
  }

  return { view, onClick, onChange, onSubmit, afterRender: () => document.getElementById('rc-count') && applySearch() };
}
