CREATE TABLE "contribution_entries" (
	"submission_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"name" text,
	"affiliation" text,
	"bio" text,
	"link" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"saved_at" timestamp with time zone,
	"saved_by_person_id" uuid,
	CONSTRAINT "contribution_entries_submission_id_person_id_pk" PRIMARY KEY("submission_id","person_id")
);
--> statement-breakpoint
ALTER TABLE "contribution_entries" ADD CONSTRAINT "contribution_entries_saved_by_person_id_people_id_fk" FOREIGN KEY ("saved_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contribution_entries" ADD CONSTRAINT "contribution_entries_contribution_fk" FOREIGN KEY ("submission_id","person_id") REFERENCES "public"."contributions"("submission_id","person_id") ON DELETE cascade ON UPDATE no action;