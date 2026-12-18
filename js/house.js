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
    if (d.type === 'ovn') {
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
    sum.lightsOn += i.lightsOn; sum.heating += i.heating;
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
