ALTER TYPE "public"."filter_type" ADD VALUE 'yesno';--> statement-breakpoint
CREATE TABLE "compositions" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feels" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "aliases_ar" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "swatch" text;--> statement-breakpoint
ALTER TABLE "category_filters" ADD COLUMN "note_en" text;--> statement-breakpoint
ALTER TABLE "category_filters" ADD COLUMN "note_ar" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "composition_key" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "swatch" text;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "verified" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_composition_key_compositions_key_fk" FOREIGN KEY ("composition_key") REFERENCES "public"."compositions"("key") ON DELETE no action ON UPDATE no action;