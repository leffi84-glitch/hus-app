// Supabase Edge Function: leser en oppskrift fra bilder (f.eks. sider i en kokebok)
// med Claude, og gir tilbake en ferdig utfylt oppskrift som JSON.
//
// Oppsett (én gang), se README:
//   1. Edge Functions -> Secrets: legg inn ANTHROPIC_API_KEY.
//   2. Edge Functions -> Deploy a new function -> Via Editor, navn «les-oppskrift»,
//      lim inn denne fila og trykk Deploy. La «Verify JWT» stå på, så bare
//      innloggede brukere i appen kan bruke den.
import Anthropic from "npm:@anthropic-ai/sdk@1.22.0";
import { betaZodOutputFormat } from "npm:@anthropic-ai/sdk@1.22.0/helpers/beta/zod";
import { z } from "npm:zod@4.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const CATEGORIES = [
  "frukt", "brod", "kjott", "palegg", "meieri", "torr", "hermetikk", "krydder", "drikke", "frys", "hus", "annet",
] as const;

const Recipe = z.object({
  name: z.string().describe("Navnet på retten, på norsk"),
  servings: z.number().describe("Antall porsjoner oppskriften er beregnet for. Gjett 4 hvis det ikke står."),
  minutes: z.number().nullable().describe("Omtrentlig tid i minutter, eller null"),
  mealTypes: z.array(z.enum(["BREAKFAST", "LUNCH", "DINNER", "SNACK"])),
  intro: z.string().describe("Én kort setning om retten, eller tom streng"),
  ingredients: z.array(z.object({
    name: z.string().describe("Ingrediensen, uten mengde, f.eks. «gul løk»"),
    amount: z.number().nullable().describe("Mengde som tall (1/2 = 0.5), eller null"),
    unit: z.string().describe("Enhet på norsk forkortelse: g, kg, dl, l, ss, ts, stk, boks, pose, fedd … eller tom streng"),
    category: z.enum(CATEGORIES).describe(
      "Avdeling i butikken: frukt=frukt og grønt, brod=brød, kjott=kjøtt og fisk, palegg, meieri=meieri og egg, " +
      "torr=tørrvarer (mel, pasta, ris, nøtter), hermetikk=hermetikk, sauser og oljer, krydder=krydder og baking, drikke, frys, hus, annet",
    ),
  })),
  steps: z.array(z.string()).describe("Fremgangsmåten, ett steg per element"),
  tags: z.array(z.string()).describe("2–4 korte stikkord på norsk med små bokstaver, f.eks. «fisk», «rask»"),
  error: z.string().nullable().describe("Fyll ut bare hvis bildet ikke viser en oppskrift, ellers null"),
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
      output_config: { effort: "medium", format: betaZodOutputFormat(Recipe) },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system:
        "Du leser oppskrifter fra bilder av kokebøker, blader og håndskrevne lapper for en norsk husstand. " +
        "Skriv av oppskriften så nøyaktig som mulig på norsk. Oversett hvis den er på et annet språk. " +
        "Ikke finn på ingredienser som ikke står der. Bruker oppskriften amerikanske mål, regn om til norske.",
      messages: [{
        role: "user",
        content: [
          ...images.map((img) => ({
            type: "image" as const,
            source: { type: "base64" as const, media_type: img.media_type as "image/jpeg", data: img.data },
          })),
          { type: "text" as const, text: "Les oppskriften på bildet/bildene." },
        ],
      }],
    });

    if (response.stop_reason === "refusal") return reply({ error: "Bildet kunne ikke leses. Prøv et annet bilde." }, 422);
    if (response.stop_reason === "max_tokens" || !response.parsed_output) {
      return reply({ error: "Klarte ikke å lese hele oppskriften. Prøv igjen." }, 502);
    }
    if (response.parsed_output.error) return reply({ error: response.parsed_output.error }, 422);
    return reply({ recipe: response.parsed_output });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return reply({ error: "API-nøkkelen er feil eller mangler." }, 500);
    if (e instanceof Anthropic.RateLimitError) return reply({ error: "For mange forespørsler. Vent litt og prøv igjen." }, 429);
    if (e instanceof Anthropic.APIError) return reply({ error: `Feil fra Claude (${e.status}).` }, 502);
    return reply({ error: "Noe gikk galt: " + (e as Error).message }, 500);
  }
});
