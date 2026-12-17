CREATE TABLE "cooking_run_items" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cooking_run_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"run_id" integer NOT NULL,
	"animal_id" integer NOT NULL,
	"added_by" integer NOT NULL,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cooking_runs" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cooking_runs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"slot_id" integer NOT NULL,
	"created_by" integer NOT NULL,
	"started_at" timestamp with time zone,
	"started_by" integer,
	"finished_at" timestamp with time zone,
	"finished_by" integer,
	"notes" text,
	"voided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cooking_runs_order" CHECK ("cooking_runs"."finished_at" is null or ("cooking_runs"."started_at" is not null and "cooking_runs"."finished_at" >= "cooking_runs"."started_at"))
);
--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD CONSTRAINT "cooking_run_items_run_id_cooking_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."cooking_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD CONSTRAINT "cooking_run_items_animal_id_animals_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_run_items" ADD CONSTRAINT "cooking_run_items_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_runs" ADD CONSTRAINT "cooking_runs_slot_id_cooking_slots_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."cooking_slots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_runs" ADD CONSTRAINT "cooking_runs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_runs" ADD CONSTRAINT "cooking_runs_started_by_users_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_runs" ADD CONSTRAINT "cooking_runs_finished_by_users_id_fk" FOREIGN KEY ("finished_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cooking_run_items_one_per_animal" ON "cooking_run_items" USING btree ("animal_id") WHERE "cooking_run_items"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "cooking_run_items_run_idx" ON "cooking_run_items" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cooking_runs_one_open_per_slot" ON "cooking_runs" USING btree ("slot_id") WHERE "cooking_runs"."finished_at" is null and "cooking_runs"."voided_at" is null;--> statement-breakpoint
CREATE INDEX "cooking_runs_slot_started_idx" ON "cooking_runs" USING btree ("slot_id","started_at");