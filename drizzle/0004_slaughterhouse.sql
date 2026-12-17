CREATE TYPE "public"."delivered_by" AS ENUM('business', 'customer');--> statement-breakpoint
CREATE TABLE "slaughterhouse_records" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "slaughterhouse_records_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"animal_id" integer NOT NULL,
	"slaughterhouse_id" integer NOT NULL,
	"tag_number" text,
	"delivered_by_type" "delivered_by" NOT NULL,
	"delivered_by_name" text,
	"delivered_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone,
	"received_by" integer,
	"slaughtered_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"retrieved_at" timestamp with time zone,
	"tag_closed_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"notes" text,
	"created_by" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "slaughterhouses" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "slaughterhouses_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"address" text,
	"contact_number" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "slaughterhouses_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "slaughterhouse_records" ADD CONSTRAINT "slaughterhouse_records_animal_id_animals_id_fk" FOREIGN KEY ("animal_id") REFERENCES "public"."animals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughterhouse_records" ADD CONSTRAINT "slaughterhouse_records_slaughterhouse_id_slaughterhouses_id_fk" FOREIGN KEY ("slaughterhouse_id") REFERENCES "public"."slaughterhouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughterhouse_records" ADD CONSTRAINT "slaughterhouse_records_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slaughterhouse_records" ADD CONSTRAINT "slaughterhouse_records_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "slaughter_records_one_trip" ON "slaughterhouse_records" USING btree ("animal_id") WHERE "slaughterhouse_records"."voided_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "slaughter_records_open_tag" ON "slaughterhouse_records" USING btree ("slaughterhouse_id","tag_number") WHERE "slaughterhouse_records"."tag_number" is not null and "slaughterhouse_records"."tag_closed_at" is null and "slaughterhouse_records"."voided_at" is null;--> statement-breakpoint
CREATE INDEX "slaughter_records_house_idx" ON "slaughterhouse_records" USING btree ("slaughterhouse_id");