// Supabase Edge Function: «kjoleskap»
//  - mode "analyser": tolker ett eller flere bilder av kjøleskapet (hyller, dør, skuffer)
//    og gir tilbake en samlet liste over hva som ser ut til å være der.
//  - mode "forslag": foreslår hva som kan lages ut fra innholdet, helst blant husstandens
//    egne oppskrifter.
//
// Oppsett: samme som «les-oppskrift». Bruker samme ANTHROPIC_API_KEY-secret.
// Edge Functions -> Deploy a new function -> Via Editor, navn «kjoleskap», lim inn, Deploy.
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

const Inventory = z.object({
  items: z.array(z.object({
    name: z.string().describe("Vanlig norsk varenavn i entall uten merke, f.eks. «lettmelk», «egg», «paprika», «kokt skinke»"),
    amount: z.string().describe("Omtrentlig mengde, f.eks. «ca. 1 l», «6 stk», «halv pakke», eller tom streng"),
    category: z.enum(CATEGORIES),
    sure: z.boolean().describe("false hvis du er usikker på hva det er eller om det finnes"),
  })),
  note: z.string().describe("Kort merknad, f.eks. om noe var vanskelig å se, eller tom streng"),
});

const Suggestions = z.object({
  fromRecipes: z.array(z.object({
    id: z.string().describe("id-en til oppskriften fra lista"),
    reason: z.string().describe("Kort: hva fra kjøleskapet den bruker"),
    missing: z.array(z.string()).describe("Viktige ingredienser som mangler"),
  })).describe("Inntil 6 av husstandens egne oppskrifter, best egnet først"),
  ideas: z.array(z.object({
    name: z.string(),
    description: z.string().describe("Én-to setninger om hvordan"),
  })).describe("Inntil 3 enkle idéer som ikke er i oppskriftslista"),
});

const client = new Anthropic();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

  try {
    const body = await req.json() as {
      mode: "analyser" | "forslag";
      images?: { media_type: string; data: string }[];
      items?: string[];
      recipes?: { id: string; name: string; meal: string; ings: string[] }[];
    };

    if (body.mode === "analyser") {
      const images = body.images || [];
      if (!images.length || images.length > 10) return reply({ error: "Send 1–10 bilder." }, 400);
      const response = await client.beta.messages.parse({
        model: "claude-opus-5-5",
        max_tokens: 16000,
        output_config: { effort: "medium", format: betaZodOutputFormat(Inventory) },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system:
          "Du hjelper en norsk husstand å se hva som er i kjøleskapet. Bildene er av samme kjøleskap fra ulike vinkler " +
          "(hyller, dør, skuffer), så samme vare kan synes på flere bilder: tell den bare én gang. " +
          "Ta med det du faktisk ser, og merk det du er usikker på. Ikke gjett på ting som ikke er synlige.",
        messages: [{
          role: "user",
          content: [
            ...images.map((img) => ({
              type: "image" as const,
              source: { type: "base64" as const, media_type: img.media_type as "image/jpeg", data: img.data },
            })),
            { type: "text" as const, text: `Her er ${images.length} bilde(r) av kjøleskapet. Hva er i det?` },
          ],
        }],
      });
      if (response.stop_reason === "refusal" || !response.parsed_output) {
        return reply({ error: "Klarte ikke å tolke bildene. Prøv igjen." }, 502);
      }
      return reply({ inventory: response.parsed_output });
    }

    if (body.mode === "forslag") {
      const items = body.items || [];
      if (!items.length) return reply({ error: "Kjøleskapet er tomt." }, 400);
      const recipes = (body.recipes || []).slice(0, 400);
      const response = await client.beta.messages.parse({
        model: "claude-opus-5-5",
        max_tokens: 16000,
        output_config: { effort: "medium", format: betaZodOutputFormat(Suggestions) },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system:
          "Du foreslår måltider for en norsk husstand ut fra hva de har i kjøleskapet. " +
          "Velg helst blant oppskriftene deres, og prioriter de som bruker mest av det som er i kjøleskapet. " +
          "Regn vanlige basisvarer (salt, pepper, olje, mel, sukker, krydder) som tilgjengelige.",
        messages: [{
          role: "user",
          content:
            `I kjøleskapet: ${items.join(", ")}\n\nOppskriftene våre (id | navn | måltid | ingredienser):\n` +
            recipes.map((r) => `${r.id} | ${r.name} | ${r.meal} | ${r.ings.join(", ")}`).join("\n"),
        }],
      });
      if (response.stop_reason === "refusal" || !response.parsed_output) {
        return reply({ error: "Klarte ikke å lage forslag. Prøv igjen." }, 502);
      }
      const ids = new Set(recipes.map((r) => r.id));
      const out = response.parsed_output;
      return reply({ suggestions: { ...out, fromRecipes: out.fromRecipes.filter((s) => ids.has(s.id)) } });
    }

    return reply({ error: "Ukjent mode." }, 400);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return reply({ error: "API-nøkkelen er feil eller mangler." }, 500);
    if (e instanceof Anthropic.RateLimitError) return reply({ error: "For mange forespørsler. Vent litt og prøv igjen." }, 429);
    if (e instanceof Anthropic.APIError) return reply({ error: `Feil fra Claude (${e.status}).` }, 502);
    return reply({ error: "Noe gikk galt: " + (e as Error).message }, 500);
  }
});
