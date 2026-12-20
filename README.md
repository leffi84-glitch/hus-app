# Hus-appen – ukesmeny og handleliste (v0.4)

Web-app (PWA) uten byggesteg: rene HTML/CSS/JS-moduler. Åpne `index.html` via en webserver
(f.eks. `python3 -m http.server` i denne mappa) og legg den på hjemskjermen.

## Struktur
- `js/data.js` – butikkavdelinger, husstand, startoppskrifter
- `js/logic.js` – ukenummer, barneuker, porsjoner, handleliste fra meny (ren logikk, testbar)
- `js/store.js` – datalag. `LocalAdapter` lagrer på enheten. En Supabase/PocketBase-adapter
  med samme metoder (list/get/put/putMany/remove/removeWhere/subscribe) gir deling mellom telefoner.
- `js/cloud.js` – innlogging (e-post/passord) og synk mot Supabase. Skriver alltid lokalt først,
  endringer uten nett ligger i kø og sendes når nettet er tilbake. Siste endring vinner.
- `js/config.js` – Supabase-URL og publishable key. Tomme = kun lokal modus.
- `supabase/schema.sql` – tabeller og tilgangsregler. Kjøres i SQL Editor.
- `tests/` – `node tests/<navn>.test.mjs` (logic, sync, calendar, house, receipts)
- `js/import-kostholdsplan.js` – leser en opplastet Kostholdsplan.html (oppskrifter i tre kalorinivåer + 13 ukeplaner).
  Innholdet lagres bare i husstandens database, aldri i repoet.
- `js/app.js` – skjermene: Meny, Handleliste, Oppskrifter, Innstillinger
- `sw.js` – offline-cache

## Antagelser (kan endres)
- Kalorinivå: voksne 2250 kcal, barnet 1750 kcal. Kan justeres under Innstillinger.
- Alle fire måltider (frokost, lunsj, middag, mellommåltid) planlegges som standard.
- Vann, salt og pepper tas ikke med på handlelista.
- Avdelingsrekkefølge følger en typisk norsk butikk (frukt/grønt først, frys til slutt).
- Stk/pose/boks rundes opp til hele, gram rundes til pene tall.
- Startoppskriftene er eksempler.

## Klar for senere moduler
- Hver post har `id` og `updatedAt` (for synk, «siste endring vinner»).
- Husstanden har roller (`adult`/`child`), slik at barnet kan få begrenset tilgang senere.
- Navigasjonen er faner, så Kalender, Huset (Home Assistant) og Kvitteringer kan legges til som nye faner.

## Oppsett av Supabase
1. Lag prosjekt (region Stockholm), kjør `supabase/schema.sql` i SQL Editor.
2. Authentication → Sign In / Providers → Email: slå av «Confirm email» (enklest), eller sett Site URL til appens adresse.
3. Fyll inn `js/config.js`.
4. Når begge voksne har konto: slå av «Allow new users to sign up».

## Bilder og bildelesing (v0.4)
- `supabase/02-bilder.sql` lager en privat bøtte «bilder» (mappe per husstand). Kjøres én gang i SQL Editor.
- `supabase/functions/les-oppskrift/index.ts` leser oppskrifter fra bilder med Claude (claude-opus-5-5,
  strukturert JSON, automatisk reserve-modell ved avslag). Oppsett i Supabase:
  1. Edge Functions → Secrets: `ANTHROPIC_API_KEY`.
  2. Edge Functions → Deploy a new function → Via Editor, navn `les-oppskrift`, lim inn fila, Deploy (Verify JWT på).
- Oppskrifter som er endret i appen får `edited: true` og overskrives ikke ved ny import av kostholdsplanen.

## Kjøleskap (v0.5)
- Matplan → Kjøleskap: ta flere bilder (krympes til 1568 px), de siste 10 lagres i `bilder/<husstand>/kjoleskap/`.
- «Se hva vi har» sender valgte bilder til `supabase/functions/kjoleskap` (mode `analyser`), «Foreslå hva vi kan lage» bruker mode `forslag`.
- Handlelista får merknaden 🧊 på varer som ser ut til å være i kjøleskapet (enkel navnematching i `logic.js`).
- Oppsett: Edge Functions → Deploy a new function → Via Editor, navn `kjoleskap`, lim inn fila, Deploy. Bruker samme `ANTHROPIC_API_KEY`.

