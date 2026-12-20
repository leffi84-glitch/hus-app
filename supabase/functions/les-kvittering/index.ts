// Supabase Edge Function: leser en kvittering fra ett eller flere bilder med Claude, og gir
// tilbake butikk, dato, beløp, varelinjer med kategori, betalingsmåte og frister som JSON.
// Appen lagrer bildet først, så kvitteringen er trygg selv om lesingen feiler.
//
// Oppsett (én gang), se README:
//   Edge Functions -> Deploy a new function -> Via Editor. Skriv navnet «les-kvittering» FØR Deploy,
//   slett startkoden, lim inn denne fila og trykk Deploy. La «Verify JWT» stå på.
//   Bruker samme ANTHROPIC_API_KEY (Secrets) som «les-oppskrift».
import Anthropic from "npm:@anthropic-ai/sdk@1.22.0";
import { betaZodOutputFormat } from "npm:@anthropic-ai/sdk@1.22.0/helpers/beta/zod";
import { z } from "npm:zod@4.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Samme liste som RECEIPT_CATEGORIES i js/receipts.js.
const CATEGORIES = [
  "dagligvarer", "husholdning", "restaurant", "bolig", "interior", "elektronikk", "klaer", "barn",
  "helse", "fritid", "transport", "hytte", "gaver", "tjenester", "annet",
] as const;
const CATEGORY_HELP =
  "dagligvarer=mat, drikke og snacks til hjemmet; husholdning=vaskemidler, tørkepapir, poser, lyspærer, batterier; " +
  "restaurant=restaurant, kafé, gatekjøkken, take-away; bolig=verktøy, byggevarer, maling, hage, vedlikehold; " +
  "interior=møbler, tekstiler, kjøkkenutstyr, pynt; elektronikk=elektronikk, data, mobil, hvitevarer; klaer=klær og sko; " +
  "barn=leker og ting kjøpt spesielt til barn; helse=apotek, medisiner, hudpleie, hygiene, tannlege, optiker; " +
  "fritid=sport, friluft, hobby, bøker, spill, kino, opplevelser; transport=drivstoff, lading, parkering, bom, kollektiv, bilutstyr; " +
  "hytte=bare hvis det tydelig gjelder hytta; gaver=gavekort og ting merket som gave; tjenester=reparasjon, frisør, håndverker, abonnement; annet=resten";

const Receipt = z.object({
  store: z.string().describe("Butikkens navn slik folk sier det, f.eks. «Rema 1000 Sandnes» eller «Elkjøp»"),
  orgNr: z.string().nullable().describe("Organisasjonsnummer (9 siffer) hvis det står, ellers null"),
  date: z.string().nullable().describe("Kjøpsdato som YYYY-MM-DD, eller null hvis den ikke kan leses"),
  time: z.string().nullable().describe("Klokkeslett som HH:MM, eller null"),
  total: z.number().nullable().describe("Totalt betalt beløp i kroner (inkl. mva), etter rabatter"),
  currency: z.string().describe("Valuta, vanligvis NOK"),
  vat: z.number().nullable().describe("Sum mva i kroner hvis det står, ellers null"),
  paymentMethod: z.enum(["kort", "vipps", "kontant", "kreditt", "faktura", "gavekort", "annet", "ukjent"])
    .describe("Betalingsmåte. kort=bankkort/debet (BankAxept, Visa debit), kreditt=kredittkort (Mastercard/Visa kreditt, Amex)"),
  cardLast4: z.string().nullable().describe("De fire siste sifrene i kortnummeret hvis de står (ofte ************1234), ellers null"),
  items: z.array(z.object({
    name: z.string().describe("Varen skrevet ut lesbart på norsk, f.eks. «Lettmelk 1 l» i stedet for «LETTMLK 1L»"),
    quantity: z.number().nullable().describe("Antall eller vekt hvis det står, ellers null"),
    amount: z.number().describe("Linjens beløp i kroner. Rabatter og pant-retur er egne linjer med negativt beløp"),
    category: z.enum(CATEGORIES).describe("Kategori for privatregnskap: " + CATEGORY_HELP),
    lifespan: z.enum(["forbruk", "vanlig", "lang"]).describe(
      "forbruk=mat, drikke, forbruksvarer og tjenester; lang=ting som skal vare vesentlig lenger enn 2 år " +
      "(hvitevarer, TV, PC, møbler, verktøy, sykkel, dyre sko/jakker); vanlig=andre varige ting"),
  })).describe("Alle varelinjer i samme rekkefølge som på kvitteringen. Ta med rabatter og pant som egne linjer"),
  category: z.enum(CATEGORIES).describe("Hovedkategorien for hele kjøpet (der mest av beløpet hører hjemme)"),
  tags: z.array(z.string()).describe("0–4 korte stikkord på norsk med små bokstaver som hjelper i regnskap og søk, f.eks. «ukeshandel», «jul», «bursdag», «garanti»"),
  summary: z.string().describe("Svært kort beskrivelse av kjøpet, f.eks. «Ukeshandel» eller «Vaskemaskin Bosch»"),
  warrantyMonths: z.number().nullable().describe("Garanti i måneder hvis kvitteringen nevner garanti, ellers null"),
  returnDays: z.number().nullable().describe("Bytterett/åpent kjøp i dager hvis det står, ellers null"),
  error: z.string().nullable().describe("Fyll ut bare hvis bildet ikke viser en kvittering, ellers null"),
});

const client = new Anthropic(); // leser ANTHROPIC_API_KEY fra Secrets

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

  try {
    const { images } = await req.json() as { images?: { media_type: string; data: string }[] };
    if (!images?.length || images.length > 4) return reply({ error: "Send 1–4 bilder." }, 400);

    const response = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "medium", format: betaZodOutputFormat(Receipt) },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system:
        "Du leser kvitteringer for en norsk husstand, slik at de kan finne dem igjen ved reklamasjon og bruke dem i et privat årsregnskap. " +
        "Bildene kan være flere deler av samme lange kvittering; slå dem sammen og ikke ta med samme linje to ganger. " +
        "Skriv bare av det som står. Gjett ikke på beløp du ikke kan lese. Summen av varelinjene skal helst bli totalen.",
      messages: [{
        role: "user",
        content: [
          ...images.map((img) => ({
            type: "image" as const,
            source: { type: "base64" as const, media_type: img.media_type as "image/jpeg", data: img.data },
          })),
          { type: "text" as const, text: "Les kvitteringen på bildet/bildene." },
        ],
      }],
    });

    if (response.stop_reason === "refusal") return reply({ error: "Bildet kunne ikke leses. Prøv et nytt bilde." }, 422);
    if (response.stop_reason === "max_tokens" || !response.parsed_output) {
      return reply({ error: "Klarte ikke å lese hele kvitteringen. Prøv igjen." }, 502);
    }
    if (response.parsed_output.error) return reply({ error: response.parsed_output.error }, 422);
    return reply({ receipt: response.parsed_output });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return reply({ error: "API-nøkkelen er feil eller mangler." }, 500);
    if (e instanceof Anthropic.RateLimitError) return reply({ error: "For mange forespørsler. Vent litt og prøv igjen." }, 429);
    if (e instanceof Anthropic.APIError) return reply({ error: `Feil fra Claude (${e.status}).` }, 502);
    return reply({ error: "Noe gikk galt: " + (e as Error).message }, 500);
  }
});
