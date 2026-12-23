CREATE TABLE "glossary_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"term" text NOT NULL,
	"meaning" text NOT NULL,
	"other_names" json NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "glossary_suggestions" ADD CONSTRAINT "glossary_suggestions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_suggestions" ADD CONSTRAINT "glossary_suggestions_agent_id_agent_tokens_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent_tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "glossary_suggestions_project_id_index" ON "glossary_suggestions" USING btree ("project_id");