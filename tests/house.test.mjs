import { indexStatus, roomInfo, carInfo, placeSummary, lastUpdated, fmtTemp, outerEdges } from '../js/house.js';
import { PLACES } from '../js/house-data.js';
import { testStatus } from '../js/house-status.js';
const assert = (c, m) => { if (!c) { console.error('FEIL:', m); process.exitCode = 1; } else console.log('ok', m); };

const room = { id: 'gang', devices: [{ type: 'lys', entity: 'light.gang' }, { type: 'las', entity: 'lock.dor', name: 'Dør' }, { type: 'ovn', entity: 'climate.gang' }, { type: 'temp', entity: 'sensor.t' }] };
const rows = [
  { rom: 'gang', type: 'lys', entity_id: 'light.gang', tilstand: 'on' },
  { rom: 'gang', type: 'las', entity_id: 'lock.dor', tilstand: 'unlocked' },
  { rom: 'gang', type: 'ovn', entity_id: 'annet.navn', tilstand: 'heating', verdi: 500 },
  { rom: 'gang', type: 'temp', entity_id: 'sensor.t', verdi: 0 },
];
const find = indexStatus(rows);
const i = roomInfo(room, find, 'adult');
assert(i.lightsOn === 1 && i.lights === 1, 'lys på');
assert(i.heating === 1 && i.watts === 500, 'ovn funnet via rom og type når entity_id ikke stemmer');
assert(i.temp === 0, 'temperatur 0 grader vises');
assert(i.locks.length === 1 && i.locks[0].locked === false, 'ulåst dør');
assert(roomInfo(room, find, 'child').locks.length === 0, 'barnet ser ikke låser');
assert(carInfo({ entity: 'sensor.easee' }, indexStatus([{ entity_id: 'sensor.easee', tilstand: 'lader', verdi: 7350 }])).kw === 7.4, 'ladeeffekt i kW');
assert(carInfo({ entity: 'x' }, indexStatus([])).state === 'ukjent', 'ukjent elbil uten data');
const hjem = PLACES.find((p) => p.id === 'hjem');
const s = placeSummary(hjem, testStatus().filter((r) => r.sted === 'hjem'), 'adult');
assert(s.lightsOn === 5 && s.heating === 3 && s.car.state === 'lader' && s.locks === 1, 'sammendrag for huset med testdata');
assert(lastUpdated([{ oppdatert: '2026-01-01T10:00:00Z' }, { oppdatert: '2026-01-02T10:00:00Z' }]) === '2026-01-02T10:00:00Z', 'siste oppdatering');
assert(fmtTemp(21.44) === '21,4°', 'norsk desimalkomma');
const L = outerEdges([{ x: 0, y: 0, w: 4, d: 10 }, { x: 4, y: 0, w: 3, d: 3 }]);
assert(L.length === 7 && Math.abs(L.reduce((s, e) => s + e.len, 0) - 34) < 1e-9, 'L-formet rom får yttervegger uten vegg i midten');
assert(outerEdges([{ x: 0, y: 0, w: 2, d: 2 }]).length === 4, 'vanlig rom får 4 vegger');
