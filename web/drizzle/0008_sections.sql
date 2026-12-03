CREATE TABLE "section_types" (
	"section_key" text NOT NULL,
	"fabric_type_key" text NOT NULL,
	CONSTRAINT "section_types_section_key_fabric_type_key_pk" PRIMARY KEY("section_key","fabric_type_key")
);
--> statement-breakpoint
CREATE TABLE "sections" (
	"key" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ar" text NOT NULL,
	"sort" smallint DEFAULT 0 NOT NULL,
	"aliases_ar" text DEFAULT '' NOT NULL,
	"image" text,
	"swatch" text,
	"weight_bands" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "section_types" ADD CONSTRAINT "section_types_section_key_sections_key_fk" FOREIGN KEY ("section_key") REFERENCES "public"."sections"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "section_types" ADD CONSTRAINT "section_types_fabric_type_key_fabric_types_key_fk" FOREIGN KEY ("fabric_type_key") REFERENCES "public"."fabric_types"("key") ON DELETE no action ON UPDATE no action;