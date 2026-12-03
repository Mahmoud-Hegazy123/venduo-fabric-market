import { FABRIC_TYPES, SEARCH_WORDS } from "@/db/reference-data";

/** The words the search understands, as [{words, type, value}]: fabric type synonyms plus market words. */
export function searchWords() {
  return [
    ...FABRIC_TYPES.map(([key, en, ar, , syn]) => ({ words: [en, ar, ...syn], type: "type", value: key })),
    ...SEARCH_WORDS.map(([type, value, words]) => ({ words, type, value })),
  ];
}

/** Arabic prefixes that stick to a word: "للفساتين" → "فساتين", "بالقطن" → "قطن", "والجينز" → "جينز". */
const PREFIXES = ["وبال", "وال", "بال", "فال", "كال", "لل", "ال", "و", "ب", "ل", "ف"];

/**
 * Strips a prefix from each word the search doesn't know, when what is left is a word it does know.
 * `known` holds normalised single words.
 */
export function stripPrefixes(text: string, known: Set<string>) {
  return text.replace(/[^\s]+/g, (w) => {
    if (known.has(w) || /\d/.test(w)) return w;
    for (const p of PREFIXES) {
      if (!w.startsWith(p) || w.length - p.length < 3) continue;
      const rest = w.slice(p.length);
      if (known.has(rest)) return rest;
      if (known.has("ال" + rest)) return "ال" + rest;
    }
    return w;
  });
}
