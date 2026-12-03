import { FABRIC_TYPES, SEARCH_WORDS } from "@/db/reference-data";

/** The words the search understands, as [{words, type, value}]: fabric type synonyms plus market words. */
export function searchWords() {
  return [
    ...FABRIC_TYPES.map(([key, en, ar, , syn]) => ({ words: [en, ar, ...syn], type: "type", value: key })),
    ...SEARCH_WORDS.map(([type, value, words]) => ({ words, type, value })),
  ];
}
