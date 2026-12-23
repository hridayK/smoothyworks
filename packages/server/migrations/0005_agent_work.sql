CREATE TABLE "work" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"position" bigserial NOT NULL,
	"project_id" uuid NOT NULL,
	"branch" text NOT NULL,
	"plan_id" uuid,
	"commit" text,
	"reason" text,
	"actor_kind" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_plan_or_patch" CHECK (("work"."plan_id" IS NULL) = ("work"."commit" IS NOT NULL AND "work"."reason" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "work" ADD CONSTRAINT "work_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work" ADD CONSTRAINT "work_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_project_id_branch_position_index" ON "work" USING btree ("project_id","branch","position");