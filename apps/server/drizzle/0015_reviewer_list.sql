CREATE TABLE "role_invitation_lists" (
	"id" uuid PRIMARY KEY NOT NULL,
	"conference_id" uuid NOT NULL,
	"inviter_person_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"results" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "role_invitations" ADD COLUMN "invited_affiliation" text;--> statement-breakpoint
ALTER TABLE "role_invitations" ADD COLUMN "invited_country" text;--> statement-breakpoint
ALTER TABLE "role_invitations" ADD COLUMN "invited_languages" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "role_invitation_lists" ADD CONSTRAINT "role_invitation_lists_conference_id_conferences_id_fk" FOREIGN KEY ("conference_id") REFERENCES "public"."conferences"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_invitation_lists" ADD CONSTRAINT "role_invitation_lists_inviter_person_id_people_id_fk" FOREIGN KEY ("inviter_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;