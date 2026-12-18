// Ren logikk for husmodellen (testbar i node): slår sammen planløsning og status fra Home Assistant.
// Status er en liste rader: { sted, rom, type, navn, entity_id, tilstand, verdi, oppdatert }
// type: lys (on/off), ovn (heating/idle/off, verdi = W), temp (verdi = °C),
// elbil (frakoblet/tilkoblet/lader, verdi = W), las (locked/unlocked).

// Finn raden for en enhet: først på entity_id, ellers første rad med samme rom og type.
export function indexStatus(rows) {
  const byEntity = {}, byRoom = {};
  for (const r of rows || []) {
    if (r.entity_id) byEntity[r.entity_id] = r;
    const k = `${r.rom}|${r.type}`;
    if (r.rom && !byRoom[k]) byRoom[k] = r;
  }
  return (dev, roomId) => byEntity[dev.entity] || byRoom[`${roomId}|${dev.type}`] || null;
}

// Barnet skal ikke se låser.
export const visibleDevices = (room, role) => room.devices.filter((d) => !(d.type === 'las' && role === 'child'));

export function roomInfo(room, find, role) {
  const info = { lightsOn: 0, lights: 0, heating: 0, heaters: 0, watts: 0, temp: null, locks: [] };
  for (const d of visibleDevices(room, role)) {
    const s = find(d, room.id);
    if (d.type === 'lys') { info.lights++; if (s?.tilstand === 'on') info.lightsOn++; }
    if (d.type === 'ovn' || d.type === 'gulvvarme') {
      info.heaters++;
      if (s?.tilstand === 'heating') { info.heating++; info.watts += Number(s.verdi) || 0; }
    }
    if (d.type === 'temp' && s && s.verdi !== null && s.verdi !== undefined && s.verdi !== '') info.temp = Number(s.verdi);
    if (d.type === 'las') info.locks.push({ name: d.name || 'Dør', locked: s ? s.tilstand === 'locked' : null });
  }
  return info;
}

export function carInfo(car, find) {
  if (!car) return null;
  const s = find({ type: 'elbil', entity: car.entity }, null);
  const state = ['lader', 'tilkoblet', 'frakoblet'].includes(s?.tilstand) ? s.tilstand : 'ukjent';
  return { state, kw: state === 'lader' ? Math.round((Number(s.verdi) || 0) / 100) / 10 : 0 };
}

export function placeSummary(place, rows, role) {
  const find = indexStatus(rows);
  const sum = { lightsOn: 0, heating: 0, unlocked: 0, locks: 0, car: carInfo(place.car, find) };
  for (const f of place.floors) for (const r of f.rooms) {
    const i = roomInfo(r, find, role);
    // Telles per rom, ikke per lampe/ovn.
    if (i.lightsOn) sum.lightsOn++;
    if (i.heating) sum.heating++;
    sum.locks += i.locks.length; sum.unlocked += i.locks.filter((l) => l.locked === false).length;
  }
  return sum;
}

// Siste oppdatering blant radene for et sted (ISO-tid eller null).
export function lastUpdated(rows) {
  let max = null;
  for (const r of rows || []) if (r.oppdatert && (!max || r.oppdatert > max)) max = r.oppdatert;
  return max;
}

export const fmtTemp = (t) => `${t.toFixed(1).replace('.', ',')}°`;

// Et rom kan bestå av flere rektangler (f.eks. stue/kjøkken i L): { x, y, w, d, parts: [{ x, y, w, d }] }.
export const roomRects = (r) => [{ x: r.x, y: r.y, w: r.w, d: r.d }, ...(r.parts || [])];

// Ytterkantene til et rom, uten kanter som deles mellom delene. Hver kant flyttes `inset` meter innover.
// Gir [{ dir: 'x' | 'y', x, y, len }]: dir 'x' = vegg langs x fra (x, y), 'y' = langs y.
export function outerEdges(rects, inset = 0) {
  const E = 0.02, out = [];
  const edges = [];
  for (const q of rects) {
    edges.push({ dir: 'x', line: q.y, a: q.x, b: q.x + q.w, n: 1 }, { dir: 'x', line: q.y + q.d, a: q.x, b: q.x + q.w, n: -1 });
    edges.push({ dir: 'y', line: q.x, a: q.y, b: q.y + q.d, n: 1 }, { dir: 'y', line: q.x + q.w, a: q.y, b: q.y + q.d, n: -1 });
  }
  for (const e of edges) {
    let segs = [[e.a, e.b]];
    // Trekk fra der en annen del har en kant på samme linje med motsatt side (delt kant).
    for (const o of edges) {
      if (o === e || o.dir !== e.dir || o.n === e.n || Math.abs(o.line - e.line) > E) continue;
      segs = segs.flatMap(([a, b]) => {
        if (o.b <= a + E || o.a >= b - E) return [[a, b]];
        return [[a, Math.max(a, o.a)], [Math.min(b, o.b), b]].filter(([s1, s2]) => s2 - s1 > E);
      });
    }
    for (const [a, b] of segs) {
      const line = e.line + e.n * inset;
      out.push(e.dir === 'x' ? { dir: 'x', x: a, y: line, len: b - a } : { dir: 'y', x: line, y: a, len: b - a });
    }
  }
  return out;
}
