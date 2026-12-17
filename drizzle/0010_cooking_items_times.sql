DROP INDEX "cooking_run_items_one_per_animal";--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD COLUMN "finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD COLUMN "finished_by" integer;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD COLUMN "moved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD COLUMN "moved_to_run_id" integer;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD COLUMN "moved_by" integer;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD CONSTRAINT "cooking_run_items_finished_by_users_id_fk" FOREIGN KEY ("finished_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD CONSTRAINT "cooking_run_items_moved_to_run_id_cooking_runs_id_fk" FOREIGN KEY ("moved_to_run_id") REFERENCES "public"."cooking_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD CONSTRAINT "cooking_run_items_moved_by_users_id_fk" FOREIGN KEY ("moved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cooking_run_items_one_active" ON "cooking_run_items" USING btree ("animal_id") WHERE "cooking_run_items"."removed_at" is null and "cooking_run_items"."moved_at" is null and "cooking_run_items"."finished_at" is null;--> statement-breakpoint
CREATE INDEX "cooking_run_items_animal_idx" ON "cooking_run_items" USING btree ("animal_id");