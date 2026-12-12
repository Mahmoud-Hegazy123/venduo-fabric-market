CREATE TABLE "fabric_trims" (
	"fabric_id" integer NOT NULL,
	"trim_id" integer NOT NULL,
	"source" text DEFAULT 'rule' NOT NULL,
	CONSTRAINT "fabric_trims_fabric_id_trim_id_pk" PRIMARY KEY("fabric_id","trim_id")
);
--> statement-breakpoint
ALTER TABLE "request_items" ADD COLUMN "quantity" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "request_items" ADD COLUMN "trim_of" integer;--> statement-breakpoint
ALTER TABLE "fabric_trims" ADD CONSTRAINT "fabric_trims_fabric_id_fabrics_id_fk" FOREIGN KEY ("fabric_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_trims" ADD CONSTRAINT "fabric_trims_trim_id_fabrics_id_fk" FOREIGN KEY ("trim_id") REFERENCES "public"."fabrics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fabric_trims_trim" ON "fabric_trims" USING btree ("trim_id");--> statement-breakpoint
ALTER TABLE "request_items" ADD CONSTRAINT "request_items_trim_of_fabrics_id_fk" FOREIGN KEY ("trim_of") REFERENCES "public"."fabrics"("id") ON DELETE no action ON UPDATE no action;