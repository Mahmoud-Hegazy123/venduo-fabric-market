import { FIBERS } from "@/db/reference-data";

/*
 * Fabric composition as percentages, and everything derived from it: the main fibre, pure or
 * blended, natural or synthetic, elastane share. Suppliers only enter the percentages.
 */

export type FiberShare = { fiber: string; pct: number; recycled: boolean };

// Checked in order: nylon and elastane before polyester ("polyamide", "poly"), and polyester
// before viscose so "poly-viscose" counts both.
const MATCHERS: [string, RegExp][] = [
  // Mill abbreviations too: "98% COT – 2% EL", "75% COT-23%PES-2%EL", "CV" for viscose.
  ["elastane", /elastane|spandex|lycra|ليكرا|اسبندكس|إيلاستان|ايلاستان|\bel\b|\bea\b|\bpu\b/],
  ["nylon", /nylon|polyamide|نايلون|بولي ?أميد/],
  ["polyester", /polyester|\bpoly\b|\bpes\b|\bpet\b|بوليستر/],
  ["viscose", /viscose|rayon|\bvis\b|\bcv\b|فسكوز|فيسكوز|رايون/],
  ["modal", /modal|مودال/],
  ["lyocell", /lyocell|tencel|ليوسل|تنسل/],
  ["cotton", /cotton|\bcot\b|\bco\b|قطن|كوتون/],
  ["linen", /linen|flax|كتان|تيل/],
  ["wool", /wool|merino|صوف/],
  ["silk", /silk|حرير/],
  ["acrylic", /acrylic|أكريليك|اكريليك/],
];
const RECYCLED = /recycled|معاد تدوير|معاد تدويره/;

const fiberIn = (seg: string) => MATCHERS.find(([, re]) => re.test(seg))?.[0];

/** The fibre a word names, in Arabic or English ("قطن", "cotton", "ليكرا"), or null. */
export function fiberOf(word: string): string | null {
  return fiberIn(word.toLowerCase()) ?? null;
}

/**
 * Fibre conditions in search text. `min` = at least that share ("قطن 50%", "50% cotton");
 * `main` = the largest share ("قطن" on its own). Elastane on its own means any elastane.
 * Two or more fibres named without shares ("قطن بوليستر") mean a blend containing each.
 */
export type FiberCondition = { fiber: string; min?: number; main?: boolean };

let exactWords: { normalize: (s: string) => string; map: Map<string, string> } | null = null;

/** The fibre an exact word names ("قطن", "cotton"); "silky" is not silk. */
export function fiberWord(word: string, normalize: (s: string) => string) {
  if (exactWords?.normalize !== normalize) {
    exactWords = { normalize, map: new Map(FIBERS.flatMap(([key, en, ar, , syn]) => [en, ar, ...syn].map((t) => [normalize(t), key] as [string, string]))) };
  }
  return exactWords.map.get(word) ?? null;
}

export const fiberCondition = (fiber: string): FiberCondition => (fiber === "elastane" ? { fiber, min: 1 } : { fiber, main: true });

/** Takes fibre conditions out of normalised text; returns them and the text left over. */
export function extractFiberConditions(text: string, normalize: (s: string) => string): { rest: string; conds: FiberCondition[] } {
  const conds: FiberCondition[] = [];
  // A number right after a fibre is its share even without "%": "قطن 100" = 100% cotton.
  text = text.replace(/(^|\s)([^\s\d%]+)\s+(\d{1,3}(?:\.\d+)?)(?=\s|$)/g, (m, sp: string, word: string, n: string) =>
    fiberWord(word, normalize) && +n > 0 && +n <= 100 ? `${sp}${word} ${n}%` : m);
  const parts = text.split(/(\d+(?:\.\d+)?\s*%)/);
  if (parts.length > 1) {
    // "قطن 98%" names the fibre before each number; "98% cotton" after it.
    const lastWord = (seg: string) => seg.trim().split(" ").pop() ?? "";
    const firstWord = (seg: string) => seg.trim().split(" ")[0] ?? "";
    const fiberFirst = !!fiberOf(lastWord(parts[0]));
    for (let k = 1; k < parts.length; k += 2) {
      const side = fiberFirst ? k - 1 : k + 1;
      const word = fiberFirst ? lastWord(parts[side] ?? "") : firstWord(parts[side] ?? "");
      const fiber = word ? fiberOf(word) : null;
      if (!fiber) continue;
      conds.push({ fiber, min: Math.min(100, parseFloat(parts[k])) });
      parts[k] = " ";
      const at = fiberFirst ? parts[side].lastIndexOf(word) : parts[side].indexOf(word);
      parts[side] = parts[side].slice(0, at) + " " + parts[side].slice(at + word.length);
    }
  }
  const rest = (" " + parts.join(" ") + " ").replace(/(^|\s)([^\s\d%]+)(?=\s|$)/g, (m, sp: string, word: string) => {
    const fiber = fiberWord(word, normalize);
    if (!fiber || conds.some((c) => c.fiber === fiber)) return m;
    conds.push(fiberCondition(fiber));
    return sp + " ";
  });
  return { rest, conds: blendIfSeveral(conds) };
}