## Kalender (v0.6)
- Fanen Kalender: uke- og månedsvisning, barnets uker merket (🧒), egne avtaler med ansvarlig og gjentakelse.
  Forsiden har et kalenderkort med de neste tre dagene og varsel dagen før tømming.
- Egne avtaler: samling `calendar` (logikk i `js/calendar.js`, skjermer i `js/calendar-view.js`).
- Felles Google-kalender vises (bare lesing) via den hemmelige iCal-adressen, og HIM-tømmekalenderen hentes for
  adressen. Begge settes under Innstillinger → Kalender og hentes via Edge Function `supabase/functions/kalender`
  (mellomlagres på telefonen, så det virker uten nett).
- Roller: barnet (blir med med avkrysning «Jeg er barnet») ser alt, men kan bare endre/slette egne avtaler.
  Håndheves også i databasen av `supabase/03-kalender.sql`.
- Oppsett: kjør `03-kalender.sql` i SQL Editor, og deploy `kalender` (Via Editor, navn `kalender`, Verify JWT på). Ingen secrets.
- Kalenderlenke (v0.7): Innstillinger → «Se avtalene i Outlook» lager en hemmelig kode (`settings/calendar.feedToken`).
  Edge Function `supabase/functions/kalender-feed` gir avtalene + tømming som iCal på
  `/functions/v1/kalender-feed/<kode>.ics`. Oppsett: kjør `04-kalender-feed.sql`, deploy `kalender-feed`, slå AV Verify JWT.

## Kvitteringer (v0.8)
- Fanen Kvitteringer (bare for voksne): ta bilde med kameraet (lange kvitteringer i opptil 4 deler), eller velg fra galleriet.
  Etter hvert bilde foreslås en ramme rundt kvitteringen (`js/crop.js`, på telefonen, uten AI). Hjørnene kan dras før bildet rettes opp.
  «Bruk hele bildet» hopper over beskjæringen. Bildet krympes til 2000 px og lagres i `bilder/<husstand>/kvitteringer/` før det leses, så det er trygt selv om lesingen feiler.
- Edge Function `supabase/functions/les-kvittering` leser butikk, dato, beløp, mva, betaling (inkl. siste 4 kortsifre),
  varelinjer med kategori og levetid, garanti og bytterett. Alt kan rettes i appen.
- Reklamasjonsfrist regnes ut: 2 år, eller 5 år for ting med lang levetid. Søk i butikk, varer, tagger og beløp; filter på år og kategori.
- Egne felt: «Gjelder» (et medlem i husstanden eller Felles, navn fra Innstillinger), «Jobb / refunderes» (skal ikke med i privatregnskapet) og «Lagret av» (settes automatisk). Alle tre er med i CSV og JSON.
- Eksport: ZIP med `kvitteringer.csv` (én rad per vare, semikolon/desimalkomma for Excel), `kvitteringer.json`, `LES-MEG.txt` og bildene i `bilder/`.
  Kolonnen «Bilde» peker på fila i ZIP-en, så AI-verktøy slipper å hente noe fra nettet. CSV og JSON kan også lastes ned alene.
  Utvalg: år, måned, kategori og søk, eller «Velg enkeltkvitteringer» for å krysse av akkurat de som skal med. Logikk i `js/receipts.js`.
- Oppsett: kjør `supabase/05-kvitteringer.sql` i SQL Editor, og deploy `les-kvittering` (Via Editor, navnet før Deploy, Verify JWT på).
  Bruker samme `ANTHROPIC_API_KEY`.

## Ikke med ennå
- Bytte avdeling på varer man legger til selv
- Bildene fra kostholdsplanen, rester, favoritter, import av oppskrift fra nettside
