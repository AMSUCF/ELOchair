ALTER TABLE "people" ADD COLUMN "test_of_conference_id" uuid;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "test_key" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "acting_as_person_id" uuid;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "test" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_test_of_conference_id_conferences_id_fk" FOREIGN KEY ("test_of_conference_id") REFERENCES "public"."conferences"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_acting_as_person_id_people_id_fk" FOREIGN KEY ("acting_as_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;