/** Several fibres named without shares can't all be the main one: read them as a blend. */
export function blendIfSeveral<T extends { main?: boolean; min?: number }>(conds: T[]) {
  const mains = conds.filter((c) => c.main);
  if (mains.length > 1) mains.forEach((c) => { c.main = false; c.min = 1; });
  return conds;
}

/** "98% cotton, 2% elastane", "قطن 95% ليكرا 5%", "92% recycled polyester, 8% elastane" → shares. */
export function parseFibers(text: string): FiberShare[] {
  // Arabic-Indic digits and the Arabic percent sign ("٣٥٪ بوليستر") read like their Latin forms.
  const t = text.toLowerCase().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٪/g, "%");
  // Split around percentages: ["", "98%", " cotton, ", "2%", " elastane"].
  const parts = t.split(/(\d+(?:\.\d+)?\s*%)/);
  // "قطن 98%" names the fibre before each number; "98% cotton" after it.
  const fiberFirst = !!fiberIn(parts[0]);
  const out: FiberShare[] = [];
  const add = (fiber: string, pct: number, recycled: boolean) => {
    const same = out.find((x) => x.fiber === fiber && x.recycled === recycled);
    if (same) same.pct += pct;
    else out.push({ fiber, pct, recycled });
  };
  for (let i = 1; i < parts.length; i += 2) {
    const seg = (fiberFirst ? parts[i - 1] : parts[i + 1]) ?? "";
    const fiber = fiberIn(seg);
    if (fiber) add(fiber, parseFloat(parts[i]), RECYCLED.test(seg));
  }
  // Fibres named without any percentage share what's left, e.g. "100% cotton" or just "cotton".
  const named = MATCHERS.filter(([f, re]) => re.test(t) && !out.some((x) => x.fiber === f)).map(([f]) => f);
  const left = Math.max(0, 100 - out.reduce((s, x) => s + x.pct, 0));
  named.forEach((f) => add(f, left / named.length, false));
  return out.filter((x) => x.pct > 0).sort((a, b) => b.pct - a.pct);
}

/** Shares as a map, e.g. {cotton: 98, elastane: 2}. Recycled and virgin fibre are added together. */
export function parseComposition(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of parseFibers(text)) out[s.fiber] = (out[s.fiber] ?? 0) + s.pct;
  return out;
}

const fiberName = Object.fromEntries(FIBERS.map(([key, en, ar]) => [key, { en: en.toLowerCase(), ar }]));
const fiberClass = Object.fromEntries(FIBERS.map(([key, , , cls]) => [key, cls]));

/** Text from shares: "95% cotton, 5% elastane" / "95% قطن، 5% ليكرا". */
export function compositionText(shares: FiberShare[], lang: "en" | "ar") {
  return [...shares]
    .sort((a, b) => b.pct - a.pct)
    .map((s) => {
      const name = fiberName[s.fiber]?.[lang] ?? s.fiber;
      const pct = `${+s.pct.toFixed(1)}%`;
      if (lang === "ar") return `${pct} ${name}${s.recycled ? " معاد تدويره" : ""}`;
      return `${pct} ${s.recycled ? "recycled " : ""}${name}`;
    })
    .join(lang === "ar" ? "، " : ", ");
}

export type CompositionSummary = {
  mainFiber: string | null;
  pure: boolean;
  /** natural / regenerated / synthetic when every fibre shares it, otherwise "blend". */
  fiberClass: "natural" | "regenerated" | "synthetic" | "blend" | null;
  elastanePct: number;
  recycledPct: number;
};

/** What the brand can filter and search on, derived from the shares. */
export function summarize(shares: FiberShare[]): CompositionSummary {
  if (!shares.length) return { mainFiber: null, pure: false, fiberClass: null, elastanePct: 0, recycledPct: 0 };
  const byFiber = new Map<string, number>();
  shares.forEach((s) => byFiber.set(s.fiber, (byFiber.get(s.fiber) ?? 0) + s.pct));
  const main = [...byFiber.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const classes = new Set([...byFiber.keys()].map((f) => fiberClass[f]));
  return {
    mainFiber: main,
    pure: byFiber.size === 1,
    fiberClass: classes.size === 1 ? ([...classes][0] as CompositionSummary["fiberClass"]) : "blend",
    elastanePct: byFiber.get("elastane") ?? 0,
    recycledPct: shares.filter((s) => s.recycled).reduce((t, s) => t + s.pct, 0),
  };
}
