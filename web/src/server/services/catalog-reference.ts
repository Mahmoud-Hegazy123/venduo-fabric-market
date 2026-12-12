import { eq, notInArray, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import * as REF from "@/db/reference-data";
import { relinkTrims } from "./fabric-write";

/*
 * The platform reference lists (fibres, fabric types, structures, finishes, sections…) are kept in
 * code (db/reference-data.ts) and written to the database on every deploy, so the database always
 * matches the code. Values are added or updated, never deleted, so fabrics pointing at them stay valid.
 */

const S = schema;
type Exec = Tx | typeof db;

/** `set` for an upsert: take these columns from the row being inserted. */
const fromInsert = (...cols: string[]) =>
  Object.fromEntries(cols.map((c) => [c, sql.raw(`excluded.${c.replace(/[A-Z]/g, (m) => "_" + m.toLowerCase())}`)]));

export async function syncReferenceData(tx: Exec) {
  const sorted = <T,>(list: T[]) => list.map((row, sort) => ({ row, sort }));
  const names = fromInsert("nameEn", "nameAr", "sort");

  await tx.insert(S.fibers)
    .values(sorted(REF.FIBERS).map(({ row: [key, nameEn, nameAr, cls], sort }) => ({ key, nameEn, nameAr, sort, class: cls })))
    .onConflictDoUpdate({ target: S.fibers.key, set: { ...names, ...fromInsert("class") } });
  await tx.insert(S.constructions)
    .values(sorted(REF.CONSTRUCTIONS).map(({ row: [key, nameEn, nameAr, defaultUnit], sort }) => ({ key, nameEn, nameAr, sort, defaultUnit })))
    .onConflictDoUpdate({ target: S.constructions.key, set: { ...names, ...fromInsert("defaultUnit") } });
  await tx.insert(S.structures)
    .values(sorted(REF.STRUCTURES).map(({ row: [key, nameEn, nameAr, constructionKey], sort }) => ({ key, nameEn, nameAr, sort, constructionKey })))
    .onConflictDoUpdate({ target: S.structures.key, set: { ...names, ...fromInsert("constructionKey") } });
  await tx.insert(S.fabricTypes)
    .values(sorted(REF.FABRIC_TYPES).map(({ row: [key, nameEn, nameAr, constructionKey], sort }) => ({
      key, nameEn, nameAr, sort, constructionKey, structureKey: REF.TYPE_STRUCTURE[key] ?? null,
    })))
    .onConflictDoUpdate({ target: S.fabricTypes.key, set: { ...names, ...fromInsert("constructionKey", "structureKey") } });
  const simpleLists = [
    [S.finishStates, REF.FINISH_STATES],
    [S.patternTypes, REF.PATTERN_TYPES],
    [S.patternMethods, REF.PATTERN_METHODS],
    [S.performanceProperties, REF.PERFORMANCE],
    [S.certifications, REF.CERTIFICATIONS],
  ] as const;
  for (const [table, list] of simpleLists) {
    await tx.insert(table)
      .values(sorted([...list]).map(({ row: [key, nameEn, nameAr], sort }) => ({ key, nameEn, nameAr, sort })))
      .onConflictDoUpdate({ target: table.key, set: names });
  }
  await tx.insert(S.colorFamilies)
    .values(sorted(REF.COLOR_FAMILIES).map(({ row: [key, nameEn, nameAr, swatch], sort }) => ({ key, nameEn, nameAr, sort, swatch })))
    .onConflictDoUpdate({ target: S.colorFamilies.key, set: { ...names, ...fromInsert("swatch") } });
  await tx.insert(S.countries)
    .values(sorted(REF.COUNTRIES).map(({ row: [code, nameEn, nameAr], sort }) => ({ code, nameEn, nameAr, sort })))
    .onConflictDoUpdate({ target: S.countries.code, set: names });

  await tx.insert(S.colors)
    .values(REF.EXTRA_COLORS.map(([key, nameEn, nameAr, swatch, familyKey]) => ({ key, nameEn, nameAr, swatch, familyKey })))
    .onConflictDoUpdate({ target: S.colors.key, set: fromInsert("nameEn", "nameAr", "swatch", "familyKey") });
  for (const [colorKey, family] of Object.entries(REF.COLOR_FAMILY_OF)) {
    await tx.update(S.colors).set({ familyKey: family }).where(eq(S.colors.key, colorKey));
  }

  const syn = [
    ...REF.FIBERS.flatMap(([key, , , , terms]) => terms.map((term) => ({ entity: "fiber" as const, entityKey: key, term }))),
    ...REF.FABRIC_TYPES.flatMap(([key, , , , terms]) => terms.map((term) => ({ entity: "fabric_type" as const, entityKey: key, term }))),
  ];
  // Rewritten each time: nothing points at synonyms, and a word removed from the code must stop matching.
  await tx.delete(S.synonyms);
  await tx.insert(S.synonyms).values(syn).onConflictDoNothing();

  // Home page sections and the fabric types each one shows. Sections removed from the list go too.
  await tx.insert(S.sections)
    .values(REF.SECTIONS.map((x, sort) => ({ key: x.key, nameEn: x.en, nameAr: x.ar, sort, aliasesAr: x.aliasesAr, image: x.image, swatch: x.swatch, weightBands: x.weightBands })))
    .onConflictDoUpdate({ target: S.sections.key, set: { ...names, ...fromInsert("aliasesAr", "image", "swatch", "weightBands") } });
  await tx.delete(S.sections).where(notInArray(S.sections.key, REF.SECTIONS.map((x) => x.key)));
  await tx.delete(S.sectionTypes);
  await tx.insert(S.sectionTypes).values(REF.SECTIONS.flatMap((x) => x.types.map((fabricTypeKey) => ({ sectionKey: x.key, fabricTypeKey }))));
}

export async function syncReference() {
  await db.transaction(async (tx) => {
    await syncReferenceData(tx);
    // Trim rules live in code (lib/trims), so stored links follow them after every deploy.
    for (const { id } of await tx.select({ id: S.suppliers.id }).from(S.suppliers)) await relinkTrims(tx, id);
  });
}
