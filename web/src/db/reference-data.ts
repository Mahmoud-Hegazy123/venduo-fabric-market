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
  ["interlock", "Interlock", "إنترلوك", "knit", ["interlock", "انترلوك", "إنترلوك", "double jersey", "double knit", "دابل جيرسي", "دبل جيرسي", "دابل جيرسيه", "دبل جيرسيه", "دابل"]],
  ["pique", "Piqué", "بيكيه", "knit", ["pique", "piqué", "بيكيه", "لاكوست", "polo", "بولو"]],
  ["rib", "Rib", "ريب", "knit", ["rib", "ريب", "1x1", "2x2", "waffle", "وافل"]],
  // Trims sold with a body fabric in its colour (cuffs, waistbands, collars); see lib/trims.
  ["derby", "Derby rib", "ديربي", "knit", ["derby", "ديربي", "ديري"]],
  ["collar_cuff", "Collars & cuffs", "ياقات وأساور", "knit", ["collars and cuffs", "collars & cuffs", "ياقات وأساور", "ياقات و أساور", "ياقات واساور", "ياقات و اساور"]],
  ["melton", "Melton (brushed fleece)", "ميلتون موبر", "knit", ["brushed fleece", "brushed", "ميلتون موبر", "ملتون موبر", "موبر", "fluffy"]],
  // The market's "cashmere": a soft knit made to feel like wool cashmere, from cotton with polyester or
  // viscose. Not wool; the fibres are in the composition.
  ["cashmere_knit", "Cashmere-look knit", "كشمير", "knit", ["كشمير", "cashmere", "cashmere knit", "كشمير قطن"]],
  ["french_terry", "French terry", "فرنش تيري", "knit", ["french terry", "loopback", "terry", "فرنش", "فرنش تيري", "حلقات", "ميلتون حلقات", "ملتون حلقات", "وش وضهر"]],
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
  rib: "double_knit", derby: "double_knit", interlock: "double_knit", scuba: "double_knit", collar_cuff: "flat_knit",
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

/**
 * Colours added on top of the original list, so supplier colours map to something close.
 * [key, English, Arabic, swatch, family]. Written to `colors` on every deploy.
 */
export const EXTRA_COLORS: [key: string, en: string, ar: string, swatch: string, family: string][] = [
  ["charcoal", "Charcoal", "فحمي", "#45474a", "grey"],
  ["light-grey", "Light grey", "رمادي فاتح", "#c8c8c8", "grey"],
  ["camel", "Camel", "جملي", "#9a6a3a", "brown"],
  ["taupe", "Taupe", "تُوب", "#8a7461", "brown"],
  ["cream", "Cream", "كريمي", "#efe8d8", "beige"],
  ["light-pink", "Light pink", "بمبي فاتح", "#f8d9e3", "pink"],
  ["steel-blue", "Steel blue", "أزرق رصاصي", "#4a6880", "blue"],
  ["sky-blue", "Sky blue", "سماوي", "#9cc3e0", "blue"],
  ["bottle-green", "Bottle green", "أخضر غامق", "#22393a", "green"],
  ["sage", "Sage", "أخضر زيتي فاتح", "#8a9b8b", "green"],
  ["mustard", "Mustard", "مستردة", "#c9a227", "yellow"],
  ["orange", "Orange", "برتقالي", "#d9783a", "orange"],
  // Added from real supplier catalogs (Oulabitex Winter 2027), whose chips had no close colour above.
  ["dark-brown", "Dark brown", "بني غامق", "#3e2418", "brown"],
  ["rust", "Rust", "طوبي", "#7a3a24", "brown"],
  ["sand", "Sand", "رملي", "#bb9b82", "beige"],
  ["red", "Red", "أحمر", "#b40c23", "red"],
  ["dark-red", "Dark red", "أحمر غامق", "#7e0e10", "red"],
  ["maroon", "Maroon", "نبيتي غامق", "#44101f", "red"],
  ["coral", "Coral", "مرجاني", "#e05540", "orange"],
  ["bright-orange", "Bright orange", "برتقالي فاقع", "#f6652a", "orange"],
  ["yellow", "Yellow", "أصفر", "#fdc157", "yellow"],
  ["light-yellow", "Light yellow", "أصفر فاتح", "#fbf0a8", "yellow"],
  ["old-rose", "Old rose", "روز", "#a46e7a", "pink"],
  ["pink", "Pink", "بمبي", "#fcb5d2", "pink"],
  ["candy-pink", "Candy pink", "بينك", "#f97fae", "pink"],
  ["fuchsia", "Fuchsia", "فوشيا", "#d8508a", "pink"],
  ["lilac", "Lilac", "ليلكي", "#dcc3e9", "purple"],
  ["dark-navy", "Dark navy", "كحلي غامق", "#0b1238", "blue"],
  ["royal-blue", "Royal blue", "أزرق ملكي", "#1a3483", "blue"],
  ["blue", "Blue", "أزرق", "#325ca4", "blue"],
  ["baby-blue", "Baby blue", "لبني", "#cdeafa", "blue"],
  ["mint", "Mint", "منت", "#7fd4b3", "green"],
  ["light-mint", "Light mint", "منت فاتح", "#a8d0c6", "green"],
  ["khaki", "Khaki", "كاكي", "#66642f", "green"],
  ["green", "Green", "أخضر", "#0a8443", "green"],
  ["leaf-green", "Leaf green", "أخضر زرعي", "#5d892f", "green"],
];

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

