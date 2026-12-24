ALTER TABLE "plans" DROP CONSTRAINT "plans_projectId_feature_unique";--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "plans_project_id_feature_index" ON "plans" USING btree ("project_id","feature") WHERE "plans"."deleted_at" IS NULL;