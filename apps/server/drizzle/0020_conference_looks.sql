CREATE TABLE "conference_looks" (
	"conference_id" uuid PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"look" jsonb NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"saved_by_person_id" uuid,
	CONSTRAINT "conference_looks_version_check" CHECK ("conference_looks"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "conference_looks" ADD CONSTRAINT "conference_looks_conference_id_conferences_id_fk" FOREIGN KEY ("conference_id") REFERENCES "public"."conferences"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_looks" ADD CONSTRAINT "conference_looks_saved_by_person_id_people_id_fk" FOREIGN KEY ("saved_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;