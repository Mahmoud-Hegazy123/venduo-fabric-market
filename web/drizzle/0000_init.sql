CREATE TYPE "public"."actor_role" AS ENUM('brand', 'venduo', 'supplier');--> statement-breakpoint
CREATE TYPE "public"."event_kind" AS ENUM('created', 'status', 'message', 'update');--> statement-breakpoint
CREATE TYPE "public"."fabric_unit" AS ENUM('m', 'kg');--> statement-breakpoint
CREATE TYPE "public"."filter_type" AS ENUM('one', 'many', 'bool');--> statement-breakpoint
CREATE TYPE "public"."managed_by" AS ENUM('venduo', 'supplier');--> statement-breakpoint
CREATE TYPE "public"."repeat_supply" AS ENUM('regular', 'limited', 'leftover');--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('new', 'contacting_supplier', 'answered', 'ordered', 'shipped', 'delivered', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."request_type" AS ENUM('sample', 'quote', 'buy', 'reorder');--> statement-breakpoint
CREATE TYPE "public"."supplier_type" AS ENUM('mill', 'trader');--> statement-breakpoint
CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"image" text,
	"weight_bands" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "category_filters" (
	"id" serial PRIMARY KEY NOT NULL,
	"category_id" text NOT NULL,
	"key" text NOT NULL,
	"type" "filter_type" NOT NULL,
	"label_en" text NOT NULL,
	"label_ar" text NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collections" (
	"id" serial PRIMARY KEY NOT NULL,
	"brand_external_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "colors" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"swatch" text NOT NULL,
	CONSTRAINT "colors_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "fabric_colors" (
	"fabric_id" integer NOT NULL,
	"color_id" integer NOT NULL,
	CONSTRAINT "fabric_colors_fabric_id_color_id_pk" PRIMARY KEY("fabric_id","color_id")
);
--> statement-breakpoint
CREATE TABLE "fabric_media" (
	"id" serial PRIMARY KEY NOT NULL,
	"fabric_id" integer NOT NULL,
	"url" text NOT NULL,
	"kind" text DEFAULT 'image' NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fabric_prices" (
	"id" serial PRIMARY KEY NOT NULL,
	"fabric_id" integer NOT NULL,
	"min_qty" numeric(10, 2) NOT NULL,
	"price" numeric(10, 2)
);
--> statement-breakpoint
CREATE TABLE "fabrics" (
	"id" serial PRIMARY KEY NOT NULL,
	"supplier_id" integer NOT NULL,
	"category_id" text NOT NULL,
	"supplier_ref" text NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"unit" "fabric_unit" DEFAULT 'm' NOT NULL,
	"gsm" smallint,
	"width_cm" smallint,
	"composition_en" text DEFAULT '' NOT NULL,
	"composition_ar" text DEFAULT '' NOT NULL,
	"shrinkage_pct" numeric(4, 1),
	"sanforized" boolean DEFAULT false NOT NULL,
	"moq" numeric(10, 2) DEFAULT 0 NOT NULL,
	"roll_size" numeric(10, 2),
	"sample_available" boolean DEFAULT true NOT NULL,
	"repeat_supply" "repeat_supply" DEFAULT 'regular' NOT NULL,
	"garments" text[] DEFAULT '{}'::text[] NOT NULL,
	"feels" text[] DEFAULT '{}'::text[] NOT NULL,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"catalog_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "garments" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"kind" "event_kind" NOT NULL,
	"status" "request_status",
	"body" text DEFAULT '' NOT NULL,
	"visible_to_brand" boolean DEFAULT false NOT NULL,
	"author_role" "actor_role" NOT NULL,
	"author_external_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"fabric_id" integer NOT NULL,
	"color_id" integer
);
--> statement-breakpoint
CREATE TABLE "requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"brand_external_id" text NOT NULL,
	"created_by_external_id" text NOT NULL,
	"supplier_id" integer NOT NULL,
	"type" "request_type" NOT NULL,
	"status" "request_status" DEFAULT 'new' NOT NULL,
	"quantity" numeric(10, 2),
	"needed_by" date,
	"sample_size" text,
	"delivery_address" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"quoted_price" numeric(10, 2),
	"quote_valid_until" date,
	"tracking_number" text,
	"source_request_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_fabrics" (
	"id" serial PRIMARY KEY NOT NULL,
	"brand_external_id" text NOT NULL,
	"fabric_id" integer NOT NULL,
	"collection_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"type" "supplier_type" NOT NULL,
	"area_en" text DEFAULT '' NOT NULL,
	"area_ar" text DEFAULT '' NOT NULL,
	"specialty_en" text DEFAULT '' NOT NULL,
	"specialty_ar" text DEFAULT '' NOT NULL,
	"founded_year" smallint,
	"reply_hours" smallint,
	"logo" text,
	"managed_by" "managed_by" DEFAULT 'venduo' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "category_filters" ADD CONSTRAINT "category_filters_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_colors" ADD CONSTRAINT "fabric_colors_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_colors" ADD CONSTRAINT "fabric_colors_color_id_colors_id_fk" FOREIGN KEY ("color_id") REFERENCES "public"."colors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_media" ADD CONSTRAINT "fabric_media_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_prices" ADD CONSTRAINT "fabric_prices_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_events" ADD CONSTRAINT "request_events_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_color_id_colors_id_fk" FOREIGN KEY ("color_id") REFERENCES "public"."colors"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_fabrics" ADD CONSTRAINT "saved_fabrics_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_fabrics" ADD CONSTRAINT "saved_fabrics_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "category_filters_cat_key" ON "category_filters" USING btree ("category_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "collections_brand_name" ON "collections" USING btree ("brand_external_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "fabric_prices_tier" ON "fabric_prices" USING btree ("fabric_id","min_qty");--> statement-breakpoint
CREATE UNIQUE INDEX "fabrics_supplier_ref" ON "fabrics" USING btree ("supplier_id","supplier_ref");--> statement-breakpoint
CREATE INDEX "fabrics_category" ON "fabrics" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "request_events_request" ON "request_events" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "requests_brand" ON "requests" USING btree ("brand_external_id");--> statement-breakpoint
CREATE INDEX "requests_status" ON "requests" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "saved_fabrics_brand_fabric" ON "saved_fabrics" USING btree ("brand_external_id","fabric_id");