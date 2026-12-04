import type { Extracted, InferenceLists } from "@/lib/fabric-inference";
import { ValidationError } from "../errors";

/*
 * Reads supplier catalogs (PDF pages, rendered to images in the browser) with Google Gemini and
 * returns what each fabric's pages say, in the shape lib/fabric-inference expects. Nothing is saved
 * here: the Venduo team reviews every draft before it becomes a fabric.
 * Needs GEMINI_API_KEY (Google AI Studio). GEMINI_MODEL picks the model.
 */

export type CatalogPage = { mime: "image/jpeg" | "image/png"; data: string };

export function geminiConfigured() {
  return !!process.env.GEMINI_API_KEY;
}

const PROMPT = (lists: InferenceLists) => `You read fabric supplier catalogs (often Egyptian, in Arabic and English, sometimes with Arabic-Indic digits).
These images are the pages of one catalog. Return every fabric it describes. Copy only what the pages show; use null when something is not shown. Never invent numbers.

For each fabric:
- nameEn, nameAr: the fabric's name as printed (e.g. "City" / "سيتي").
- supplierRef: the supplier's article code for the fabric, if printed. A catalog or version number ("Version: 701") is not an article code.
- season: season or collection as printed, e.g. "Winter 2027".
- compositionText: the composition exactly as printed in English if available, e.g. "77% Cotton 20% Polyester 3% Lycra".
- fibers: the composition as fibre keys with percentages. Fibre keys: ${lists.fibers.map((f) => `${f.key} (${f.nameEn}/${f.nameAr})`).join(", ")}. Lycra and spandex are elastane.
- gsm: weight in grams per square metre ("G.S.M", "وزن", "جم").
- widthCm: width in cm ("Width", "عرض").
- metersPerKg: metres per kilo ("Meterage", "المد"), e.g. 1.7.
- shrinkagePct: shrinkage after washing in %, if printed ("Shrinkage", "انكماش", "شرينك").
- colors: every colour swatch shown, in order. code: the number printed under it. name: a printed colour name if any (e.g. "Off White"). group: the heading it sits under (e.g. "Light and Dark Blue colors"). hex: the swatch's colour sampled from the image as #rrggbb. limited: true when it sits under a "Limited Edition" heading.
- garments: garment keys matching the product photos in the catalog. Garment keys: ${lists.garments.map((g) => `${g.key} (${g.nameEn})`).join(", ")}. Sweatshirts count as hoodies.
- fabricTypeGuesses: up to 3 fabric type keys this fabric most likely is, best first, judged from the construction, weight, composition, texture close-ups and the garments. Fabric type keys: ${lists.fabricTypes.map((t) => `${t.key} (${t.nameEn}, ${t.construction}${t.terms?.length ? `; also called ${t.terms.slice(0, 6).join(", ")}` : ""})`).join(", ")}. A catalog giving "metres per kilo" is a knit. A smooth, double-faced knit ("double jersey") is interlock; brushed inside is melton; small loops inside is french_terry.`;

const SCHEMA = (lists: InferenceLists) => ({
  type: "OBJECT",
  properties: {
    fabrics: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          nameEn: { type: "STRING", nullable: true },
          nameAr: { type: "STRING", nullable: true },
          supplierRef: { type: "STRING", nullable: true },
          season: { type: "STRING", nullable: true },
          compositionText: { type: "STRING", nullable: true },
          fibers: {
            type: "ARRAY",
            items: { type: "OBJECT", properties: { fiber: { type: "STRING", enum: lists.fibers.map((f) => f.key) }, pct: { type: "NUMBER" } }, required: ["fiber", "pct"] },
          },
          gsm: { type: "NUMBER", nullable: true },
          widthCm: { type: "NUMBER", nullable: true },
          metersPerKg: { type: "NUMBER", nullable: true },
          shrinkagePct: { type: "NUMBER", nullable: true },
          colors: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                code: { type: "STRING", nullable: true },
                name: { type: "STRING", nullable: true },
                group: { type: "STRING", nullable: true },
                hex: { type: "STRING", nullable: true },
                limited: { type: "BOOLEAN", nullable: true },
              },
            },
          },
          garments: { type: "ARRAY", items: { type: "STRING", enum: lists.garments.map((g) => g.key) } },
          fabricTypeGuesses: { type: "ARRAY", items: { type: "STRING", enum: lists.fabricTypes.map((t) => t.key) } },
        },
      },
    },
  },
  required: ["fabrics"],
});

/** The fabrics a catalog's pages describe. Throws a readable error when the reader fails. */
export async function readCatalogPages(pages: CatalogPage[], lists: InferenceLists): Promise<Extracted[]> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ValidationError("Reading PDF catalogs is not set up yet: GEMINI_API_KEY is missing on the server.");
  if (!pages.length) throw new ValidationError("The catalog has no pages");
  // Busy or rate-limited answers are usually brief: retry, then try a second model. An answer that
  // read almost nothing (it happens) is retried with more thinking.
  const models = [...new Set([process.env.GEMINI_MODEL || "gemini-3.5-flash", "gemini-flash-latest"])];
  const ask = (model: string, thinkingLevel: string) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: PROMPT(lists) }, ...pages.map((p) => ({ inline_data: { mime_type: p.mime, data: p.data } }))] }],
        generationConfig: { temperature: 0, response_mime_type: "application/json", response_schema: SCHEMA(lists), thinkingConfig: { thinkingLevel } },
      }),
      signal: AbortSignal.timeout(50_000),
    });
  type Reply = { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message?: string } } | null;
  // Sometimes an answer spreads one fabric over several entries, one field each: entries without a
  // name are folded into the named fabric before them (or the first one).
  const merge = (list: Extracted[]) => {
    const out: Extracted[] = [];
    for (const f of list) {
      const named = !!(f.nameEn || f.nameAr);
      const target = named || !out.length ? null : out[out.length - 1];
      if (!target) { out.push({ ...f }); continue; }
      for (const [k, v] of Object.entries(f) as [keyof Extracted, unknown][]) {
        const has = (x: unknown) => x !== null && x !== undefined && !(Array.isArray(x) && !x.length) && x !== "";
        if (has(v) && !has(target[k])) (target as Record<string, unknown>)[k] = v;
      }
    }
    // A first entry without a name took the others in; give it a name if a later one had one.
    return out.filter((f, i) => i === 0 || f.nameEn || f.nameAr);
  };
  const thin = (list: Extracted[]) => !list.length || list.every((f) => !f.fibers?.length && !f.gsm && !f.colors?.length);
  let best: Extracted[] | null = null;
  let lastError = "";
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
      const res = await ask(model, best ? "high" : process.env.GEMINI_THINKING || "medium").catch((e: Error) => ({ ok: false, status: 504, json: async () => ({ error: { message: e.message } }) }) as unknown as Response);
      const body = (await res.json().catch(() => null)) as Reply;
      if (!res.ok) {
        lastError = body?.error?.message ?? res.statusText;
        if (![429, 500, 503, 504].includes(res.status)) throw new ValidationError(`The catalog reader failed: ${lastError}`);
        continue;
      }
      const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      let fabrics: Extracted[];
      try {
        fabrics = merge((JSON.parse(text) as { fabrics?: Extracted[] }).fabrics ?? []);
      } catch {
        lastError = "unreadable answer";
        continue;
      }
      if (!thin(fabrics)) return fabrics;
      best = fabrics;
    }
  }
  if (best) return best;
  throw new ValidationError(`The catalog reader is busy, try again in a minute (${lastError})`);
}
