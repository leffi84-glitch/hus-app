// 3D-modell av huset på forsiden. Bygd med CSS 3D (ingen biblioteker), så den er lett på mobil
// og virker uten nett. Dra sidelengs for å snu modellen (med mus også opp/ned for å vippe).
import { PLACES } from './house-data.js';
import { indexStatus, roomInfo, carInfo, placeSummary, lastUpdated, fmtTemp, visibleDevices, roomRects, outerEdges } from './house.js';
import { getStatus } from './house-status.js';

const WALL = 1.1;   // veggehøyde i meter (lave vegger, som et dukkehus)
const INSET = 0.05; // trekker veggene litt inn så naborom ikke får vegger i samme plan
const CAR = { w: 1.9, d: 4.6, h: 1.3 };

export function setupHouse(ctx) {
  const esc = ctx.esc;
  const view = { place: localStorage.getItem('husapp:_hus_sted') || 'hjem', floor: {}, sel: null, rz: -30, rx: 55 };
  let drag = null;

  const role = () => ctx.me()?.role || 'adult';
  let childName = '';
  // Barnerommet får barnets navn fra husstanden (navnet står ikke i koden).
  const roomName = (r) => (r.child && childName ? `${childName}s rom` : r.name);
  const place = () => PLACES.find((p) => p.id === view.place) || PLACES[0];

  // fi = etasje: modellen tilpasses rommene i etasjen (+ elbilen på bakkeplan). Uten fi: alt, også hagen.
  function bounds(p, fi) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y, w, d) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + d); };
    p.floors.forEach((f, i) => {
      if (fi !== undefined && i !== fi) return;
      for (const r of f.rooms) for (const q of roomRects(r)) add(q.x, q.y, q.w, q.d);
      if (fi === undefined) for (const o of f.outside || []) add(o.x, o.y, o.w, o.d);
    });
    if (p.car && !fi) add(p.car.x, p.car.y, CAR.w + 1, CAR.d);
    return { x0, y0, x1, y1 };
  }

  // Lager alle flatene. m = piksler per meter, (cx, cy) = midten av tegningen.
  function scene(p, rows, m) {
    const fi = Math.min(view.floor[p.id] || 0, p.floors.length - 1);
    const fit = bounds(p, fi), b = bounds(p);
    const cx = (fit.x0 + fit.x1) / 2, cy = (fit.y0 + fit.y1) / 2;
    const X = (x) => ((x - cx) * m).toFixed(1), Y = (y) => ((y - cy) * m).toFixed(1), L = (v) => (v * m).toFixed(1);
    const at = (x, y, z) => `translate3d(${X(x)}px,${Y(y)}px,${L(z)}px)`;
    const box = (cls, x, y, w, d, extra = '') => `<div class="${cls}" ${extra} style="width:${L(w)}px;height:${L(d)}px;transform:${at(x, y, 0)}"></div>`;
    // Stående flate langs x (fra (x,y)) eller langs y.
    const wallX = (cls, x, y, len, h, z = 0, extra = '') => `<div class="${cls}" ${extra} style="width:${L(len)}px;height:${L(h)}px;transform:${at(x, y, z)} rotateX(90deg)"></div>`;
    const wallY = (cls, x, y, len, h, z = 0, extra = '') => `<div class="${cls}" ${extra} style="width:${L(len)}px;height:${L(h)}px;transform:${at(x, y, z)} rotateZ(90deg) rotateX(90deg)"></div>`;
    const label = (x, y, z, html, cls = '') => `<div class="h-label ${cls}" style="transform:${at(x, y, z)} rotateZ(calc(var(--rz) * -1)) rotateX(calc(var(--rx) * -1)) translate(-50%,-100%)">${html}</div>`;

    const find = indexStatus(rows);
    const out = [];
    const pad = 0.8;
    out.push(`<div class="h-ground" style="width:${L(b.x1 - b.x0 + 2 * pad)}px;height:${L(b.y1 - b.y0 + 2 * pad)}px;transform:${at(b.x0 - pad, b.y0 - pad, 0)} translateZ(-1px)"></div>`);

    // Utendørs (bare på bakkeplan): belegg, terrasse og bod.
    if (fi === 0) for (const o of p.floors[0].outside || []) {
      if (o.kind === 'shed') {
        const top = box('h-shed roof', o.x, o.y, o.w, o.d);
        out.push(top.replace('translate3d', `translateZ(${L(o.h)}px) translate3d`));
        out.push(wallX('h-shed', o.x, o.y, o.w, o.h), wallX('h-shed', o.x, o.y + o.d, o.w, o.h), wallY('h-shed', o.x, o.y, o.d, o.h), wallY('h-shed', o.x + o.w, o.y, o.d, o.h));
        if (o.name) out.push(label(o.x + o.w / 2, o.y + o.d / 2, o.h + 0.6, `<span>${esc(o.name)}</span>`, 'quiet'));
      } else out.push(box(`h-${o.kind}`, o.x, o.y, o.w, o.d));
    }

    for (const r of p.floors[fi].rooms) {
      const info = roomInfo(r, find, role());
      const sel = view.sel === r.id ? ' sel' : '';
      const data = `data-room="${esc(r.id)}"`;
      const rects = roomRects(r);
      const icons = [
        info.heating ? '🔥' : '',
        ...info.locks.map((l) => (l.locked === false ? '🔓' : l.locked ? '🔒' : '')),
      ].join('');
      const temp = info.temp !== null ? `<b>${fmtTemp(info.temp)}</b>` : '';
      const text = `<span>${esc(roomName(r))}</span>${temp}${icons ? `<i>${icons}</i>` : ''}`;
      if (r.outdoor) {
        for (const q of rects) out.push(box(`h-deck${info.lightsOn ? ' lit' : ''}${sel}`, q.x, q.y, q.w, q.d, data));
        if (r.name) out.push(label(r.x + r.w / 2, r.y + r.d / 2, 0.5, text, info.lightsOn || sel ? '' : 'quiet'));
        continue;
      }
      // Gulvvarme vises som røde striper i gulvet når den varmer.
      const warm = visibleDevices(r, role()).some((dv) => dv.type === 'gulvvarme' && find(dv, r.id)?.tilstand === 'heating');
      for (const q of rects) out.push(box(`h-floor${info.lightsOn ? ' lit' : ''}${warm ? ' warm' : ''}${sel}`, q.x + 0.02, q.y + 0.02, q.w - 0.04, q.d - 0.04, data));
      // Vegger bare langs ytterkanten av rommet (åpen løsning = ingen vegg mellom delene).
      for (const e of outerEdges(rects, INSET)) {
        out.push(e.dir === 'x' ? wallX('h-wall', e.x, e.y, e.len, WALL, 0, data) : wallY('h-wall', e.x, e.y, e.len, WALL, 0, data));
      }
      // Ovner står langs nederste vegg i rommet, glødende røde når de varmer.
      const x = r.x + INSET, y = r.y + INSET, w = r.w - 2 * INSET, d = r.d - 2 * INSET;
      const heaters = visibleDevices(r, role()).filter((dv) => dv.type === 'ovn');
      heaters.forEach((dv, i) => {
        const on = find(dv, r.id)?.tilstand === 'heating';
        const len = Math.min(0.9, (w - 0.4) / heaters.length - 0.2);
        const hx = x + 0.3 + i * (len + 0.3);
        out.push(wallX(`h-heater${on ? ' on' : ''}`, hx, y + d - 0.12, len, 0.45, 0.15, data));
      });
      // Merkelapp bare der det er noe å vise (temperatur, varme, lås) eller rommet er valgt, så det ikke blir rotete.
      if (temp || icons || sel) out.push(label(r.x + r.w / 2, r.y + r.d / 2, WALL + 1.2, text));
    }

    if (p.car && fi === 0) {
      const c = carInfo(p.car, find);
      const { x, y } = p.car, { w, d, h } = CAR;
      const cls = `h-car ${c.state}`;
      out.push(box(`${cls} top`, x, y, w, d).replace('translate3d', `translateZ(${L(h)}px) translate3d`));
      out.push(wallX(cls, x, y, w, h), wallX(cls, x, y + d, w, h), wallY(cls, x, y, d, h), wallY(cls, x + w, y, d, h));
      // Ladeboks på en stolpe ved siden av bilen.
      out.push(wallX(`h-charger ${c.state}`, x + w + 0.4, y + 0.5, 0.35, 1.2));
      const txt = { lader: `⚡ Lader ${String(c.kw).replace('.', ',')} kW`, tilkoblet: '🔌 Tilkoblet', frakoblet: 'Ikke tilkoblet', ukjent: 'Elbil' }[c.state];
      out.push(label(x + w / 2, y + d / 2, h + 1.2, `<span>${txt}</span>`, `car ${c.state}`));
    }
    return out.join('');
  }

  function summaryLine(p, rows) {
    const s = placeSummary(p, rows, role());
    const parts = [];
    parts.push(s.lightsOn ? `💡 Lys på i ${s.lightsOn} rom` : '💡 Alt lys av');
    parts.push(s.heating ? `🔥 Varme på i ${s.heating} rom` : '🔥 Ingen varme på');
    if (s.locks) parts.push(s.unlocked ? `🔓 ${s.unlocked} ${s.unlocked === 1 ? 'dør' : 'dører'} ulåst` : '🔒 Låst');
    if (s.car) parts.push({ lader: `🚗 Lader ${String(s.car.kw).replace('.', ',')} kW`, tilkoblet: '🚗 Tilkoblet', frakoblet: '🚗 Ikke tilkoblet', ukjent: '' }[s.car.state]);
    return parts.filter(Boolean).join(' · ');
  }

  function roomDetail(p, rows) {
    const r = p.floors.flatMap((f) => f.rooms).find((x) => x.id === view.sel);
    if (!r) return '<span class="muted small">Trykk på et rom for detaljer.</span>';
    const find = indexStatus(rows);
    const lines = visibleDevices(r, role()).map((dv) => {
      const s = find(dv, r.id);
      if (dv.type === 'lys') return `💡 ${esc(dv.name || 'Lys')}: ${s?.tilstand === 'on' ? '<b>på</b>' : 'av'}`;
      if (dv.type === 'ovn') return `🔥 ${esc(dv.name || 'Ovn')}: ${s?.tilstand === 'heating' ? `<b>varmer</b>${s.verdi ? ` (${s.verdi} W)` : ''}` : s?.tilstand === 'off' ? 'av' : 'står på pause'}`;
      if (dv.type === 'gulvvarme') return `♨️ ${esc(dv.name || 'Gulvvarme')}: ${s?.tilstand === 'heating' ? '<b>varmer</b>' : s ? 'står på pause' : 'ikke tilkoblet ennå'}`;
      if (dv.type === 'temp') return `🌡️ ${s && s.verdi !== null ? fmtTemp(Number(s.verdi)) : 'ukjent'}`;
      if (dv.type === 'las') return `${s?.tilstand === 'locked' ? '🔒' : '🔓'} ${esc(dv.name || 'Dør')}: ${s?.tilstand === 'locked' ? 'låst' : s ? '<b>ulåst</b>' : 'ukjent'}`;
      return '';
    }).filter(Boolean);
    return `<b>${esc(roomName(r))}</b><span class="small">${lines.join(' · ') || 'Ingen enheter'}</span>`;
  }

  async function homeCard() {
    const p = place();
    const { rows, test } = await getStatus(p.id);
    try { childName = (await ctx.household()).members.find((x) => x.role === 'child')?.name || ''; } catch {}
    const width = Math.min(window.innerWidth, 720) - 28 - 24;
    const fi = Math.min(view.floor[p.id] || 0, p.floors.length - 1);
    const b = bounds(p, fi);
    const diag = Math.hypot(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
    const m = (width * 1.08) / diag;
    const height = Math.round(width * 0.8);
    const upd = lastUpdated(rows);
    return `<div class="card home-card house-card">
      <div class="house-head">
        <div class="seg">${PLACES.map((x) => `<button data-hact="place" data-id="${x.id}" class="${x.id === p.id ? 'on' : ''}">${esc(x.name)}</button>`).join('')}</div>
        ${p.floors.length > 1 ? `<div class="seg">${p.floors.map((f, i) => `<button data-hact="floor" data-i="${i}" class="${i === fi ? 'on' : ''}">${esc(f.name)}</button>`).join('')}</div>` : ''}
      </div>
      <div class="house-scene" style="height:${height}px;--rz:${view.rz}deg;--rx:${view.rx}deg" aria-label="3D-modell av ${esc(p.name)}. Dra for å snu.">
        <div class="house-world">${scene(p, rows, m)}</div>
      </div>
      <div class="house-sum small">${summaryLine(p, rows)}</div>
      <div class="house-detail">${roomDetail(p, rows)}</div>
      <span class="muted small">${test ? 'Eksempeldata. Kobles til Home Assistant senere.' : upd ? `Oppdatert ${new Date(upd).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
    </div>`;
  }

  // ---------- dra for å snu, trykk for å velge rom ----------
  function setAngles(el) { el.style.setProperty('--rz', `${view.rz}deg`); el.style.setProperty('--rx', `${view.rx}deg`); }

  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('.house-scene');
    if (!el) return;
    drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, rz: view.rz, rx: view.rx, moved: false, touch: e.pointerType === 'touch', target: e.target };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) { drag.moved = true; try { drag.el.setPointerCapture(e.pointerId); } catch {} }
    view.rz = drag.rz + dx * 0.5;
    // På mobil brukes opp/ned til å rulle siden, så vipping skjer bare med mus.
    if (!drag.touch) view.rx = Math.max(0, Math.min(75, drag.rx - dy * 0.4));
    setAngles(drag.el);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (e.type === 'pointerup' && !d.moved) {
      const room = d.target.closest?.('[data-room]')?.dataset.room || null;
      view.sel = view.sel === room ? null : room;
      ctx.render();
    }
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);

  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-hact]');
    if (!b) return;
    if (b.dataset.hact === 'place') { view.place = b.dataset.id; view.sel = null; localStorage.setItem('husapp:_hus_sted', view.place); }
    if (b.dataset.hact === 'floor') { view.floor[view.place] = Number(b.dataset.i); view.sel = null; }
    ctx.render();
  });

  return { homeCard };
}
