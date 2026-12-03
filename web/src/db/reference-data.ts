/*
 * Platform reference lists for catalog v2. Suppliers pick from these instead of typing free text,
 * so every fabric is described the same way. Loaded (and kept up to date) by the catalog v2 sync.
 * Each entry: [key, English, Arabic, ...extra]. Synonyms help search find a value by other names.
 */

export const FIBERS: [key: string, en: string, ar: string, cls: "natural" | "regenerated" | "synthetic", synonyms: string[]][] = [
  ["cotton", "Cotton", "قطن", "natural", ["cotton", "قطن", "كوتون"]],
  ["linen", "Linen", "كتان", "natural", ["linen", "flax", "كتان", "تيل"]],
  ["wool", "Wool", "صوف", "natural", ["wool", "صوف", "merino", "ميرينو"]],
  ["silk", "Silk", "حرير", "natural", ["silk", "حرير"]],
  ["viscose", "Viscose", "فسكوز", "regenerated", ["viscose", "rayon", "فسكوز", "فيسكوز", "رايون"]],
  ["modal", "Modal", "مودال", "regenerated", ["modal", "مودال"]],
  ["lyocell", "Lyocell", "ليوسل", "regenerated", ["lyocell", "tencel", "ليوسل", "تنسل"]],
  ["polyester", "Polyester", "بوليستر", "synthetic", ["polyester", "poly", "بوليستر", "بولي"]],
  ["nylon", "Nylon", "نايلون", "synthetic", ["nylon", "polyamide", "نايلون", "بولي أميد"]],
  ["elastane", "Elastane", "ليكرا", "synthetic", ["elastane", "spandex", "lycra", "ليكرا", "اسبندكس", "إيلاستان"]],
  ["acrylic", "Acrylic", "أكريليك", "synthetic", ["acrylic", "أكريليك"]],
];

export const CONSTRUCTIONS: [key: string, en: string, ar: string, defaultUnit: "m" | "kg"][] = [
  ["woven", "Woven", "منسوج", "m"],
  ["knit", "Knit", "تريكو", "kg"],
  ["nonwoven", "Non-woven", "غير منسوج", "m"],
  ["coated", "Coated / laminated", "مغطّى أو ملزّق", "m"],
];

export const FABRIC_TYPES: [key: string, en: string, ar: string, construction: string, synonyms: string[]][] = [
  ["single_jersey", "Single jersey", "سنجل جيرسيه", "knit", ["jersey", "single jersey", "جيرسيه", "جيرسي", "سنجل"]],
  ["interlock", "Interlock", "إنترلوك", "knit", ["interlock", "انترلوك", "إنترلوك"]],
  ["pique", "Piqué", "بيكيه", "knit", ["pique", "piqué", "بيكيه", "لاكوست"]],
  ["rib", "Rib", "ريب", "knit", ["rib", "ريب", "1x1", "2x2", "waffle", "وافل"]],
  ["melton", "Melton (brushed fleece)", "ميلتون موبر", "knit", ["melton", "fleece", "brushed fleece", "ميلتون", "ملتون", "موبر"]],
  ["french_terry", "French terry", "فرنش تيري", "knit", ["french terry", "loopback", "terry", "فرنش", "فرنش تيري", "حلقات"]],
  ["scuba", "Scuba", "سكوبا", "knit", ["scuba", "سكوبا"]],
  ["mesh", "Mesh", "ميش", "knit", ["mesh", "ميش", "شبك"]],
  ["performance_knit", "Performance knit", "ليكرا رياضي", "knit", ["dri-fit", "dri fit", "performance", "دراي فيت", "ليكرا رياضي", "بيرد آي"]],
  ["poplin", "Poplin", "بوبلين", "woven", ["poplin", "بوبلين"]],
  ["oxford", "Oxford", "أكسفورد", "woven", ["oxford", "اكسفورد", "أكسفورد"]],
  ["twill", "Twill", "تويل", "woven", ["twill", "تويل"]],
  ["drill", "Drill", "دريل", "woven", ["drill", "دريل"]],
  ["canvas", "Canvas", "كانفاس", "woven", ["canvas", "كانفاس", "كنفاس"]],
  ["denim", "Denim", "دنيم (جينز)", "woven", ["denim", "jeans", "جينز", "دنيم"]],
  ["gabardine", "Gabardine", "جبردين", "woven", ["gabardine", "جبردين", "جاباردين"]],
  ["suiting", "Suiting", "قماش بدل", "woven", ["suiting", "بدل", "قماش بدل", "herringbone", "هيرينج بون"]],
  ["linen_weave", "Linen", "كتان", "woven", ["linen", "كتان", "تيل"]],
  ["viscose_challis", "Viscose challis", "فسكوز", "woven", ["challis", "viscose", "فسكوز", "تشاليس"]],
  ["crepe", "Crepe", "كريب", "woven", ["crepe", "كريب"]],
  ["chiffon", "Chiffon / georgette", "شيفون", "woven", ["chiffon", "georgette", "شيفون", "جورجيت"]],
  ["satin", "Satin", "ستان", "woven", ["satin", "ستان", "ساتان"]],
  ["nida", "Nida", "نيدا", "woven", ["nida", "نيدا"]],
];

