import { z } from "zod";
import { CatalogIndex, isStretch, priceRange } from "@/lib/brand/engine";
import type { Catalog } from "@/lib/catalog-types";
import { askGemini, geminiKey } from "./catalog-pdf";
import { getCatalogSnapshot } from "./catalog-snapshot";

/*
 * The fabric assistant: a brand describes what it is making (in words, or with a photo of the piece)
 * and gets fabric suggestions from the live catalog, with a reason for each. The model only sees a
 * short summary of each fabric and may only suggest fabrics from it; anything else is dropped. Prices,
 * stock and lead times are never made up: the cards show the catalog's own values.
 */

export const assistantInput = z.object({
  lang: z.enum(["ar", "en"]),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(2000), fabricIds: z.array(z.number().int()).max(4).optional() }))
    .min(1)
    .max(30),
  /** A photo of the piece the brand wants to make, with its latest message. */
  image: z.object({ mime: z.enum(["image/jpeg", "image/png"]), data: z.string().min(100).max(3_000_000) }).nullable().optional(),
});
export type AssistantInput = z.infer<typeof assistantInput>;

/** What the assistant has understood so far; null = not known yet. Drives the progress on the page. */
export type AssistantBrief = {
  title: string | null;
  garment: string | null;
  season: string | null;
  weight: string | null;
  composition: string | null;
  stretch: string | null;
  colours: string | null;
  quantity: string | null;
};

export type AssistantReply = { reply: string; question: string | null; fabrics: { id: number; why: string }[]; quickReplies: string[]; brief: AssistantBrief };

/** One line per fabric: what the model needs to judge fit, nothing more. */
function catalogLines(catalog: Catalog) {
  const idx = new CatalogIndex(catalog);
  const name = (list: { key: string; nameEn: string }[], key: string | null) => list.find((x) => x.key === key)?.nameEn ?? key ?? "?";
  return catalog.fabrics.map((f) => {
    const range = priceRange(f);
    const price = range ? `${range.lo === range.hi ? range.lo : `${range.lo}-${range.hi}`} EGP/${f.unit}` : "ask for price";
    // A dozen colour names are enough to judge fit; long lists only slow the reply down.
    const names = f.col.map((k) => name(catalog.colors, k));
    const colours = names.slice(0, 12).join(", ") + (names.length > 12 ? ` and ${names.length - 12} more` : "");
    return [
      `#${f.id} ${f.nameEn}${f.nameAr && f.nameAr !== f.nameEn ? ` (${f.nameAr})` : ""}`,
      `type: ${name(catalog.fabricTypes, f.fabricType)}`,
      `${f.gsm} gsm, ${f.w} cm`,
      f.compEn || "",
      isStretch(f) ? "stretch" : "no stretch",
      `suits: ${f.prod.map((g) => name(catalog.garments, g)).join(", ") || "-"}`,
      `colours (${f.variants.length || f.col.length}): ${colours}`,
      price,
      `min order ${f.moq || 0} ${f.unit}`,
      f.av === "regular" ? "restocked" : f.av === "limited" ? "restock not confirmed" : "one-off batch",
      `supplier: ${idx.supplier(f.sup)?.nameEn ?? "?"}`,
    ].filter(Boolean).join(" | ");
  }).join("\n");
}

const PROMPT = (lang: "ar" | "en", catalog: string, transcript: string, hasImage: boolean) => `You are Venduo's fabric advisor. Clothing brands in Egypt tell you what they are making and you suggest fabrics from Venduo's catalog below.

Reply in ${lang === "ar" ? "Egyptian Arabic (colloquial, friendly, short)" : "English (friendly, short)"}. Keep the reply under 80 words.
- Understand what they are making: the garment, season, the feel they want, weight, stretch, colour, budget and quantity.${hasImage ? "\n- The brand sent a photo of the piece: say in one short sentence what you see (garment, likely knit or woven, weight, surface) and use it." : ""}
- Suggest 1 to 4 fabrics that fit, only from the catalog, by their #id, each with one short reason in the reply's language. If nothing fits well, say so and suggest the closest.
- If an important detail is missing, ask one short question in "question" (not in "reply"), and still suggest what fits so far when you can. Leave "question" empty when you have what you need.
- The suggested fabrics appear as cards under your reply, with their names, prices and your reasons. So in the text don't list them, don't write their #ids and don't repeat prices: talk naturally (e.g. "these are the closest fits; the heaviest is the 420 GSM loopback").
- Never invent fabrics, prices, stock or lead times.
- quickReplies: 2 to 4 short things the brand might say next (in the reply's language), like answers to your question.
- brief: what you know so far about what they need, in the reply's language, each a few words or null if not known yet: title (a short name for the piece, e.g. "Heavy winter hoodie"), garment, season, weight, composition, stretch, colours, quantity.

Catalog (one fabric per line):
${catalog}

Conversation so far:
${transcript}`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    reply: { type: "STRING" },
    question: { type: "STRING", nullable: true },
    brief: {
      type: "OBJECT",
      properties: Object.fromEntries(["title", "garment", "season", "weight", "composition", "stretch", "colours", "quantity"].map((k) => [k, { type: "STRING", nullable: true }])),
    },
    fabrics: { type: "ARRAY", items: { type: "OBJECT", properties: { id: { type: "INTEGER" }, why: { type: "STRING" } }, required: ["id", "why"] } },
    quickReplies: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["reply", "fabrics", "quickReplies", "brief"],
};

/** The assistant's next message: a short reply, up to four fabrics from the catalog, and quick replies. */
export async function askAssistant(input: AssistantInput): Promise<AssistantReply> {
  const catalog = await getCatalogSnapshot();
  const known = new Set(catalog.fabrics.map((f) => f.id));
  // The last messages are enough to follow the conversation and keep the request small.
  const transcript = input.messages.slice(-12).map((m) => `${m.role === "user" ? "Brand" : "You"}: ${m.text}${m.fabricIds?.length ? ` [suggested #${m.fabricIds.join(", #")}]` : ""}`).join("\n");
  const out = await askGemini(
    geminiKey(),
    PROMPT(input.lang, catalogLines(catalog), transcript, !!input.image),
    SCHEMA,
    input.image ? [{ mime: input.image.mime, data: input.image.data }] : [],
    (j) => j as AssistantReply,
    () => false,
    "low",
    // A chat can't wait long: a slow model gives way to the other one.
    55_000,
  );
  const seen = new Set<number>();
  const clean = (v: unknown) => (typeof v === "string" && v.trim() && !/^(null|none|unknown|غير معروف)$/i.test(v.trim()) ? v.trim() : null);
  const b = (out.brief ?? {}) as Partial<AssistantBrief>;
  return {
    reply: String(out.reply ?? "").trim(),
    question: clean(out.question),
    brief: { title: clean(b.title), garment: clean(b.garment), season: clean(b.season), weight: clean(b.weight), composition: clean(b.composition), stretch: clean(b.stretch), colours: clean(b.colours), quantity: clean(b.quantity) },
    fabrics: (out.fabrics ?? []).filter((f) => known.has(f.id) && !seen.has(f.id) && seen.add(f.id)).slice(0, 4).map((f) => ({ id: f.id, why: String(f.why ?? "").trim() })),
    quickReplies: (out.quickReplies ?? []).map((q) => String(q).trim()).filter(Boolean).slice(0, 4),
  };
}
