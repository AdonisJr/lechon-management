CREATE TYPE "public"."slot_size" AS ENUM('small', 'large');--> statement-breakpoint
CREATE TABLE "cooking_schedules" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cooking_schedules_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"animal_id" integer NOT NULL,
	"slot_id" integer NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"units" integer DEFAULT 1 NOT NULL,
	"created_by" integer NOT NULL,
	"voided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cooking_schedules_order" CHECK ("cooking_schedules"."end_at" > "cooking_schedules"."start_at"),
	CONSTRAINT "cooking_schedules_units" CHECK ("cooking_schedules"."units" > 0)
);
--> statement-breakpoint
CREATE TABLE "cooking_slots" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cooking_slots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"size" "slot_size" DEFAULT 'large' NOT NULL,
	"capacity" integer DEFAULT 5 NOT NULL,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cooking_slots_capacity" CHECK ("cooking_slots"."capacity" between 1 and 50)
);
--> statement-breakpoint
ALTER TABLE "cooking_schedules" ADD CONSTRAINT "cooking_schedules_animal_id_animals_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_schedules" ADD CONSTRAINT "cooking_schedules_slot_id_cooking_slots_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."cooking_slots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cooking_schedules" ADD CONSTRAINT "cooking_schedules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cooking_schedules_one_open" ON "cooking_schedules" USING btree ("animal_id") WHERE "cooking_schedules"."voided_at" is null;--> statement-breakpoint
CREATE INDEX "cooking_schedules_slot_time_idx" ON "cooking_schedules" USING btree ("slot_id","start_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cooking_slots_name_key" ON "cooking_slots" USING btree (lower("name"));