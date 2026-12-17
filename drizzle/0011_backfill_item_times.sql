-- Animals in runs made before each animal had its own times take the times of their run.
UPDATE "cooking_run_items" AS i SET "started_at" = r."started_at"
FROM "cooking_runs" AS r WHERE r."id" = i."run_id" AND i."started_at" IS NULL AND i."removed_at" IS NULL AND r."started_at" IS NOT NULL;
--> statement-breakpoint
UPDATE "cooking_run_items" AS i SET "finished_at" = r."finished_at", "finished_by" = r."finished_by"
FROM "cooking_runs" AS r WHERE r."id" = i."run_id" AND i."finished_at" IS NULL AND i."removed_at" IS NULL AND r."finished_at" IS NOT NULL;
