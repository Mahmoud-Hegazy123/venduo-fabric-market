import { extractFiberConditions } from "@/lib/composition";
import type { FabricFilters } from "@/lib/filters";
import { FIBERS } from "@/db/reference-data";
import { searchWords, stripPrefixes } from "@/lib/search-words";

/*
 * Turns free text such as "جينز اسود استرتش 12 أونصة" into filters.
 * Understands Arabic and English market names, numbers with units, and price limits.
 * Words it can't place become text terms matched against names and composition.
 */

export type QueryChip = { type: string; value: string; text: string };
export type ParsedQuery = { filters: FabricFilters; terms: string[]; chips: QueryChip[] };

/** Extra words known at request time (section, supplier, colour and garment names from the database). */
export type Vocabulary = { words: string[]; type: string; value: string }[];

const STOP = new Set(
  ["for", "fabric", "fabrics", "the", "a", "of", "with", "in", "and", "to", "i", "need", "want",
   "قماش", "قماشه", "اقمشه", "لل", "ل", "عايز", "محتاج", "عاوز", "و", "في", "من", "بتاع", "علشان", "عشان"].map(normalize),
);

export function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "") // diacritics and tatweel
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/٪/g, "%")
    .replace(/\s+/g, " ")
    .trim();
}

const NUMBER_RULES: { re: RegExp; apply: (n: number, f: FabricFilters) => QueryChip }[] = [
  {
    re: /(\d+(?:\.\d+)?)\s*(?:oz|ounce|اونصه|اونص|اوقيه)/,
    apply: (n, f) => {
      const gsm = Math.round(n * 33.9);
      f.gsmMin = gsm - 34;
      f.gsmMax = gsm + 34;
      return { type: "oz", value: String(n), text: `${n} oz` };
    },
  },
  {
    re: /(\d+)\s*(?:gsm|g|gr|جرام|جم|غرام|جرامات)\b/,
    apply: (n, f) => {
      f.gsmMin = Math.round(n * 0.9);
      f.gsmMax = Math.round(n * 1.1);
      return { type: "gsm", value: String(n), text: `${n} gsm` };
    },
  },
  {
    re: /(\d+)\s*(?:cm|سم|سنتي|سنتيمتر)\b/,
    apply: (n, f) => {
      f.widthMin = n - 5;
      f.widthMax = n + 5;
      return { type: "width", value: String(n), text: `${n} cm` };
    },
  },
  {
    re: /(?:under|below|less than|max|تحت|اقل من|لحد|ب?حد اقصي)\s*(\d+)\s*(?:egp|le|جنيه|ج)?/,
    apply: (n, f) => {
      f.priceMax = n;
      return { type: "priceMax", value: String(n), text: `≤ ${n}` };
    },
  },
  {
    re: /(\d+)\s*(?:kg|kilo|كيلو|كجم|ك|m|meter|metre|متر|م)\b/,
    apply: (n, f) => {
      f.quantity = n;
      return { type: "quantity", value: String(n), text: String(n) };
    },
  },
];

function baseVocabulary(): Vocabulary {
  return searchWords();
}

function applyWord(type: string, value: string, f: FabricFilters) {
  const push = (key: "colors" | "suppliers" | "supply" | "fabricTypes" | "finishStates" | "performance", v: string) => {
    const list = (f[key] as string[] | undefined) ?? [];
    if (!list.includes(v)) (f as Record<string, unknown>)[key] = [...list, v];
  };
  switch (type) {
    case "section": f.section = value; break;
    case "type": push("fabricTypes", value); break;
    case "prod": f.garment = value; break;
    case "col": push("colors", value); break;
    case "sup": push("suppliers", value); break;
    case "av": push("supply", value); break;
    case "stype": f.supplierType = value as "mill" | "trader"; break;
    case "stretch": f.stretch = true; break;
    case "season":
    case "weight":
      if (value === "heavy" || value === "winter") f.gsmMin = Math.max(f.gsmMin ?? 0, 280);
      else f.gsmMax = Math.min(f.gsmMax ?? 9999, 180);
      break;
    case "sheen": f.attrs = { ...f.attrs, sheen: [value] }; break;
    case "cheap": f.sort = "price_asc"; break;
    case "soft": break; // a feel, used by the brand screens' ranking only
    case "attr":
      if (value === "sanf") f.sanforized = true;
      else if (value === "rfd") push("finishStates", "rfd");
      else if (value === "recycled") f.recycled = true;
      else push("performance", value);
      break;
    default: return false;
  }
  return true;
}

export function parseQuery(raw: string, extra: Vocabulary = []): ParsedQuery {
  const filters: FabricFilters = {};
  const chips: QueryChip[] = [];
  const vocabulary = [...baseVocabulary(), ...extra];
  const known = new Set([...vocabulary.flatMap((e) => e.words), ...FIBERS.flatMap(([, en, ar, , syn]) => [en, ar, ...syn])].flatMap((w) => normalize(w).split(" ")));
  let text = ` ${stripPrefixes(normalize(raw), known)} `;

  // Fibres first (same reading as the brand screens): "قطن 50%", "قطن 100%", "قطن" on its own.
  const fibers = extractFiberConditions(text, normalize);
  text = fibers.rest;
  if (fibers.conds.length) {
    filters.fiberShares = fibers.conds;
    for (const c of fibers.conds) chips.push({ type: "fiber", value: c.fiber, text: c.main ? c.fiber : `${c.fiber} ≥ ${c.min}%` });
  }

  for (const rule of NUMBER_RULES) {
    const m = text.match(rule.re);
    if (!m) continue;
    chips.push(rule.apply(Number(m[1]), filters));
    text = text.replace(m[0], " ");
  }

  // Longest phrases first, so "french terry" wins over "terry".
  const entries = vocabulary
    .flatMap((e) => e.words.map((w) => ({ word: normalize(w), original: w, type: e.type, value: e.value })))
    .filter((e) => e.word.length > 1)
    .sort((a, b) => b.word.length - a.word.length);

  for (const e of entries) {
    const re = new RegExp(`(^|\\s)${escapeRe(e.word)}(?=\\s|$)`);
    if (!re.test(text)) continue;
    if (applyWord(e.type, e.value, filters)) chips.push({ type: e.type, value: e.value, text: e.original });
    text = text.replace(re, " ");
  }

  const terms = text.split(" ").filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w));
  return { filters, terms, chips };
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
