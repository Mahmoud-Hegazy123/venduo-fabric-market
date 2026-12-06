import { z } from "zod";
import { CatalogIndex, isStretch, norm, parseQuery, priceRange } from "@/lib/brand/engine";
import type { Catalog } from "@/lib/catalog-types";
import { ValidationError } from "../errors";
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
  /** True if the brand already shared a photo in this conversation. */
  hasPhoto: z.boolean().optional(),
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

const BRIEF_DETAILS = ["garment", "season", "weight", "composition", "stretch", "colours", "quantity"] as const;
const NO_PHOTO_RE = /(معنديش|ما\s*عنديش|مش\s*عندي|ممعيش|معيش|مفيش|مافيش|بدون|من\s*غير|لا\s*يوجد)\s*(اي\s*)?(صوره|صور)|((don'?t|do\s*not)\s*have\s*(a\s*)?(photo|image|picture|pic|one)|no\s*(photo|image|picture|pic)|without\s*(a\s*)?(photo|image|picture|pic)|skip\s*photo)/i;

const PROMPT = (lang: "ar" | "en", catalog: string, transcript: string, hasImage: boolean, hasPhoto: boolean, noPhoto: boolean) => `You are Venduo's fabric advisor. Clothing brands in Egypt tell you what they are making and you suggest fabrics from Venduo's catalog below.

Reply in ${lang === "ar" ? "Egyptian Arabic: colloquial Cairo words (عاوز، كده، دي، إزاي، تمام), friendly and short; never Gulf or Levantine words like «يا هلا» or «شو»" : "English (friendly, short)"}. Keep the reply under 80 words.
- Understand what they are making: the garment, season, the feel they want, weight, stretch, colour, budget and quantity.${hasImage ? "\n- The brand sent a photo of the piece: say in one short sentence what you see (garment, likely knit or woven, weight, surface) and use it." : ""}
- Whenever you tell the user something important (a key point, warning, or recommendation), put that important line in **bold** using **...** on its own line.
${hasPhoto ? `- Suggest 1 to 4 fabrics that fit, only from the catalog, by their #id, each with one short reason in the reply's language. If nothing fits well, say so and suggest the closest.
- If an important detail is missing, ask one short question in "question" (not in "reply"), and still suggest what fits so far when you can. Leave "question" empty when you have what you need.
- The suggested fabrics appear as cards under your reply, with their names, prices and your reasons. So in the text don't list them, don't write their #ids and don't repeat prices: talk naturally (e.g. "these are the closest fits; the heaviest is the 420 GSM loopback").` : noPhoto ? `- The brand does NOT have a photo. NEVER ask for a photo again.
- Ask focused follow-up questions (one short question at a time in "question", not in "reply") to understand exactly what they need (garment, season, weight, composition, stretch, colours, quantity).
- Until at least 4 of those details are clear from the conversation, do NOT suggest fabrics yet — return an empty "fabrics" array ([]) and do not say you are showing fabrics below.
- Once 4 or more details are clear, suggest 1 to 4 fabrics that fit from the catalog by their #id, each with one short reason in the reply's language. The suggested fabrics appear as cards under your reply, so don't list them or write #ids in the text.` : `- The brand has NOT sent a photo yet. Do NOT suggest any fabrics yet — always return an empty "fabrics" array ([]).
- Acknowledge what they described in one short sentence, and in "question" ask them to upload a photo of the piece (using the "Add a photo" button) first before you suggest fabrics.
- Do NOT say you are showing or suggesting fabrics below.`}
- Never invent fabrics, prices, stock or lead times.
- quickReplies: ${hasPhoto || noPhoto ? "2 to 4 short things the brand might say next (in the reply's language), like answers to your question." : `return ["${lang === "ar" ? "معنديش صورة" : "I don't have a photo"}"].`}
- brief: what you know so far about what they need, in the reply's language, each 1 to 4 words, or null if the brand hasn't said it: title (a short name for the piece), garment, season, weight, composition, stretch, colours, quantity. Fill a field as soon as the brand mentions it in any message. Example: "هودي أسود للشتا قطن تقيل" → title "هودي شتوي تقيل", garment "هودي", season "شتا", weight "تقيل", composition "قطن", colours "أسود".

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

/**
 * The details the brand has said, read by the site's own search reader (no AI): fills what the model
 * leaves empty, so the progress at the top stays right even when the model skips a field.
 */
function briefFromText(catalog: Catalog, texts: string[], lang: "ar" | "en"): Partial<AssistantBrief> {
  const idx = new CatalogIndex(catalog);
  const all = texts.join(" \n ");
  const conds = parseQuery(idx, all).C;
  const pick = (x: { nameEn: string; nameAr: string } | undefined) => (x ? (lang === "ar" ? x.nameAr : x.nameEn) : null);
  const first = (type: string) => conds.find((c) => c.type === type);
  const words = norm(all);
  // Colours only when their name is really in the text (the reader also matches near spellings).
  const colours = [...new Set(conds.filter((c) => c.type === "col").map((c) => catalog.colors.find((x) => x.key === c.val)).filter((x) => x && [x.nameEn, x.nameAr].some((n) => words.includes(norm(n)))))];
  const season = first("season")?.val;
  const weight = first("gsm") ? `${first("gsm")!.val} ${lang === "ar" ? "جم" : "GSM"}` : ({ heavy: lang === "ar" ? "تقيل" : "Heavy", light: lang === "ar" ? "خفيف" : "Light", medium: lang === "ar" ? "متوسط" : "Medium" } as Record<string, string>)[String(first("weight")?.val)] ?? null;
  const qty = first("qty");
  // "من غير استرتش" / "no stretch": the reader sees the word, not the "no".
  const noStretch = /(من غير|بدون|مش|مفيش|من غيره|no|without|non)[\s-]*(أي\s*)?(استرتش|استرتشي|ليكرا|stretch|lycra)/i.test(all);
  const stretch = noStretch ? "false" : first("stretch")?.val;
  return {
    garment: pick(catalog.garments.find((g) => g.key === first("prod")?.val)),
    season: season === "winter" ? (lang === "ar" ? "شتا" : "Winter") : season === "summer" ? (lang === "ar" ? "صيف" : "Summer") : null,
    weight,
    composition: pick(catalog.fibers.find((f) => f.key === first("fiber")?.val)),
    stretch: stretch === undefined ? null : stretch === "true" ? (lang === "ar" ? "استرتش" : "Stretch") : (lang === "ar" ? "من غير استرتش" : "No stretch"),
    colours: colours.length ? colours.map((c) => pick(c)).join(lang === "ar" ? "، " : ", ") : null,
    // A number with kilos or metres, with "under / over / between" kept as said ("أقل من 100 كيلو").
    quantity: qty ? `${qty.val} ${qty.unit === "kg" ? (lang === "ar" ? "كيلو" : "kg") : (lang === "ar" ? "متر" : "m")}`
      : all.match(/((أقل من|أكتر من|اكتر من|أكثر من|حوالي|من)\s*)?\d[\d,.]*\s*(لـ|ل|الى|إلى|-|to)?\s*\d*[\d,.]*\s*(كيلو|كيلوجرام|كجم|kg|kilos?|متر|مترات|meters?|m\b)/i)?.[0].trim() ?? null,
  };
}

/** The question to ask about the first detail still missing, with answers to tap. */
function nextQuestion(brief: AssistantBrief, lang: "ar" | "en"): { question: string; answers: string[] } | null {
  const ar = lang === "ar";
  const q: Record<string, [string, string, string[], string[]]> = {
    garment: ["القطعة دي إيه بالظبط؟", "What piece is it exactly?", ["تيشيرت", "هودي", "بنطلون", "جاكيت"], ["T-shirt", "Hoodie", "Trousers", "Jacket"]],
    season: ["هتتلبس في أنهي موسم؟", "Which season is it for?", ["شتا", "صيف", "طول السنة"], ["Winter", "Summer", "All year"]],
    weight: ["عاوز الخامة تقيلة ولا خفيفة؟", "Heavy or light fabric?", ["تقيلة", "متوسطة", "خفيفة"], ["Heavy", "Medium", "Light"]],
    composition: ["تحب الخامة قطن 100% ولا مخلوطة؟", "Pure cotton or a blend?", ["قطن 100%", "قطن وبوليستر", "مش فارقة"], ["100% cotton", "Cotton and polyester", "Either"]],
    colours: ["محتاج أنهي ألوان؟", "Which colours do you need?", ["أسود", "أبيض", "كحلي", "رمادي"], ["Black", "White", "Navy", "Grey"]],
    quantity: ["محتاج كمية قد إيه تقريباً؟", "Roughly how much do you need?", ["أقل من 100 كيلو", "من 100 لـ 300 كيلو", "أكتر من 300 كيلو"], ["Under 100 kg", "100 to 300 kg", "Over 300 kg"]],
    stretch: ["محتاجها استرتش؟", "Do you need stretch?", ["أيوه استرتش", "من غير استرتش"], ["Yes, stretch", "No stretch"]],
  };
  const key = (["garment", "season", "weight", "composition", "colours", "quantity", "stretch"] as const).find((k) => !brief[k]);
  if (!key) return null;
  const [qa, qe, aa, ae] = q[key];
  return { question: ar ? qa : qe, answers: ar ? aa : ae };
}

/** The assistant's next message: a short reply, up to four fabrics from the catalog, and quick replies. */
export async function askAssistant(input: AssistantInput): Promise<AssistantReply> {
  const catalog = await getCatalogSnapshot();
  const known = new Set(catalog.fabrics.map((f) => f.id));
  const userTexts = input.messages.filter((m) => m.role === "user").map((m) => m.text);
  const hasPhoto = Boolean(input.image || input.hasPhoto);
  const noPhoto = !hasPhoto && userTexts.some((t) => NO_PHOTO_RE.test(norm(t)));
  // The last messages are enough to follow the conversation and keep the request small.
  const transcript = input.messages.slice(-12).map((m) => `${m.role === "user" ? "Brand" : "You"}: ${m.text}${m.fabricIds?.length ? ` [suggested #${m.fabricIds.join(", #")}]` : ""}`).join("\n");
  const out = await askGemini<AssistantReply>(
    geminiKey(),
    PROMPT(input.lang, catalogLines(catalog), transcript, !!input.image, hasPhoto, noPhoto),
    SCHEMA,
    input.image ? [{ mime: input.image.mime, data: input.image.data }] : [],
    (j) => j as AssistantReply,
    () => false,
    "low",
    // A chat can't wait long: a fast light model first (about a second), the others if it's busy.
    30_000,
    ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", process.env.GEMINI_MODEL || "gemini-3.5-flash"],
  ).catch((err: unknown) => {
    const text = err instanceof Error ? err.message : "";
    if (/daily limit/i.test(text)) throw new ValidationError("The fabric assistant has reached today's limit. Try again tomorrow.");
    throw new ValidationError("The fabric assistant is busy right now. Try again in a minute.");
  });
  const seen = new Set<number>();
  const clean = (v: unknown) => (typeof v === "string" && v.trim() && !/^(null|none|unknown|غير معروف)$/i.test(v.trim()) ? v.trim() : null);
  const b = (out.brief ?? {}) as Partial<AssistantBrief>;
  const said = briefFromText(catalog, userTexts, input.lang);
  // What the brand's own words say first (reliable); the model fills only what the reader missed,
  // when its value is short and clear.
  const field = (k: keyof AssistantBrief) => { const v = clean(b[k]); return said[k] ?? (v && v.length <= 30 && v.split(/\s+/).length <= 4 ? v : null); };
  const brief: AssistantBrief = { title: clean(b.title) && clean(b.title)!.length <= 40 ? clean(b.title) : said.garment ?? null, garment: field("garment"), season: field("season"), weight: field("weight"), composition: field("composition"), stretch: field("stretch"), colours: field("colours"), quantity: field("quantity") };
  const knownCount = BRIEF_DETAILS.filter((k) => Boolean(brief[k])).length;
  // Ask for a photo first; if the user says they don't have one, stop asking for photos and gather at least 4 details before suggesting.
  const asked = clean(out.question);
  if (!hasPhoto && !noPhoto) {
    const photoAsk = input.lang === "ar"
      ? "ممكن تبعتلي صورة للقطعة الأول عشان أرشحلك أنسب قماش؟"
      : "Could you add a photo of the piece first so I can suggest the best fabric?";
    return {
      reply: String(out.reply ?? "").trim(),
      question: asked ?? photoAsk,
      brief,
      fabrics: [],
      quickReplies: [input.lang === "ar" ? "معنديش صورة" : "I don't have a photo"],
    };
  }
  const canSuggest = hasPhoto || knownCount >= 4;
  // No question from the model: ask about the first missing detail, with answers to pick from.
  const follow = asked ? null : nextQuestion(brief, input.lang);
  return {
    reply: String(out.reply ?? "").trim(),
    question: asked ?? follow?.question ?? null,
    brief,
    fabrics: canSuggest
      ? (out.fabrics ?? []).filter((f) => known.has(f.id) && !seen.has(f.id) && seen.add(f.id)).slice(0, 4).map((f) => ({ id: f.id, why: String(f.why ?? "").trim() }))
      : [],
    quickReplies: follow ? follow.answers : (out.quickReplies ?? []).map((q) => String(q).trim()).filter(Boolean).slice(0, 4),
  };
}