/* ---------- Home page sections ---------- */

export type WeightBand = { key: string; labelEn: string; labelAr: string; min: number | null; max: number | null; unit: "gsm" | "oz" };
export type FilterOption = { value: string; labelEn: string; labelAr: string; hintEn?: string; hintAr?: string };
/**
 * A filter shown inside a section. `key` names a fabric facet: a catalog v2 field (type, structure,
 * finishState, stretchy, stretchKind, widthForm, opacity, drape, patternType, perf) or a key in the
 * fabric's `attributes` for rare type-specific details (yarn, wash, sheen…).
 */
export type SectionFilter = {
  key: string;
  type: "one" | "many" | "bool" | "yesno";
  labelEn: string;
  labelAr: string;
  options: FilterOption[];
  noteEn?: string;
  noteAr?: string;
};
export type Section = {
  key: string;
  en: string;
  ar: string;
  /** Other words people use for it, searched as text. */
  aliasesAr: string;
  image: string;
  swatch: string;
  /** Fabric types shown in this section. */
  types: string[];
  weightBands: WeightBand[];
  filters: SectionFilter[];
};

const optsFrom = (list: [string, string, string, ...unknown[]][], keys: string[]): FilterOption[] =>
  keys.map((k) => {
    const row = list.find((r) => r[0] === k)!;
    return { value: k, labelEn: row[1], labelAr: row[2] };
  });
const o = (value: string, labelEn: string, labelAr: string, hintEn?: string, hintAr?: string): FilterOption =>
  ({ value, labelEn, labelAr, ...(hintEn ? { hintEn, hintAr } : {}) });

