// Supabase Edge Function: «kalender»
//  - mode "him": henter tømmekalenderen fra HIM (him.as) for en adresse og gir
//    tilbake tømmedagene, f.eks. [{ date: "2026-12-29", types: ["matavfall", "restavfall"] }].
//  - mode "ics": henter en Google-kalender via den hemmelige iCal-adressen og gir
//    tilbake avtalene i et tidsvindu (gjentakelser er regnet ut).
//
// Appen kan ikke hente disse sidene direkte (nettleseren stopper det), derfor går det via her.
// Oppsett: Edge Functions -> Deploy a new function -> Via Editor. Skriv navnet «kalender»
// FØR du trykker Deploy, slett startkoden, lim inn hele denne fila. Verify JWT: på.
// Trenger ingen secrets.
import ICAL from "npm:ical.js@2.2.1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MONTHS = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
const pad = (n: number) => String(n).padStart(2, "0");

// ---------- HIM ----------
export function parseHim(html: string) {
  const name = (html.match(/<h1[^>]*>\s*Tømmekalender[^<]*<\/h1>\s*<p>([^<]+)/i)?.[1] || "").trim();
  const days: { date: string; types: string[] }[] = [];
  const parts = html.split(/<div class="[^"]*tommekalender__month[^"]*">/).slice(1);
  for (const part of parts) {
    const h = part.match(/<h2>\s*([A-Za-zæøåÆØÅ]+)\s+(\d{4})\s*<\/h2>/);
    if (!h) continue;
    const month = MONTHS.indexOf(h[1].toLowerCase()) + 1;
    if (!month) continue;
    const cells = part.matchAll(/<td class="tommekalender__calendartable__day[^"]*">\s*<div class="tommekalender__calendartable__date">(\d+)<\/div>([\s\S]*?)<\/td>/g);
    for (const c of cells) {
      const types = [...c[2].matchAll(/data-type="([^"]+)"/g)].map((m) => m[1].toLowerCase());
      if (types.length) days.push({ date: `${h[2]}-${pad(month)}-${pad(+c[1])}`, types });
    }
  }
  return { name, days };
}

async function fetchHim(adresse: string) {
  const res = await fetch(`https://him.as/tommekalender/?adressesok=${encodeURIComponent(adresse)}`, {
    headers: { "User-Agent": "Mozilla/5.0 (Hus-appen)" },
  });
  if (!res.ok) throw new Error(`HIM svarte ${res.status}`);
  const { name, days } = parseHim(await res.text());
  if (!days.length) throw new Error(`Fant ingen tømmekalender for «${adresse}». Sjekk adressen.`);
  return { name, days };
}

// ---------- Google (iCal) ----------
type Ev = { id: string; title: string; start: string; end: string; allDay: boolean; location: string };

// Tidspunkt som tekst: heldagsavtaler som «2026-12-24», ellers ISO-tid i UTC.
// deno-lint-ignore no-explicit-any
const out = (t: any) =>
  t.isDate ? `${t.year}-${pad(t.month)}-${pad(t.day)}` : t.toJSDate().toISOString();

export function parseIcs(text: string, from: Date, to: Date): Ev[] {
  const comp = new ICAL.Component(ICAL.parse(text));
  const vevents = comp.getAllSubcomponents("vevent");
  // Unntak fra en gjentakelse (flyttet/endret enkeltgang) kobles til hovedavtalen.
  // deno-lint-ignore no-explicit-any
  const masters = new Map<string, any>();
  // deno-lint-ignore no-explicit-any
  const exceptions: any[] = [];
  for (const v of vevents) {
    const ev = new ICAL.Event(v);
    if (ev.isRecurrenceException()) exceptions.push(ev);
    else masters.set(ev.uid, ev);
  }
  for (const ex of exceptions) {
    const m = masters.get(ex.uid);
    if (m) m.relateException(ex); else masters.set(ex.uid + ex.recurrenceId, ex);
  }
  const fromT = ICAL.Time.fromJSDate(from, true), toT = ICAL.Time.fromJSDate(to, true);
  const list: Ev[] = [];
  // deno-lint-ignore no-explicit-any
  const push = (ev: any, s: any, e: any, key: string) => {
    if (e.compare(fromT) <= 0 || s.compare(toT) >= 0) return;
    if (ev.component.getFirstPropertyValue("status") === "CANCELLED") return;
    list.push({ id: key, title: ev.summary || "(uten tittel)", start: out(s), end: out(e), allDay: s.isDate, location: ev.location || "" });
  };
  for (const ev of masters.values()) {
    if (!ev.startDate) continue;
    if (!ev.isRecurring()) {
      push(ev, ev.startDate, ev.endDate || ev.startDate, ev.uid);
      continue;
    }
    const it = ev.iterator();
    // deno-lint-ignore no-explicit-any
    let next: any, n = 0;
    while ((next = it.next()) && n++ < 2000) {
      if (next.compare(toT) >= 0) break;
      const d = ev.getOccurrenceDetails(next);
      push(d.item, d.startDate, d.endDate, `${ev.uid}|${next.toString()}`);
    }
  }
  return list.sort((a, b) => a.start.localeCompare(b.start));
}

async function fetchIcs(url: string, days: number) {
  let u: URL;
  try { u = new URL(url.trim().replace(/^webcal:/, "https:")); } catch { throw new Error("Ugyldig kalenderadresse."); }
  // Bare Google-kalendere, så funksjonen ikke kan brukes til å hente vilkårlige sider.
  if (u.protocol !== "https:" || u.hostname !== "calendar.google.com") {
    throw new Error("Adressen må være Google-kalenderens «Hemmelig adresse i iCal-format».");
  }
  const res = await fetch(u.toString());
  if (!res.ok) throw new Error(res.status === 404 ? "Google fant ikke kalenderen. Sjekk adressen." : `Google svarte ${res.status}`);
  const from = new Date(Date.now() - 7 * 86400000), to = new Date(Date.now() + days * 86400000);
  return { events: parseIcs(await res.text(), from, to) };
}

if (typeof Deno !== "undefined") Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
  try {
    const body = await req.json() as { mode: "him" | "ics"; adresse?: string; url?: string; days?: number };
    if (body.mode === "him") return reply(await fetchHim(String(body.adresse || "").trim()));
    if (body.mode === "ics") return reply(await fetchIcs(String(body.url || ""), Math.min(400, body.days || 120)));
    return reply({ error: "Ukjent mode" }, 400);
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
