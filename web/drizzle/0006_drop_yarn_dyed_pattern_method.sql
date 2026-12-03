-- "Yarn dyed" is a finish state, not a pattern method: keep it in one list only.
UPDATE "fabrics" SET "pattern_method_key" = NULL, "finish_state_key" = 'yarn_dyed' WHERE "pattern_method_key" = 'yarn_dyed';--> statement-breakpoint
DELETE FROM "pattern_methods" WHERE "key" = 'yarn_dyed';
