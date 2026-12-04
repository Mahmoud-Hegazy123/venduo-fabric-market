ALTER TABLE "fabric_variants" ADD COLUMN "repeat_supply" "repeat_supply";--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "season" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "field_sources" jsonb DEFAULT '{}'::jsonb NOT NULL;