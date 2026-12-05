CREATE TYPE "public"."availability" AS ENUM('in_stock', 'made_to_order', 'out_of_stock');--> statement-breakpoint
CREATE TYPE "public"."draft_status" AS ENUM('draft', 'saved', 'removed');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('uploading', 'reading', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "catalog_import_drafts" (
	"id" serial PRIMARY KEY NOT NULL,
	"import_id" integer NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL,
	"data" jsonb NOT NULL,
	"status" "draft_status" DEFAULT 'draft' NOT NULL,
	"fabric_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalog_imports" (
	"id" serial PRIMARY KEY NOT NULL,
	"supplier_id" integer NOT NULL,
	"file_name" text NOT NULL,
	"file_bytes" integer NOT NULL,
	"pdf_url" text,
	"parts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"page_count" smallint,
	"status" "import_status" DEFAULT 'uploading' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fabric_media" ADD COLUMN "source" text DEFAULT 'upload' NOT NULL;--> statement-breakpoint
ALTER TABLE "fabric_media" ADD COLUMN "meta" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "fabric_offers" ADD COLUMN "stock_qty" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "fabric_offers" ADD COLUMN "availability" "availability";--> statement-breakpoint
ALTER TABLE "catalog_import_drafts" ADD CONSTRAINT "catalog_import_drafts_import_id_catalog_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."catalog_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_import_drafts" ADD CONSTRAINT "catalog_import_drafts_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_imports" ADD CONSTRAINT "catalog_imports_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalog_import_drafts_import" ON "catalog_import_drafts" USING btree ("import_id");