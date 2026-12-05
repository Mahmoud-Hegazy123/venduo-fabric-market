import type { Extracted, InferenceLists } from "@/lib/fabric-inference";
import { ValidationError } from "../errors";

/*
 * Reads supplier catalogs (PDF pages, rendered to images in the browser) with Google Gemini and
 * returns what each fabric's pages say, in the shape lib/fabric-inference expects. Nothing is saved
 * here: the Venduo team reviews every draft before it becomes a fabric.
 * Needs GEMINI_API_KEY (Google AI Studio). GEMINI_MODEL picks the model.
 */

/** A page as an image, with the text the PDF itself holds for it (empty when the text is only in images). */
export type CatalogPage = { mime: "image/jpeg" | "image/png"; data: string; text?: string };

export function geminiConfigured() {
  return !!process.env.GEMINI_API_KEY;
}

const PROMPT = (lists: InferenceLists) => `You read fabric supplier catalogs (often Egyptian, in Arabic and English, sometimes with Arabic-Indic digits).
These images are the pages of one catalog, in order (page 1 first). When a page's own text was extracted from the PDF it is given below the images; trust it over what you read in the image, and read the images for text that is only in pictures.
Return every fabric product it describes. Skip covers, company profiles, contact pages and other pages that describe no fabric. Copy only what the pages show; use null when something is not shown. Never invent numbers, and never guess prices, stock or minimum orders.

For each fabric:
- nameEn, nameAr: the fabric's name as printed (e.g. "City" / "سيتي").
- pages: the page numbers (starting at 1) that describe this fabric.
- supplierRef: the supplier's article code for the fabric, if printed. A catalog or version number ("Version: 701") is not an article code.
- season: season or collection as printed, e.g. "Winter 2027".
- compositionText: the composition exactly as printed in English if available, e.g. "77% Cotton 20% Polyester 3% Lycra".
- fibers: the composition as fibre keys with percentages. Fibre keys: ${lists.fibers.map((f) => `${f.key} (${f.nameEn}/${f.nameAr})`).join(", ")}. Lycra and spandex are elastane.
- gsm: weight in grams per square metre ("G.S.M", "وزن", "جم").
- widthCm: width in cm ("Width", "عرض").
- metersPerKg: metres per kilo ("Meterage", "المد"), e.g. 1.7.
- shrinkagePct: shrinkage after washing in %, if printed ("Shrinkage", "انكماش", "شرينك").
- colors: every colour swatch shown, in order. code: the number printed under it. name: a printed colour name if any (e.g. "Off White"). group: the heading it sits under (e.g. "Light and Dark Blue colors"). hex: the swatch's colour sampled from the image as #rrggbb. limited: true when it sits under a "Limited Edition" heading. page and box: where the chip itself is ([ymin, xmin, ymax, xmax] on that page, each 0–1000), tight around the coloured area without its label.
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
          pages: { type: "ARRAY", items: { type: "INTEGER" } },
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
                page: { type: "INTEGER", nullable: true },
                box: { type: "ARRAY", items: { type: "INTEGER" } },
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

const PHOTOS_PROMPT = `These images are the pages of a fabric supplier catalog. List every photograph on the pages: a fabric swatch or close-up ("swatch"), a person or product made of the fabric ("model"), or a texture detail ("detail"). Skip logos, QR codes, flat colour chips, text and decorations.
For each: page (the page number, starting at 1), box ([ymin, xmin, ymax, xmax] of the photo on that page, each 0–1000), kind, and fabric (the name of the fabric it belongs to, if the page names one).`;

const PHOTOS_SCHEMA = {
  type: "OBJECT",
  properties: {
    photos: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          page: { type: "INTEGER" },
          box: { type: "ARRAY", items: { type: "INTEGER" } },
          kind: { type: "STRING", enum: ["swatch", "model", "detail"] },
          fabric: { type: "STRING", nullable: true },
        },
        required: ["page", "box", "kind"],
      },
    },
  },
  required: ["photos"],
};

/** The PDF's own text of each page that has some, as one text part. */
function pageTexts(pages: CatalogPage[]) {
  const text = pages.map((p, i) => (p.text?.trim() ? `--- Page ${i + 1} text ---\n${p.text.trim().slice(0, 6000)}` : "")).filter(Boolean).join("\n\n");
  return text ? [{ text }] : [];
}

type Reply = { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message?: string } } | null;

/**
 * One Gemini request with the catalog pages, retried when Google is busy (then on a second model)
 * and, when `thin` says the answer read almost nothing, once more with more thinking.
 */
async function askGemini<T>(key: string, prompt: string, schema: object, pages: CatalogPage[], parse: (json: unknown) => T, thin: (v: T) => boolean): Promise<T> {
  const models = [...new Set([process.env.GEMINI_MODEL || "gemini-3.5-flash", "gemini-flash-latest"])];
  let best: T | null = null;
  let lastError = "";
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }, ...pages.map((p) => ({ inline_data: { mime_type: p.mime, data: p.data } })), ...pageTexts(pages)] }],
          generationConfig: { temperature: 0, response_mime_type: "application/json", response_schema: schema, thinkingConfig: { thinkingLevel: best ? "high" : process.env.GEMINI_THINKING || "medium" } },
        }),
        signal: AbortSignal.timeout(55_000),
      }).catch((e: Error) => ({ ok: false, status: 504, statusText: e.message, json: async () => null }) as unknown as Response);
      const body = (await res.json().catch(() => null)) as Reply;
      if (!res.ok) {
        lastError = body?.error?.message ?? res.statusText;
        // Out of quota: retrying only uses more of it.
        if (/quota|billing/i.test(lastError)) {
          throw new ValidationError("The catalog reader's daily limit is used up (Gemini free plan). Try again tomorrow, or turn on billing in Google AI Studio for more.");
        }
        if (![429, 500, 503, 504].includes(res.status)) throw new ValidationError(`The catalog reader failed: ${lastError}`);
        continue;
      }
      try {
        const value = parse(JSON.parse(body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? ""));
        if (!thin(value)) return value;
        best = value;
      } catch {
        lastError = "unreadable answer";
      }
    }
  }
  if (best) return best;
  throw new ValidationError(`The catalog reader is busy, try again in a minute (${lastError})`);
}

/**
 * The fabrics a catalog's pages describe, with where their photos are. The data and the photos are
 * two requests run side by side: if the photos fail, the data still comes back.
 */
export async function readCatalogPages(pages: CatalogPage[], lists: InferenceLists): Promise<Extracted[]> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ValidationError("Reading PDF catalogs is not set up yet: GEMINI_API_KEY is missing on the server.");
  if (!pages.length) throw new ValidationError("The catalog has no pages");
  type Photo = { page: number; box: number[]; kind: "swatch" | "model" | "detail"; fabric?: string | null };
  const [data, photos] = await Promise.allSettled([
    askGemini(key, PROMPT(lists), SCHEMA(lists), pages, (j) => merge((j as { fabrics?: Extracted[] }).fabrics ?? []),
      (list) => !list.length || list.every((f) => !f.fibers?.length && !f.gsm && !f.colors?.length)),
    askGemini(key, PHOTOS_PROMPT, PHOTOS_SCHEMA, pages, (j) => ((j as { photos?: Photo[] }).photos ?? []).filter((p) => p.box?.length === 4), () => false),
  ]);
  if (data.status === "rejected") throw data.reason;
  const fabrics = data.value;
  const found = photos.status === "fulfilled" ? photos.value : [];
  // A photo goes to the fabric it names; unnamed photos go to the only fabric, or the first one.
  const norm = (t?: string | null) => (t ?? "").toLowerCase().trim();
  for (const p of found) {
    const target = fabrics.find((f) => p.fabric && [norm(f.nameEn), norm(f.nameAr)].includes(norm(p.fabric))) ?? fabrics[0];
    if (target) target.photos = [...(target.photos ?? []), { page: p.page, box: p.box, kind: p.kind }];
  }
  return fabrics;
}

/** Sometimes an answer spreads one fabric over several entries, one field each: entries without a name are folded into the named fabric before them. */
function merge(list: Extracted[]) {
  const out: Extracted[] = [];
  const has = (x: unknown) => x !== null && x !== undefined && !(Array.isArray(x) && !x.length) && x !== "";
  for (const f of list) {
    const target = f.nameEn || f.nameAr || !out.length ? null : out[out.length - 1];
    if (!target) { out.push({ ...f }); continue; }
    for (const [k, v] of Object.entries(f) as [keyof Extracted, unknown][]) if (has(v) && !has(target[k])) (target as Record<string, unknown>)[k] = v;
  }
  return out;
}
