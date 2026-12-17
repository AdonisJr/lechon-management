DROP TABLE "seasons" CASCADE;--> statement-breakpoint
ALTER TABLE "packages" DROP COLUMN "season";--> statement-breakpoint
DROP TYPE "public"."package_season";