const F = {
  type: (keys: string[]): SectionFilter => ({ key: "type", type: "one", labelEn: "Fabric type", labelAr: "نوع القماش", options: optsFrom(FABRIC_TYPES, keys) }),
  structure: (keys: string[]): SectionFilter => ({ key: "structure", type: "one", labelEn: "Weave", labelAr: "النسجة", options: optsFrom(STRUCTURES, keys) }),
  finish: (keys: string[]): SectionFilter => ({ key: "finishState", type: "one", labelEn: "Finish", labelAr: "التشطيب", options: optsFrom(FINISH_STATES, keys) }),
  perf: (keys: string[]): SectionFilter => ({ key: "perf", type: "many", labelEn: "Performance", labelAr: "خصائص الأداء", options: optsFrom(PERFORMANCE, keys) }),
  stretchy: (): SectionFilter => ({ key: "stretchy", type: "yesno", labelEn: "Stretch", labelAr: "استرتش", options: [] }),
  stretchKind: (): SectionFilter => ({
    key: "stretchKind", type: "one", labelEn: "Stretch", labelAr: "الاسترتش",
    options: [o("two_way", "2-way stretch", "استرتش في اتجاهين"), o("four_way", "4-way stretch", "استرتش في أربع اتجاهات")],
  }),
  form: (): SectionFilter => ({
    key: "widthForm", type: "one", labelEn: "Knit form", labelAr: "شكل التوب",
    options: [o("tubular", "Tubular", "دائري"), o("open", "Open width", "مفتوح العرض")],
  }),
  opacity: (): SectionFilter => ({
    key: "opacity", type: "one", labelEn: "Opacity", labelAr: "الشفافية",
    options: [o("sheer", "Sheer", "شفاف"), o("semi_opaque", "Semi-opaque", "شبه معتم"), o("opaque", "Opaque", "معتم")],
  }),
  drape: (): SectionFilter => ({
    key: "drape", type: "one", labelEn: "Drape", labelAr: "الانسدال",
    options: [o("high", "High drape", "انسدال عالي"), o("medium", "Medium drape", "انسدال متوسط")],
  }),
  pattern: (): SectionFilter => ({
    key: "patternType", type: "one", labelEn: "Pattern", labelAr: "النقشة",
    options: [o("solid", "Plain", "سادة"), o("other_print", "Printed", "مطبوع")],
  }),
  /* Type-specific details kept in `attributes`. */
  yarn: (): SectionFilter => ({
    key: "yarn", type: "one", labelEn: "Yarn", labelAr: "الغزل",
    options: [
      o("combed", "Combed ring-spun", "غزل حلقي ممشط", "Softest, smoothest surface", "أنعم ملمس وأملس سطح"),
      o("carded", "Carded ring-spun", "غزل حلقي مسرّح", "Mid-range", "جودة متوسطة"),
      o("oe", "Open-end", "غزل طرف مفتوح", "Budget, rougher hand", "اقتصادي وملمسه أخشن"),
    ],
  }),
  print: (methods: string[]): SectionFilter => ({
    key: "print", type: "many", labelEn: "Print & decoration", labelAr: "الطباعة والتطريز",
    options: [o("screen", "Screen print", "طباعة سلك سكرين"), o("dtf", "DTF", "DTF"), o("dtg", "DTG", "DTG"), o("puff", "Puff print", "طباعة بارزة"), o("emb", "Embroidery", "تطريز")]
      .filter((x) => methods.includes(x.value)),
  }),
  softFinish: (values: string[]): SectionFilter => ({
    key: "finish", type: "one", labelEn: "Hand finish", labelAr: "تجهيز الملمس",
    options: [
      o("silicone", "Silicone soft", "تنعيم سيليكون"), o("bio", "Bio-wash", "غسيل حيوي"), o("peached", "Peached", "ملمس خوخي"),
      o("enzyme", "Enzyme washed", "غسيل إنزيمي"), o("merc", "Mercerized", "مرسريز", "Smooth with a soft sheen", "ناعم بلمعة خفيفة"),
      o("peach", "Peached", "ملمس خوخي"), o("easy", "Easy-care (non-iron)", "سهل العناية بدون كي", "Needs little or no ironing", "محتاج كي بسيط أو بدون كي"),
      o("none", "No special finish", "بدون تجهيز إضافي"),
    ].filter((x) => values.includes(x.value)),
  }),
};

