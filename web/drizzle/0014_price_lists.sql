ALTER TABLE "catalog_imports" ADD COLUMN "kind" text DEFAULT 'catalog' NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_imports" ADD COLUMN "meta" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "fabric_offers" ADD COLUMN "pricing_meta" jsonb DEFAULT '{}'::jsonb NOT NULL;