/**
 * How the yarns are put together, one level below the construction: twill, plain, circular single
 * knit… Most fabric types always have the same structure (denim is a twill), so it is kept on the
 * type; a fabric states its own only when it differs (a herringbone suiting).
 */
export const STRUCTURES: [key: string, en: string, ar: string, construction: string][] = [
  ["plain", "Plain weave", "سادة", "woven"],
  ["basket", "Basket (panama)", "بنما / باسكت", "woven"],
  ["twill", "Twill", "تويل", "woven"],
  ["herringbone", "Herringbone", "هيرينج بون", "woven"],
  ["satin", "Satin weave", "ساتان", "woven"],
  ["dobby", "Dobby", "دوبي", "woven"],
  ["jacquard", "Jacquard", "جاكارد", "woven"],
  ["single_knit", "Circular single knit", "تريكو دائري مفرد", "knit"],
  ["fleece_knit", "Circular fleece / loop knit", "تريكو دائري بوبر أو حلقات", "knit"],
  ["double_knit", "Circular double knit", "تريكو دائري مزدوج", "knit"],
  ["flat_knit", "Flat knit", "تريكو مسطح", "knit"],
  ["warp_knit", "Warp knit", "تريكو سدا (وارب)", "knit"],
];

/** Usual structure of each fabric type. Types left out (nida, mesh, performance knit) vary by supplier. */
export const TYPE_STRUCTURE: Record<string, string> = {
  single_jersey: "single_knit", pique: "single_knit",
  melton: "fleece_knit", french_terry: "fleece_knit",
  rib: "double_knit", interlock: "double_knit", scuba: "double_knit",
  poplin: "plain", canvas: "plain", chiffon: "plain", viscose_challis: "plain", linen_weave: "plain", crepe: "plain",
  oxford: "basket",
  denim: "twill", gabardine: "twill", drill: "twill", twill: "twill", suiting: "twill",
  satin: "satin",
};

export const FINISH_STATES: [key: string, en: string, ar: string][] = [
  ["greige", "Greige (raw)", "خام"],
  ["rfd", "Ready for dyeing (RFD / PFD)", "جاهز للصباغة"],
  ["optic_white", "Optic white", "أبيض أوبتك"],
  ["dyed", "Piece dyed", "مصبوغ"],
  ["yarn_dyed", "Yarn dyed", "مصبوغ خيط"],
  ["printed", "Printed", "مطبوع"],
  ["melange", "Melange", "ميلانج"],
];

export const PATTERN_TYPES: [key: string, en: string, ar: string][] = [
  ["solid", "Solid", "سادة"],
  ["stripes", "Stripes", "مقلم"],
  ["checks", "Checks", "كاروهات"],
  ["floral", "Floral", "ورد"],
  ["geometric", "Geometric", "هندسي"],
  ["dots", "Dots", "نقط"],
  ["animal", "Animal", "حيوانات"],
  ["camo", "Camouflage", "تمويه"],
  ["abstract", "Abstract", "تجريدي"],
  ["kids", "Kids", "أطفال"],
  ["other_print", "Other print", "مطبوع (نقشة أخرى)"],
];

