ALTER TYPE "public"."import_status" ADD VALUE 'queued' BEFORE 'reading';--> statement-breakpoint
ALTER TABLE "catalog_imports" ADD COLUMN "file_hash" text;--> statement-breakpoint
CREATE INDEX "catalog_imports_hash" ON "catalog_imports" USING btree ("file_hash");