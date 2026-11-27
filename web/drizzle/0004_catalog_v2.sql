CREATE TYPE "public"."drape_level" AS ENUM('high', 'medium', 'low');--> statement-breakpoint
CREATE TYPE "public"."fiber_class" AS ENUM('natural', 'regenerated', 'synthetic');--> statement-breakpoint
CREATE TYPE "public"."offer_kind" AS ENUM('ready', 'made_to_order', 'deadstock', 'pre_order');--> statement-breakpoint
CREATE TYPE "public"."opacity_level" AS ENUM('sheer', 'semi_opaque', 'opaque');--> statement-breakpoint
CREATE TYPE "public"."sale_unit" AS ENUM('m', 'kg', 'roll');--> statement-breakpoint
CREATE TYPE "public"."sample_kind" AS ENUM('swatch', 'hanger', 'metre', 'yardage');--> statement-breakpoint
CREATE TYPE "public"."stretch_kind" AS ENUM('none', 'two_way', 'four_way');--> statement-breakpoint
CREATE TYPE "public"."synonym_entity" AS ENUM('fiber', 'fabric_type', 'color', 'garment', 'finish_state', 'pattern_type');--> statement-breakpoint
CREATE TYPE "public"."width_form" AS ENUM('open', 'tubular');--> statement-breakpoint
CREATE TABLE "certifications" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "color_families" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL,
	"swatch" text
);
--> statement-breakpoint
CREATE TABLE "constructions" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL,
	"default_unit" "sale_unit" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "countries" (
	"code" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fabric_certifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"fabric_id" integer NOT NULL,
	"certification_key" text NOT NULL,
	"file_url" text,
	"expires_at" date
);
--> statement-breakpoint
CREATE TABLE "fabric_end_uses" (
	"fabric_id" integer NOT NULL,
	"garment_key" text NOT NULL,
	CONSTRAINT "fabric_end_uses_fabric_id_garment_key_pk" PRIMARY KEY("fabric_id","garment_key")
);
--> statement-breakpoint
CREATE TABLE "fabric_fibers" (
	"id" serial PRIMARY KEY NOT NULL,
	"fabric_id" integer NOT NULL,
	"fiber_key" text NOT NULL,
	"pct" numeric(5, 2) NOT NULL,
	"recycled" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fabric_offers" (
	"id" serial PRIMARY KEY NOT NULL,
	"fabric_id" integer NOT NULL,
	"kind" "offer_kind" DEFAULT 'ready' NOT NULL,
	"unit" "sale_unit" NOT NULL,
	"roll_size" numeric(10, 2),
	"roll_size_unit" "fabric_unit",
	"moq" numeric(10, 2) DEFAULT 0 NOT NULL,
	"lead_days_min" smallint,
	"lead_days_max" smallint,
	"repeat_supply" "repeat_supply" DEFAULT 'regular' NOT NULL,
	"custom_color" boolean DEFAULT false NOT NULL,
	"custom_color_moq" numeric(10, 2),
	"currency" text DEFAULT 'EGP' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fabric_performance" (
	"fabric_id" integer NOT NULL,
	"property_key" text NOT NULL,
	CONSTRAINT "fabric_performance_fabric_id_property_key_pk" PRIMARY KEY("fabric_id","property_key")
);
--> statement-breakpoint
CREATE TABLE "fabric_types" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL,
	"construction_key" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fabric_variants" (
	"id" serial PRIMARY KEY NOT NULL,
	"fabric_id" integer NOT NULL,
	"color_id" integer NOT NULL,
	"supplier_color_code" text,
	"pantone" text,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fibers" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL,
	"class" "fiber_class" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "finish_states" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "offer_price_tiers" (
	"id" serial PRIMARY KEY NOT NULL,
	"offer_id" integer NOT NULL,
	"min_qty" numeric(10, 2) NOT NULL,
	"price" numeric(10, 2)
);
--> statement-breakpoint
CREATE TABLE "pattern_methods" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pattern_types" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "performance_properties" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sample_options" (
	"id" serial PRIMARY KEY NOT NULL,
	"fabric_id" integer NOT NULL,
	"kind" "sample_kind" NOT NULL,
	"price" numeric(10, 2),
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "synonyms" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity" "synonym_entity" NOT NULL,
	"entity_key" text NOT NULL,
	"term" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "colors" ADD COLUMN "family_key" text;--> statement-breakpoint
ALTER TABLE "fabric_media" ADD COLUMN "variant_id" integer;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "segment" text DEFAULT 'apparel' NOT NULL;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "fabric_type_key" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "glm" smallint;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "width_form" "width_form";--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "stretch" "stretch_kind";--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "stretch_pct" numeric(5, 1);--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "finish_state_key" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "pattern_type_key" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "pattern_method_key" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "opacity" "opacity_level";--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "drape" "drape_level";--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "origin_country" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "care_instructions" text;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "country_code" text;--> statement-breakpoint
ALTER TABLE "fabric_certifications" ADD CONSTRAINT "fabric_certifications_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_certifications" ADD CONSTRAINT "fabric_certifications_certification_key_certifications_key_fk" FOREIGN KEY ("certification_key") REFERENCES "public"."certifications"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_end_uses" ADD CONSTRAINT "fabric_end_uses_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_end_uses" ADD CONSTRAINT "fabric_end_uses_garment_key_garments_key_fk" FOREIGN KEY ("garment_key") REFERENCES "public"."garments"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_fibers" ADD CONSTRAINT "fabric_fibers_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_fibers" ADD CONSTRAINT "fabric_fibers_fiber_key_fibers_key_fk" FOREIGN KEY ("fiber_key") REFERENCES "public"."fibers"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_offers" ADD CONSTRAINT "fabric_offers_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_performance" ADD CONSTRAINT "fabric_performance_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_performance" ADD CONSTRAINT "fabric_performance_property_key_performance_properties_key_fk" FOREIGN KEY ("property_key") REFERENCES "public"."performance_properties"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_types" ADD CONSTRAINT "fabric_types_construction_key_constructions_key_fk" FOREIGN KEY ("construction_key") REFERENCES "public"."constructions"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_variants" ADD CONSTRAINT "fabric_variants_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_variants" ADD CONSTRAINT "fabric_variants_color_id_colors_id_fk" FOREIGN KEY ("color_id") REFERENCES "public"."colors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_price_tiers" ADD CONSTRAINT "offer_price_tiers_offer_id_fabric_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."fabric_offers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sample_options" ADD CONSTRAINT "sample_options_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fabric_fibers_unique" ON "fabric_fibers" USING btree ("fabric_id","fiber_key","recycled");--> statement-breakpoint
CREATE INDEX "fabric_offers_fabric" ON "fabric_offers" USING btree ("fabric_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fabric_variants_color" ON "fabric_variants" USING btree ("fabric_id","color_id");--> statement-breakpoint
CREATE UNIQUE INDEX "offer_price_tiers_tier" ON "offer_price_tiers" USING btree ("offer_id","min_qty");--> statement-breakpoint
CREATE UNIQUE INDEX "synonyms_entity_term" ON "synonyms" USING btree ("entity","entity_key","term");--> statement-breakpoint
ALTER TABLE "fabric_media" ADD CONSTRAINT "fabric_media_variant_id_fabric_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."fabric_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_fabric_type_key_fabric_types_key_fk" FOREIGN KEY ("fabric_type_key") REFERENCES "public"."fabric_types"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_finish_state_key_finish_states_key_fk" FOREIGN KEY ("finish_state_key") REFERENCES "public"."finish_states"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_pattern_type_key_pattern_types_key_fk" FOREIGN KEY ("pattern_type_key") REFERENCES "public"."pattern_types"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_pattern_method_key_pattern_methods_key_fk" FOREIGN KEY ("pattern_method_key") REFERENCES "public"."pattern_methods"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_origin_country_countries_code_fk" FOREIGN KEY ("origin_country") REFERENCES "public"."countries"("code") ON DELETE no action ON UPDATE no action;