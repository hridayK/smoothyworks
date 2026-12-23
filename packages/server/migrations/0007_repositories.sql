CREATE TABLE "repositories" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"folder" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "repositories" ADD CONSTRAINT "repositories_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;