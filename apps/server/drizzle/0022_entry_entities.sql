ALTER TABLE "contribution_entries" ADD COLUMN "entity_type" text;--> statement-breakpoint
ALTER TABLE "contribution_entries" ADD COLUMN "country_of_origin" text;--> statement-breakpoint
ALTER TABLE "contribution_entries" ADD COLUMN "credited_as" text;--> statement-breakpoint
ALTER TABLE "contribution_entries" ADD COLUMN "relators" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "contribution_entries" ADD COLUMN "work_primary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contribution_entries" ADD CONSTRAINT "contribution_entries_entity_type_check" CHECK ("contribution_entries"."entity_type" in ('person','group'));--> statement-breakpoint
ALTER TABLE "contribution_entries" ADD CONSTRAINT "contribution_entries_country_of_origin_check" CHECK ("contribution_entries"."country_of_origin" ~ '^[A-Z]{2}$');