export const PATTERN_METHODS: [key: string, en: string, ar: string][] = [
  ["printed", "Printed", "مطبوع"],
  ["digital_print", "Digital print", "طباعة رقمية"],
  ["rotary_print", "Rotary print", "طباعة روتاري"],
  ["jacquard", "Jacquard (woven)", "جاكارد"],
  ["embroidered", "Embroidered", "مطرّز"],
];

export const COLOR_FAMILIES: [key: string, en: string, ar: string, swatch: string][] = [
  ["black", "Black", "أسود", "#1d1f24"],
  ["white", "White", "أبيض", "#f4f4f1"],
  ["grey", "Grey", "رمادي", "#8a8f99"],
  ["blue", "Blue", "أزرق", "#2e4a7a"],
  ["green", "Green", "أخضر", "#5b6b52"],
  ["red", "Red", "أحمر", "#7a2e3b"],
  ["pink", "Pink", "وردي", "#e3c2c9"],
  ["purple", "Purple", "بنفسجي", "#6b4a80"],
  ["brown", "Brown", "بني", "#5c5344"],
  ["beige", "Beige", "بيج", "#d6c6a8"],
  ["yellow", "Yellow", "أصفر", "#e2b93a"],
  ["orange", "Orange", "برتقالي", "#d9783a"],
  ["multi", "Multicolour / print", "متعدد الألوان", "#b54a5a"],
];

/** Family of each existing colour key. */
export const COLOR_FAMILY_OF: Record<string, string> = {
  indigo: "blue", navy: "blue", teal: "blue", "light-wash": "blue",
  black: "black", white: "white", ecru: "beige", beige: "beige",
  grey: "grey", olive: "green", burgundy: "red", "dusty-pink": "pink",
  purple: "purple", brown: "brown", print: "multi",
};

export const PERFORMANCE: [key: string, en: string, ar: string][] = [
  ["moisture_wicking", "Moisture-wicking", "سحب العرق"],
  ["quick_dry", "Quick-dry", "سريع الجفاف"],
  ["uv_protection", "UV protection", "حماية من الشمس"],
  ["anti_odor", "Anti-odor", "مقاوم للروائح"],
  ["water_repellent", "Water-repellent", "طارد للمية"],
  ["windproof", "Windproof", "ضد الهوا"],
  ["thermal", "Thermal", "عازل للحرارة"],
  ["antibacterial", "Antibacterial", "ضد البكتيريا"],
  ["wrinkle_resistant", "Wrinkle-resistant", "ضد التجعد"],
  ["anti_pilling", "Anti-pilling", "مقاوم للتوبير"],
  ["flame_retardant", "Flame-retardant", "ضد الحريق"],
  ["anti_static", "Anti-static", "مضاد للكهربا"],
];

export const CERTIFICATIONS: [key: string, en: string, ar: string][] = [
  ["oeko_tex", "OEKO-TEX Standard 100", "OEKO-TEX"],
  ["gots", "GOTS (organic)", "GOTS (عضوي)"],
  ["grs", "GRS (recycled)", "GRS (معاد تدويره)"],
  ["bci", "Better Cotton (BCI)", "قطن BCI"],
  ["fsc", "FSC (wood-based fibres)", "FSC"],
];

export const COUNTRIES: [code: string, en: string, ar: string][] = [
  ["EG", "Egypt", "مصر"],
  ["CN", "China", "الصين"],
  ["TR", "Turkey", "تركيا"],
  ["IN", "India", "الهند"],
  ["PK", "Pakistan", "باكستان"],
  ["BD", "Bangladesh", "بنجلاديش"],
  ["IT", "Italy", "إيطاليا"],
  ["KR", "South Korea", "كوريا الجنوبية"],
  ["ID", "Indonesia", "إندونيسيا"],
  ["VN", "Vietnam", "فيتنام"],
];