export const SECTIONS: Section[] = [
  {
    key: "tees", en: "Tees & jersey", ar: "تيشيرتات وجيرسي", aliasesAr: "تريكو، سنجل جيرسيه، تيشيرت، بولو",
    image: "/fabrics/jersey.webp", swatch: "s-jersey", types: ["single_jersey", "pique", "interlock"],
    weightBands: [
      { key: "l", min: 0, max: 160, unit: "gsm", labelEn: "Light up to 160", labelAr: "خفيف لحد 160" },
      { key: "m", min: 161, max: 199, unit: "gsm", labelEn: "Regular 160–200", labelAr: "عادي 160–200" },
      { key: "h", min: 200, max: null, unit: "gsm", labelEn: "Heavyweight 200+", labelAr: "وزن تقيل 200+" },
    ],
    filters: [F.type(["single_jersey", "pique", "interlock"]), F.form(), F.yarn(), F.print(["screen", "dtf", "dtg"]), F.softFinish(["silicone", "bio", "none"]), F.perf(["anti_pilling"]), F.finish(["dyed", "rfd", "optic_white", "melange"]), F.stretchy()],
  },
  {
    key: "fleece", en: "Fleece & French terry", ar: "ميلتون وفرنش تيري", aliasesAr: "ميلتون، موبر، حلقات، سويت شيرت",
    image: "/fabrics/fleece.webp", swatch: "s-fleece", types: ["melton", "french_terry"],
    weightBands: [
      { key: "l", min: 0, max: 290, unit: "gsm", labelEn: "Light up to 290", labelAr: "خفيف لحد 290" },
      { key: "m", min: 291, max: 370, unit: "gsm", labelEn: "Mid 290–370", labelAr: "متوسط 290–370" },
      { key: "h", min: 371, max: null, unit: "gsm", labelEn: "Heavy 370+", labelAr: "تقيل 370+" },
    ],
    filters: [
      { ...F.type(["french_terry", "melton"]), labelEn: "Back of fabric", labelAr: "ضهر القماش" },
      F.form(),
      {
        key: "fwash", type: "one", labelEn: "Wash & fade", labelAr: "الغسيل والبهتان",
        options: [
          o("garment", "Garment-wash ready", "مناسب للغسيل بعد الخياطة", "Can be washed after sewing for a softer, faded look", "ينفع يتغسل بعد الخياطة لملمس أنعم ولون باهت"),
          o("acid", "Acid & stone wash ready", "مناسب للغسيل الحمضي والحجري", "Takes strong vintage fades", "مناسب لتأثيرات البهتان القوية"),
          o("no", "Not ready for washing", "مش مناسب للغسيل"),
        ],
      },
      F.print(["screen", "dtf", "puff", "emb"]), F.yarn(), F.softFinish(["silicone", "peached", "enzyme", "none"]), F.perf(["anti_pilling"]), F.finish(["dyed", "rfd", "melange"]), F.stretchy(),
    ],
  },
  {
    // The market's soft "cashmere" knits (cotton with polyester or viscose), apart from melton. Shown once it has fabrics.
    key: "cashmere", en: "Cashmere-look knits", ar: "كشمير", aliasesAr: "كشمير، كشمير قطن، كشمير سويد",
    image: "/fabrics/fleece.webp", swatch: "s-fleece", types: ["cashmere_knit"],
    weightBands: [
      { key: "l", min: 0, max: 250, unit: "gsm", labelEn: "Light up to 250", labelAr: "خفيف لحد 250" },
      { key: "m", min: 251, max: 330, unit: "gsm", labelEn: "Mid 250–330", labelAr: "متوسط 250–330" },
      { key: "h", min: 331, max: null, unit: "gsm", labelEn: "Heavy 330+", labelAr: "تقيل 330+" },
    ],
    filters: [F.form(), F.yarn(), F.softFinish(["silicone", "peached", "enzyme", "none"]), F.perf(["anti_pilling"]), F.finish(["dyed", "rfd", "melange"]), F.stretchy()],
  },
  {
    key: "rib", en: "Rib", ar: "ريب", aliasesAr: "ريب، أساور، ياقات، وافل",
    image: "/fabrics/rib.webp", swatch: "s-rib", types: ["rib", "derby", "collar_cuff"],
    weightBands: [
      { key: "l", min: 0, max: 219, unit: "gsm", labelEn: "Light under 220", labelAr: "خفيف أقل من 220" },
      { key: "m", min: 220, max: 259, unit: "gsm", labelEn: "Mid 220–260", labelAr: "متوسط 220–260" },
      { key: "h", min: 260, max: null, unit: "gsm", labelEn: "Heavy 260+", labelAr: "تقيل 260+" },
    ],
    filters: [
      { key: "ribtype", type: "one", labelEn: "Rib type", labelAr: "نوع الريب", options: [o("r1x1", "1x1 rib", "1x1 ريب"), o("r2x2", "2x2 rib", "2x2 ريب"), o("waffle", "Waffle", "وافل")] },
      F.form(), F.stretchy(),
    ],
  },
  {
    key: "denim", en: "Denim", ar: "جينز", aliasesAr: "جينز، دنيم",
    image: "/fabrics/denim.webp", swatch: "s-denim", types: ["denim"],
    weightBands: [
      { key: "l", min: 0, max: 9.9, unit: "oz", labelEn: "Light under 10 oz", labelAr: "خفيف أقل من 10 أونصة" },
      { key: "m", min: 10, max: 12.9, unit: "oz", labelEn: "Mid 10–13 oz", labelAr: "متوسط 10–13 أونصة" },
      { key: "h", min: 13, max: null, unit: "oz", labelEn: "Heavy 13 oz+", labelAr: "تقيل 13 أونصة+" },
    ],
    filters: [
      {
        key: "stretch", type: "one", labelEn: "Stretch", labelAr: "الاسترتش",
        options: [
          o("rigid", "Rigid", "بدون استرتش", "0% elastane", "0% ليكرا"),
          o("comfort", "Comfort stretch", "استرتش بسيط", "1–2% elastane", "1–2% ليكرا"),
          o("super", "Super stretch", "استرتش عالي", "3%+ elastane, high recovery", "3% ليكرا أو أكتر"),
        ],
      },
      { key: "wash", type: "one", labelEn: "Wash", labelAr: "الغسلة", options: [o("raw", "Raw", "خام"), o("rinse", "Rinse", "شطفة"), o("stone", "Stone wash", "غسيل حجري"), o("light", "Light wash", "غسيل فاتح")] },
    ],
  },
  {
    key: "shirting", en: "Shirting & poplin", ar: "قمصان وبوبلين", aliasesAr: "قمصان، قميص، بوبلين، أكسفورد",
    image: "/fabrics/cotton.webp", swatch: "s-poplin", types: ["poplin", "oxford"],
    weightBands: [
      { key: "l", min: 0, max: 119, unit: "gsm", labelEn: "Light under 120", labelAr: "خفيف أقل من 120" },
      { key: "m", min: 120, max: 150, unit: "gsm", labelEn: "Mid 120–150", labelAr: "متوسط 120–150" },
      { key: "h", min: 151, max: null, unit: "gsm", labelEn: "Heavy 150+", labelAr: "تقيل 150+" },
    ],
    filters: [F.type(["poplin", "oxford"]), F.softFinish(["merc", "peach", "easy", "none"]), F.opacity(), F.stretchy(), F.finish(["dyed", "rfd", "optic_white", "printed"])],
  },
  {
    key: "twill", en: "Twill, gabardine & canvas", ar: "تويل وجبردين وكانفاس", aliasesAr: "تويل، دريل، جبردين، كانفاس، شينو، كارجو",
    image: "/fabrics/suiting.webp", swatch: "s-gabardine", types: ["twill", "drill", "gabardine", "canvas"],
    weightBands: [
      { key: "l", min: 0, max: 199, unit: "gsm", labelEn: "Light under 200", labelAr: "خفيف أقل من 200" },
      { key: "m", min: 200, max: 260, unit: "gsm", labelEn: "Mid 200–260", labelAr: "متوسط 200–260" },
      { key: "h", min: 261, max: null, unit: "gsm", labelEn: "Heavy 260+", labelAr: "تقيل 260+" },
    ],
    filters: [F.type(["twill", "drill", "gabardine", "canvas"]), F.stretchy(), F.perf(["wrinkle_resistant", "water_repellent"]), F.finish(["dyed", "rfd"])],
  },
  {
    key: "linen", en: "Linen", ar: "كتان", aliasesAr: "كتان، تيل",
    image: "/fabrics/linen.webp", swatch: "s-linen", types: ["linen_weave"],
    weightBands: [
      { key: "l", min: 0, max: 149, unit: "gsm", labelEn: "Light under 150", labelAr: "خفيف أقل من 150" },
      { key: "m", min: 150, max: 200, unit: "gsm", labelEn: "Mid 150–200", labelAr: "متوسط 150–200" },
      { key: "h", min: 201, max: null, unit: "gsm", labelEn: "Heavy 200+", labelAr: "تقيل 200+" },
    ],
    filters: [
      { key: "hand", type: "one", labelEn: "Hand feel", labelAr: "الملمس", options: [o("washed", "Washed, soft", "مغسول وناعم"), o("crisp", "Crisp", "ماسك نفسه")] },
      { key: "slub", type: "bool", labelEn: "Texture", labelAr: "الملمس", options: [o("true", "Visible slub", "عقد بارزة في النسيج")] },
      { key: "gwash", type: "bool", labelEn: "Wash", labelAr: "الغسيل", options: [o("true", "Garment-wash ready", "مناسب للغسيل بعد الخياطة")] },
      F.opacity(),
    ],
  },
  {
    key: "flowy", en: "Viscose, crepe & chiffon", ar: "فسكوز وكريب وشيفون", aliasesAr: "فسكوز، كريب، شيفون، جورجيت، ستان، نيدا، عبايات",
    image: "/fabrics/viscose.webp", swatch: "s-viscose", types: ["viscose_challis", "crepe", "chiffon", "satin", "nida"],
    weightBands: [
      { key: "l", min: 0, max: 99, unit: "gsm", labelEn: "Light under 100", labelAr: "خفيف أقل من 100" },
      { key: "m", min: 100, max: 160, unit: "gsm", labelEn: "Mid 100–160", labelAr: "متوسط 100–160" },
      { key: "h", min: 161, max: null, unit: "gsm", labelEn: "Heavy 160+", labelAr: "تقيل 160+" },
    ],
    filters: [
      F.type(["viscose_challis", "crepe", "chiffon", "satin", "nida"]), F.opacity(), F.drape(),
      { key: "sheen", type: "one", labelEn: "Sheen", labelAr: "اللمعة", options: [o("matte", "Matte", "مطفي"), o("semi", "Semi-sheen", "لمعة خفيفة"), o("high", "High shine", "لمعة عالية")] },
      { key: "lining", type: "one", labelEn: "Lining", labelAr: "البطانة", options: [o("no", "No lining needed", "مش محتاج بطانة"), o("yes", "Needs lining", "محتاج بطانة")] },
      F.pattern(),
      { key: "deco", type: "many", labelEn: "Decoration", labelAr: "التطريز", options: [o("emb", "Embroidery", "تطريز"), o("sub", "Sublimation print", "طباعة سبلميشن"), o("beads", "Beading", "تطريز خرز")] },
      F.perf(["wrinkle_resistant"]),
    ],
  },
  {
    key: "sport", en: "Sportswear", ar: "رياضي", aliasesAr: "رياضي، دراي فيت، ليكرا رياضي، ميش، سكوبا",
    image: "/fabrics/sport.webp", swatch: "s-sport", types: ["performance_knit", "mesh", "scuba"],
    weightBands: [
      { key: "l", min: 0, max: 139, unit: "gsm", labelEn: "Light under 140", labelAr: "خفيف أقل من 140" },
      { key: "m", min: 140, max: 200, unit: "gsm", labelEn: "Mid 140–200", labelAr: "متوسط 140–200" },
      { key: "h", min: 201, max: null, unit: "gsm", labelEn: "Heavy 200+", labelAr: "تقيل 200+" },
    ],
    filters: [
      F.type(["performance_knit", "mesh", "scuba"]), F.perf(["moisture_wicking", "quick_dry", "uv_protection", "anti_odor"]), F.stretchKind(),
      { key: "subl", type: "bool", labelEn: "Printing", labelAr: "الطباعة", options: [o("true", "Sublimation-ready", "جاهز لطباعة السبلميشن", "White polyester base", "أرضية بوليستر بيضاء")] },
      F.form(),
    ],
  },
  {
    key: "suiting", en: "Suiting", ar: "بدل", aliasesAr: "بدل، صوف، قماش بدل",
    image: "/fabrics/suiting.webp", swatch: "s-gabardine", types: ["suiting"],
    weightBands: [
      { key: "l", min: 0, max: 219, unit: "gsm", labelEn: "Summer under 220", labelAr: "صيفي أقل من 220" },
      { key: "m", min: 220, max: 280, unit: "gsm", labelEn: "All-season 220–280", labelAr: "لكل المواسم 220–280" },
      { key: "h", min: 281, max: null, unit: "gsm", labelEn: "Winter 280+", labelAr: "شتوي 280+" },
    ],
    filters: [
      F.structure(["twill", "herringbone", "plain"]),
      { key: "season", type: "one", labelEn: "Season", labelAr: "الموسم", options: [o("summer", "Summer", "صيفي"), o("all", "All-season", "لكل المواسم"), o("winter", "Winter", "شتوي")] },
      F.stretchy(), F.perf(["wrinkle_resistant", "water_repellent"]),
    ],
  },
];

