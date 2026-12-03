CREATE TABLE "structures" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL,
	"construction_key" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fabric_types" ADD COLUMN "structure_key" text;--> statement-breakpoint
ALTER TABLE "fabrics" ADD COLUMN "structure_key" text;--> statement-breakpoint
ALTER TABLE "structures" ADD CONSTRAINT "structures_construction_key_constructions_key_fk" FOREIGN KEY ("construction_key") REFERENCES "public"."constructions"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabric_types" ADD CONSTRAINT "fabric_types_structure_key_structures_key_fk" FOREIGN KEY ("structure_key") REFERENCES "public"."structures"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fabrics" ADD CONSTRAINT "fabrics_structure_key_structures_key_fk" FOREIGN KEY ("structure_key") REFERENCES "public"."structures"("key") ON DELETE no action ON UPDATE no action;