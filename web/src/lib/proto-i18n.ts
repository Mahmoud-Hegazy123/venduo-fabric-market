import type { Lang } from "./i18n";
import AR from "./prototype-ar.json";

/*
 * Arabic for the brand screens, using the prototype's own dictionary and rules (index.html,
 * translateText), so the wording matches it exactly. Components write the English copy;
 * tr() returns it in the active language. Data from the database has its own Arabic fields.
 */

const dict = AR as Record<string, string>;
const keys = Object.keys(dict).sort((a, b) => b.length - a.length);
const lookup = new Map(keys.map((k) => [k.toLowerCase(), dict[k]]));
const pattern = new RegExp(
  "(?<![a-zA-Z])(?:" + keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?![a-zA-Z])",
  "gi",
);

function toArabic(source: string): string {
  const key = source.trim();
  if (!key) return source;
  const exact = lookup.get(key.toLowerCase());
  if (exact) return source.replace(key, exact);
  const text = source
    .replace(/Results for “(.*?)”/g, (_, q) => `نتائج البحث عن «${q}»`)
    .replace(/Fabrics for (.+)/gi, (_, p) => `أقمشة مناسبة لـ${toArabic(p)}`)
    .replace(/Which fabric for your (.+)\?/g, (_, p) => `نوع القماش المناسب لـ${toArabic(p)} إيه؟`)
    .replace(/Skip the questions and show all (.+) fabrics/g, (_, p) => `تخطي الأسئلة وعرض كل أقمشة ${toArabic(p)}`)
    .replace(/Step (\d+) of (about )?(\d+)/g, (_, n, approx, total) => `خطوة ${n} من ${approx ? "حوالي " : ""}${total}`)
    .replace(/Show (\d+) fabrics?/g, (_, n) => `عرض ${n} قماش`)
    .replace(/Search (.+)'s catalog/g, (_, name) => `ابحث في أقمشة ${toArabic(name)}`)
    .replace(/Remove (.+) from comparison/g, (_, name) => `إزالة ${toArabic(name)} من المقارنة`)
    .replace(/We couldn't match “(.*?)”\. Try a fabric type, a product or a weight, or browse below\./g, (_, q) => `ملقيناش نتيجة لـ«${q}». جرّب نوع قماش أو منتج أو وزن، أو تصفح الأقمشة تحت.`)
    .replace(/These fabrics are priced in different units \((.+)\), so prices aren't ranked\./g, (_, u) => `الأقمشة دي بوحدات بيع مختلفة (${toArabic(u)})، فعشان كده مش بنرتبها حسب السعر.`)
    .replace(/(\d+) saved fabrics? (?:doesn't|don't) offer samples\./g, (_, n) => `العينات مش متاحة لـ${n} من الأقمشة المحفوظة.`)
    .replace(/(\d+) sample requests sent, one per supplier/g, (_, n) => `تم إرسال ${n} طلبات عينات، طلب لكل مورد`)
    .replace(/Below the minimum order of (.+)\./g, (_, q) => `أقل من الحد الأدنى للشراء: ${toArabic(q)}.`)
    .replace(/Listed price for (.+):/g, (_, q) => `السعر المعلن لكمية ${toArabic(q)}:`)
    .replace(/The supplier will reply with a price for (.+), usually within ~(.+) h\./g, (_, q, h) => `المورد هيرد بسعر لكمية ${toArabic(q)}، عادةً خلال حوالي ${h} ساعة.`)
    .replace(/ask the supplier for this quantity/gi, "اسأل المورد عن سعر الكمية دي")
    .replace(/close to ([\d.]+) oz/gi, (_, n) => `قريب من ${n} أونصة`)
    .replace(/\bfor (\d[\d.,]*) /g, (_, n) => `لكمية ${n} `)
    .replace(/(\d+) days ago/g, (_, n) => `من ${n} أيام`)
    .replace(/→/g, "←")
    .replace(/← (Discover|Back|Change product)/g, "→ $1");
  return text.replace(pattern, (m) => lookup.get(m.toLowerCase()) ?? m);
}

export function tr(lang: Lang, english: string) {
  return lang === "en" ? english : toArabic(english);
}
