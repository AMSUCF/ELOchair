ALTER TABLE "role_invitations" ADD COLUMN "invited_affiliation" text;--> statement-breakpoint
ALTER TABLE "role_invitations" ADD COLUMN "invited_country" text;--> statement-breakpoint
ALTER TABLE "role_invitations" ADD COLUMN "invited_languages" text[] DEFAULT '{}'::text[] NOT NULL;