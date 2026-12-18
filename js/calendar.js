// Kalender: ren logikk (testbar uten nettleser).
//
// Tre kilder vises sammen:
//  - egne oppføringer (samling «calendar»): { id, title, date: 'YYYY-MM-DD', time: 'HH:MM' | '',
//    endTime, responsible: medlems-id | 'alle' | '', note, repeat: '' | 'weekly' | 'biweekly' | 'monthly' | 'yearly',
//    repeatUntil: 'YYYY-MM-DD' | '', createdBy: bruker-id, createdByName }
//  - Google-kalenderen (bare lesing): { id, title, start, end, allDay, location } fra Edge Function «kalender»
//  - HIM-tømming: { date, types: ['matavfall', ...] }

export const REPEATS = [
  { id: '', name: 'Ikke gjentatt' },
  { id: 'weekly', name: 'Hver uke' },
  { id: 'biweekly', name: 'Annenhver uke' },
  { id: 'monthly', name: 'Hver måned' },
  { id: 'yearly', name: 'Hvert år' },
];

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// Datoene en egen oppføring faller på innenfor [from, to] (begge inkludert).
export function occurrences(ev, from, to) {
  if (!ev.date) return [];
  const until = ev.repeatUntil && ev.repeatUntil < to ? ev.repeatUntil : to;
  if (!ev.repeat) return ev.date >= from && ev.date <= to ? [ev.date] : [];
  const start = parseYmd(ev.date);
  const out = [];
  for (let i = 0; i < 5000; i++) {
    let d;
    if (ev.repeat === 'weekly' || ev.repeat === 'biweekly') {
      d = new Date(start); d.setDate(start.getDate() + i * (ev.repeat === 'weekly' ? 7 : 14));
    } else if (ev.repeat === 'monthly' || ev.repeat === 'yearly') {
      const months = ev.repeat === 'monthly' ? i : i * 12;
      d = new Date(start.getFullYear(), start.getMonth() + months, 1);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      // 31. i en måned med 30 dager (eller 29. feb) hoppes over, som i de fleste kalendere.
      if (start.getDate() > last) continue;
      d.setDate(start.getDate());
    } else break;
    const s = ymd(d);
    if (s > until) break;
    if (s >= from) out.push(s);
  }
  return out;
}

// Alle oppføringer per dag i [from, to]: { 'YYYY-MM-DD': [ { kind, title, time, endTime, ... } ] }
export function eventsByDay({ own = [], google = [], him = [] }, from, to) {
  const days = {};
  const add = (date, item) => { if (date >= from && date <= to) (days[date] ||= []).push(item); };

  for (const ev of own) {
    for (const date of occurrences(ev, from, to)) {
      add(date, { kind: 'own', id: ev.id, title: ev.title, time: ev.time || '', endTime: ev.endTime || '',
        responsible: ev.responsible || '', note: ev.note || '', ev });
    }
  }
  for (const g of google) {
    if (g.allDay) {
      // Heldag: sluttdatoen er dagen etter siste dag.
      const last = g.end && g.end > g.start ? addDays(g.end, -1) : g.start;
      for (let d = g.start < from ? from : g.start; d <= last && d <= to; d = addDays(d, 1)) {
        add(d, { kind: 'google', id: g.id, title: g.title, time: '', endTime: '', location: g.location || '' });
      }
    } else {
      const s = new Date(g.start), e = new Date(g.end || g.start);
      const first = ymd(s);
      // Avtaler som slutter ved midnatt teller ikke på neste dag.
      const lastDay = ymd(new Date(Math.max(+s, +e - 1)));
      for (let d = first < from ? from : first; d <= lastDay && d <= to; d = addDays(d, 1)) {
        add(d, { kind: 'google', id: g.id, title: g.title, location: g.location || '',
          time: d === first ? hm(s) : '', endTime: d === lastDay && d === first ? hm(e) : '' });
      }
    }
  }
  for (const h of him) add(h.date, { kind: 'him', title: 'Tømming: ' + wasteText(h.types), time: '', endTime: '', types: h.types });

  // Heldag og tømming først, så etter klokkeslett.
  const rank = (i) => (i.kind === 'him' ? 0 : i.time ? 2 : 1);
  for (const list of Object.values(days)) list.sort((a, b) => rank(a) - rank(b) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title, 'nb'));
  return days;
}

const WASTE = { matavfall: 'mat', restavfall: 'rest', papir: 'papir', plastemballasje: 'plast', glass: 'glass og metall' };
export function wasteText(types = []) {
  const names = types.map((t) => WASTE[t] || t);
  return names.length > 1 ? names.slice(0, -1).join(', ') + ' og ' + names.at(-1) : names[0] || '';
}

// Ukene i en måned (mandag først). Hver uke: { week, days: ['YYYY-MM-DD' | null × 7] }
export function monthGrid(year, month, isoWeek) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const daysIn = new Date(year, month + 1, 0).getDate();
  const weeks = [];
  for (let cell = -offset; cell < daysIn; cell += 7) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const n = cell + i + 1;
      days.push(n >= 1 && n <= daysIn ? ymd(new Date(year, month, n)) : null);
    }
    const ref = days.find(Boolean);
    weeks.push({ week: isoWeek(parseYmd(ref)).week, days });
  }
  return weeks;
}

// Hvem kan endre/slette en egen oppføring? Voksne alt, barnet bare sine egne.
export const canEdit = (ev, me) => !me || me.role !== 'child' || ev.createdBy === me.userId;
