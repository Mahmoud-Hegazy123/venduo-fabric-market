-- Safety: the old columns are only dropped once every fabric is fully described in the new tables.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "fabrics" f WHERE f."fabric_type_key" IS NULL
      OR NOT EXISTS (SELECT 1 FROM "fabric_offers" o WHERE o."fabric_id" = f."id")) THEN
    RAISE EXCEPTION 'Some fabrics have no fabric type or offer yet; run the catalog v2 sync before dropping the old catalog';
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "categories" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "category_filters" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "compositions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "fabric_colors" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "fabric_prices" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "feels" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "categories" CASCADE;--> statement-breakpoint
DROP TABLE "category_filters" CASCADE;--> statement-breakpoint
DROP TABLE "compositions" CASCADE;--> statement-breakpoint
DROP TABLE "fabric_colors" CASCADE;--> statement-breakpoint
DROP TABLE "fabric_prices" CASCADE;--> statement-breakpoint
DROP TABLE "feels" CASCADE;--> statement-breakpoint
ALTER TABLE "fabrics" DROP CONSTRAINT IF EXISTS "fabrics_category_id_categories_id_fk";
--> statement-breakpoint
ALTER TABLE "fabrics" DROP CONSTRAINT IF EXISTS "fabrics_composition_key_compositions_key_fk";
--> statement-breakpoint
DROP INDEX IF EXISTS "fabrics_category";--> statement-breakpoint
CREATE INDEX "fabrics_type" ON "fabrics" USING btree ("fabric_type_key");--> statement-breakpoint
ALTER TABLE "fabrics" DROP COLUMN "category_id";--> statement-breakpoint
ALTER TABLE "fabrics" DROP COLUMN "unit";--> statement-breakpoint
ALTER TABLE "fabrics" DROP COLUMN "composition_key";--> statement-breakpoint
ALTER TABLE "fabrics" DROP COLUMN "moq";--> statement-breakpoint
ALTER TABLE "fabrics" DROP COLUMN "roll_size";--> statement-breakpoint
ALTER TABLE "fabrics" DROP COLUMN "sample_available";--> statement-breakpoint
ALTER TABLE "fabrics" DROP COLUMN "repeat_supply";--> statement-breakpoint
ALTER TABLE "fabrics" DROP COLUMN "garments";--> statement-breakpoint
ALTER TABLE "fabrics" DROP COLUMN "feels";--> statement-breakpoint
DROP TYPE "public"."filter_type";