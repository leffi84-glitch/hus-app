// Supabase Edge Function: «kalender-feed»
// Gir husstandens egne avtaler (og HIM-tømming) som en kalenderlenke (iCal) som
// Outlook, Google eller iPhone kan abonnere på. Lenken inneholder en hemmelig kode
// som lages under Innstillinger → Kalender i appen:
//   https://<prosjekt>.supabase.co/functions/v1/kalender-feed/<kode>.ics
//
// Oppsett: Edge Functions -> Deploy a new function -> Via Editor. Skriv navnet «kalender-feed»
// FØR Deploy, slett startkoden, lim inn hele fila. Etterpå: åpne funksjonen -> Details og slå
// AV «Verify JWT» (Outlook kan ikke logge inn; den hemmelige koden i lenken beskytter i stedet).
// Kjør også supabase/04-kalender-feed.sql. Trenger ingen egne secrets.

const TZ = "Europe/Oslo";

type Ev = {
  id: string; title: string; date: string; time?: string; endTime?: string; responsible?: string;
  note?: string; repeat?: string; repeatUntil?: string; updatedAt?: number;
};

async function rest(path: string) {
  const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const res = await fetch(`${URL_}/rest/v1/${path}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
  if (!res.ok) throw new Error(`Database svarte ${res.status}: ${await res.text()}`);
  return res.json();
}

// ---------- iCal-hjelpere ----------
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// Linjer over 75 tegn brettes (krav i iCal-formatet).
function fold(line: string) {
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > 74) { out.push(cur); cur = " " + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n");
}
const d8 = (ymd: string) => ymd.replace(/-/g, "");
const t6 = (hm: string) => hm.replace(":", "") + "00";
function nextDay(ymd: string) {
  const d = new Date(ymd + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
function plusHour(hm: string) {
  const [h, m] = hm.split(":").map(Number);
  return `${String(Math.min(23, h + 1)).padStart(2, "0")}:${String(h >= 23 ? 59 : m).padStart(2, "0")}`;
}
const stamp = (ms?: number) => new Date(ms || Date.now()).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");

const VTIMEZONE = [
  "BEGIN:VTIMEZONE", `TZID:${TZ}`,
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "END:VTIMEZONE",
];

const RRULE: Record<string, string> = { weekly: "FREQ=WEEKLY", biweekly: "FREQ=WEEKLY;INTERVAL=2", monthly: "FREQ=MONTHLY", yearly: "FREQ=YEARLY" };

export function eventLines(ev: Ev, names: Record<string, string>): string[] {
  const who = ev.responsible === "alle" ? "Alle" : names[ev.responsible || ""] || "";
  const L = ["BEGIN:VEVENT", `UID:${ev.id}@hus-appen`, `DTSTAMP:${stamp(ev.updatedAt)}`, `SUMMARY:${esc(ev.title + (who ? ` (${who})` : ""))}`];
  if (ev.time) {
    L.push(`DTSTART;TZID=${TZ}:${d8(ev.date)}T${t6(ev.time)}`, `DTEND;TZID=${TZ}:${d8(ev.date)}T${t6(ev.endTime || plusHour(ev.time))}`);
  } else {
    L.push(`DTSTART;VALUE=DATE:${d8(ev.date)}`, `DTEND;VALUE=DATE:${d8(nextDay(ev.date))}`, "TRANSP:TRANSPARENT");
  }
  if (ev.repeat && RRULE[ev.repeat]) {
    // UNTIL må være i UTC når starten har klokkeslett; slutten av dagen dekker siste gang.
    const until = ev.repeatUntil ? (ev.time ? `;UNTIL=${d8(ev.repeatUntil)}T225959Z` : `;UNTIL=${d8(ev.repeatUntil)}`) : "";
    L.push(`RRULE:${RRULE[ev.repeat]}${until}`);
  }
  const desc = [who ? `Ansvarlig: ${who}` : "", ev.note || ""].filter(Boolean).join("\n");
  if (desc) L.push(`DESCRIPTION:${esc(desc)}`);
  L.push("END:VEVENT");
  return L;
}

export function buildIcs(events: Ev[], names: Record<string, string>, waste: { date: string; types: string[] }[]) {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hus-appen//Kalender//NO", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Hus-appen", `X-WR-TIMEZONE:${TZ}`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H", ...VTIMEZONE];
  for (const ev of events) if (ev.title && ev.date) L.push(...eventLines(ev, names));
  for (const w of waste) {
    L.push("BEGIN:VEVENT", `UID:him-${w.date}@hus-appen`, `DTSTAMP:${stamp()}`, `SUMMARY:${esc("🗑️ Tømming: " + wasteText(w.types))}`,
      `DTSTART;VALUE=DATE:${d8(w.date)}`, `DTEND;VALUE=DATE:${d8(nextDay(w.date))}`, "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}

// ---------- HIM (samme tolking som i funksjonen «kalender») ----------
const MONTHS = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
const WASTE: Record<string, string> = { matavfall: "mat", restavfall: "rest", papir: "papir", plastemballasje: "plast", glass: "glass og metall" };
function wasteText(types: string[]) {
  const n = types.map((t) => WASTE[t] || t);
  return n.length > 1 ? n.slice(0, -1).join(", ") + " og " + n.at(-1) : n[0] || "";
}
async function him(adresse: string) {
  const res = await fetch(`https://him.as/tommekalender/?adressesok=${encodeURIComponent(adresse)}`, { headers: { "User-Agent": "Mozilla/5.0 (Hus-appen)" } });
  if (!res.ok) return [];
  const html = await res.text();
  const days: { date: string; types: string[] }[] = [];
  for (const part of html.split(/<div class="[^"]*tommekalender__month[^"]*">/).slice(1)) {
    const h = part.match(/<h2>\s*([A-Za-zæøåÆØÅ]+)\s+(\d{4})\s*<\/h2>/);
    const month = h ? MONTHS.indexOf(h[1].toLowerCase()) + 1 : 0;
    if (!h || !month) continue;
    for (const c of part.matchAll(/<td class="tommekalender__calendartable__day[^"]*">\s*<div class="tommekalender__calendartable__date">(\d+)<\/div>([\s\S]*?)<\/td>/g)) {
      const types = [...c[2].matchAll(/data-type="([^"]+)"/g)].map((m) => m[1].toLowerCase());
      if (types.length) days.push({ date: `${h[2]}-${String(month).padStart(2, "0")}-${String(+c[1]).padStart(2, "0")}`, types });
    }
  }
  return days;
}

if (typeof Deno !== "undefined" && Deno.serve) Deno.serve(async (req) => {
  const url = new URL(req.url);
  const token = (url.searchParams.get("t") || url.pathname.split("/").pop() || "").replace(/\.ics$/, "");
  // Koden er en UUID; alt annet avvises uten å spørre databasen.
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response("Ukjent kalender", { status: 404 });
  try {
    const [cfg] = await rest(`items?select=household_id,data&collection=eq.settings&id=eq.calendar&deleted=eq.false&data->>feedToken=eq.${token}`);
    if (!cfg) return new Response("Ukjent kalender", { status: 404 });
    const hid = cfg.household_id;
    const [rows, hhRows] = await Promise.all([
      rest(`items?select=id,data,updated_at&household_id=eq.${hid}&collection=eq.calendar&deleted=eq.false`),
      rest(`items?select=data&household_id=eq.${hid}&collection=eq.settings&id=eq.household`),
    ]);
    const names: Record<string, string> = Object.fromEntries((hhRows[0]?.data?.members || []).map((m: { id: string; name: string }) => [m.id, m.name]));
    const events: Ev[] = rows.map((r: { id: string; data: Ev; updated_at: number }) => ({ ...r.data, id: r.id, updatedAt: r.updated_at }));
    const waste = cfg.data.himAdresse ? await him(cfg.data.himAdresse).catch(() => []) : [];
    return new Response(buildIcs(events, names, waste), {
      headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "max-age=900" },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : String(e), { status: 500 });
  }
});
