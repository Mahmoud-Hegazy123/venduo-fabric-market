DROP INDEX "fabric_variants_color";--> statement-breakpoint
ALTER TABLE "fabric_variants" ADD COLUMN "supplier_color_name" text;--> statement-breakpoint
ALTER TABLE "fabric_variants" ADD COLUMN "hex" text;--> statement-breakpoint
ALTER TABLE "request_items" ADD COLUMN "variant_id" integer;--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_variant_id_fabric_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."fabric_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_variants" ADD CONSTRAINT "fabric_variants_color_code" UNIQUE NULLS NOT DISTINCT("fabric_id","color_id","supplier_color_code");