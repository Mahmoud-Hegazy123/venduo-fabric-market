/*
 * Matching a supplier price list's rows to that supplier's fabrics and open catalog drafts, by name
 * or article code, with Arabic spelling differences ironed out. Pure functions: the server runs them
 * when a price list is read or reopened.
 */

/** A fabric or draft a row can match. */
export type MatchTarget = { kind: "fabric" | "draft"; id: number; nameAr: string; nameEn: string; supplierRef: string | null; gsm: number | null; widthCm: number | null; price: number | null; isTrim?: boolean };
export type RowMatch = { kind: "fabric" | "draft"; id: number; name: string; confidence: "exact" | "fuzzy"; score: number; currentPrice: number | null } | null;

// Common Egyptian spellings of the same fabric word, read as one.
const VARIANTS: [RegExp, string][] = [
  [/سترايب|ستراب|ستريبس/g, "ستريب"],
  [/فرينش|فرانش/g, "فرنش"],
  [/ملتون/g, "ميلتون"],
  [/انترلوك|انتر لوك/g, "انترلوك"],
  [/جيرسيه|جيرسي/g, "جيرسي"],
  [/stripes/g, "stripe"],
  [/milton/g, "melton"],
];

/** A name in a form two spellings of it share: no stretched letters, diacritics or punctuation. */
export function normalizeFabricName(s: string | null | undefined) {
  let t = (s ?? "").toLowerCase()
    .replace(/[ـً-ْٰ]/g, "") // tatweel and diacritics
    .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
  for (const [re, to] of VARIANTS) t = t.replace(re, to);
  return t;
}

/** Similarity of two normalised names, 0..1 (letter pairs in common, Dice). */
function similarity(a: string, b: string) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const pairs = (s: string) => { const out: string[] = []; const t = s.replace(/\s/g, ""); for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2)); return out; };
  const pa = pairs(a), pb = pairs(b);
  if (!pa.length || !pb.length) return 0;
  const left = [...pb];
  let common = 0;
  for (const p of pa) { const k = left.indexOf(p); if (k >= 0) { common++; left.splice(k, 1); } }
  return (2 * common) / (pa.length + pb.length);
}

/**
 * The best target for a row: an exact name or code match first, then the closest name (at least 80%
 * alike), helped when weight or width agree. Saved fabrics win a tie over drafts.
 */
export function matchRow(row: { nameAr: string | null; nameEn: string | null; supplierRef: string | null; gsm: number | null; widthCm: number | null }, targets: MatchTarget[]): RowMatch {
  const names = [row.nameAr, row.nameEn].map(normalizeFabricName).filter(Boolean);
  const ref = normalizeFabricName(row.supplierRef);
  let best: { t: MatchTarget; score: number; exact: boolean } | null = null;
  for (const t of targets) {
    const tNames = [t.nameAr, t.nameEn].map(normalizeFabricName).filter(Boolean);
    const exact = (!!ref && ref === normalizeFabricName(t.supplierRef)) || names.some((n) => tNames.includes(n));
    let score = exact ? 1 : Math.max(0, ...names.flatMap((n) => tNames.map((m) => similarity(n, m))));
    if (!exact) {
      if (row.gsm && t.gsm && Math.abs(row.gsm - t.gsm) / t.gsm <= 0.15) score += 0.05;
      if (row.widthCm && t.widthCm && Math.abs(row.widthCm - t.widthCm) <= 10) score += 0.03;
    }
    const better = !best || score > best.score + 1e-9 || (Math.abs(score - best.score) < 1e-9 && t.kind === "fabric" && best.t.kind === "draft");
    if (better && (exact || score >= 0.8)) best = { t, score: Math.min(1, score), exact };
  }
  return best ? { kind: best.t.kind, id: best.t.id, name: best.t.nameAr || best.t.nameEn, confidence: best.exact ? "exact" : "fuzzy", score: Math.round(best.score * 100) / 100, currentPrice: best.t.price } : null;
}