/** Section of each fabric type (each type is in one section today). */
export const SECTION_OF_TYPE: Record<string, string> = Object.fromEntries(SECTIONS.flatMap((s) => s.types.map((t) => [t, s.key])));

/* ---------- Search words ---------- */

/**
 * Market words the search understands besides list names: [type, value, words]. Fabric types and
 * fibres bring their own synonyms (above); suppliers, colours and garments are also matched by name.
 * Types: prod (garment), col (colour), stretch, weight, av (repeat supply), stype (supplier type),
 * attr (a fabric quality).
 */
export const SEARCH_WORDS: [type: string, value: string, words: string[]][] = [
  // "ميلتون" on its own is the whole family, brushed and loop back.
  ["section", "fleece", ["ميلتون", "ملتون", "melton", "fleece", "sweatshirt fabric", "ترينج", "ترنج", "تريننج", "tracksuit", "joggers"]],
  ["section", "tees", ["بيجامه", "بيجامات", "بيجاما", "pajamas", "pyjamas", "loungewear"]],
  ["section", "twill", ["شينو", "chino", "chinos", "كارجو", "cargo"]],
  ["season", "summer", ["صيفي", "صيف", "summer"]],
  ["season", "winter", ["شتوي", "شتا", "شتاء", "winter"]],
  ["sheen", "high", ["لامع", "لامعه", "لمعه", "shiny", "glossy"]],
  ["sheen", "matte", ["مطفي", "مط", "matte"]],
  ["soft", "true", ["ناعم", "ناعمه", "سوفت", "soft"]],
  ["cheap", "true", ["رخيص", "رخيصه", "ارخص", "اقل سعر", "سعر قليل", "cheap", "cheapest", "budget"]],
  ["attr", "wrinkle_resistant", ["مش بيتكرمش", "مبيتكرمش", "مايتكرمش", "ضد الكرمشه", "ضد التجعد", "wrinkle free", "wrinkle-free", "non iron", "non-iron"]],
  ["attr", "water_repellent", ["ضد المياه", "ضد الميه", "طارد للمياه", "water repellent", "waterproof"]],
  ["attr", "moisture_wicking", ["بيسحب العرق", "سحب العرق", "moisture wicking"]],
  ["prod", "hoodies", ["hoodie", "hoodies", "هودي", "هوديز", "سويت شيرت", "sweatshirt"]],
  ["prod", "t-shirts", ["t-shirt", "tshirt", "t shirt", "tee", "tees", "تيشيرت", "تي شيرت", "تيشرت"]],
  ["prod", "trousers", ["trousers", "pants", "بنطلون", "بنطلونات", "بناطيل"]],
  ["prod", "shirts", ["shirt", "shirts", "قميص", "قمصان"]],
  ["prod", "jackets", ["jacket", "jackets", "جاكيت", "جاكت", "جواكت"]],
  ["prod", "dresses", ["dress", "dresses", "فستان", "فساتين"]],
  ["prod", "abayas", ["abaya", "abayas", "عبايه", "عبايات", "عباية"]],
  ["prod", "sportswear", ["sportswear", "activewear", "لبس رياضي"]],
  ["col", "black", ["black", "اسود", "سودا"]],
  ["col", "white", ["white", "ابيض", "بيضا"]],
  ["col", "navy", ["navy", "كحلي"]],
  ["col", "grey", ["grey", "gray", "رمادي", "سنجابي"]],
  ["col", "beige", ["beige", "بيج"]],
  ["col", "olive", ["olive", "زيتي"]],
  ["col", "burgundy", ["burgundy", "نبيتي", "عنابي"]],
  ["col", "brown", ["brown", "بني"]],
  ["col", "indigo", ["indigo", "نيلي"]],
  ["col", "ecru", ["ecru", "off white", "اوف وايت", "اوف"]],
  ["col", "dusty-pink", ["pink", "dusty pink", "بينك", "وردي"]],
  ["col", "purple", ["purple", "موف", "بنفسجي"]],
  ["col", "teal", ["teal", "بترولي"]],
  ["col", "light-wash", ["light wash", "فاتح"]],
  ["col", "print", ["printed", "print", "مطبوع", "مشجر"]],
  ["stretch", "true", ["stretch", "stretchy", "مطاط", "استرتش", "سترتش"]],
  ["weight", "heavy", ["heavy", "heavyweight", "تقيل", "تقيله"]],
  ["weight", "light", ["light", "lightweight", "خفيف", "خفيفه"]],
  ["av", "regular", ["always available", "regular", "متوفر دايما", "متوفر"]],
  ["av", "leftover", ["leftover", "leftovers", "stock", "deadstock", "استوك", "بواقي", "ستوك"]],
  ["av", "limited", ["limited", "محدود"]],
  ["stype", "mill", ["mill", "mills", "مصنع", "مصانع"]],
  ["stype", "trader", ["trader", "traders", "تاجر", "تجار"]],
  ["attr", "rfd", ["pfd", "rfd", "prepared for dye", "ready for dyeing", "للصباغه", "جاهز للصباغه"]],
  ["attr", "anti_pilling", ["anti pilling", "anti-pilling", "مايوبرش"]],
  ["attr", "sanf", ["sanforized", "pre-shrunk", "preshrunk", "مش بينكمش"]],
  ["attr", "recycled", ["recycled", "معاد تدويره"]],
];
