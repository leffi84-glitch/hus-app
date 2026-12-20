# Hus-appen

Felles app for husstanden (to voksne + barn annenhver uke). Brukeren skriver norsk; skriv UI-tekst og kommentarer på norsk.

- Ren HTML/CSS/JS-moduler, ingen byggesteg. Publiseres med GitHub Pages fra `main`.
- Data: `js/store.js` (lokal) og `js/cloud.js` (Supabase-synk, offline-kø, siste endring vinner).
  Nye moduler (kalender, kvitteringer …) legges som nye samlinger i samme `items`-tabell.
- Supabase-prosjektet gir ikke API-tilgang automatisk: nye tabeller/funksjoner trenger eksplisitte `grant` i `supabase/schema.sql`.
- Når filer endres: bump `CACHE` i `sw.js`, ellers får telefonene gammel versjon fra cache.
- Tester: `node tests/logic.test.mjs`, `node tests/sync.test.mjs`, `node tests/calendar.test.mjs`, `node tests/house.test.mjs`, `node tests/receipts.test.mjs` og `node tests/crop.test.mjs`.
- Husmodell (forsiden): CSS 3D i `js/house-view.js`, planløsning i `js/house-data.js`, status fra samling `hjem_status` (skrives av Home Assistant), eksempeldata i `js/house-status.js`. Låser skjules for barnet.
- Bilder: privat Storage-bøtte `bilder`, sti `<husstand-id>/...`. Bildelesing via Edge Function `les-oppskrift` (Anthropic-nøkkel som Supabase-secret, aldri i klienten).
- Kjøleskap: samling `fridge`, dokument `state` (siste 10 bilder i `bilder/<husstand>/kjoleskap/`, innhold, forslag). Edge Function `kjoleskap` (mode `analyser`/`forslag`).
- Kostholdsplanens oppskrifter er kjøpt innhold: aldri legg dem eller fila i repoet.
- Kalender: samling `calendar` (egne avtaler, `createdBy` = bruker-id), innstillinger i `settings/calendar`. Google (iCal) og HIM hentes via Edge Function `kalender` og mellomlagres lokalt (`husapp:_kalender_ext`). Barnet (`members.role = 'child'`) kan bare endre egne avtaler (`03-kalender.sql`).
- Kvitteringer: samling `receipts`, bilder i `bilder/<husstand>/kvitteringer/`, lest av Edge Function `les-kvittering`. Bare voksne (`05-kvitteringer.sql`, gjelder både data og bilder). Beskjæring med justerbar ramme i `js/crop.js` (eget kode, ingen bibliotek). Eksport ZIP (CSV/JSON + bildene) i `js/receipts.js`; regnskapet kjøres utenfor appen. Felt `forWhom` (medlem-id eller `felles`), `work` (jobb/refunderes) og `createdByName`; navn slås opp i husstanden ved eksport.
