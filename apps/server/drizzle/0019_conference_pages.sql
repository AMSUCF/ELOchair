CREATE TABLE "conference_pages" (
	"conference_id" uuid PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"draft" jsonb NOT NULL,
	"draft_saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"draft_saved_by_person_id" uuid,
	"published" jsonb,
	"published_at" timestamp with time zone,
	"published_by_person_id" uuid,
	"previous" jsonb,
	"previous_published_at" timestamp with time zone,
	"loaded_sha256" text,
	CONSTRAINT "conference_pages_version_check" CHECK ("conference_pages"."version" >= 1),
	CONSTRAINT "conference_pages_loaded_sha256_check" CHECK ("conference_pages"."loaded_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "page_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conference_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"bytes" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"description" text NOT NULL,
	"storage_name" text NOT NULL,
	"added_by_person_id" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seq" bigserial NOT NULL,
	"sha256" text NOT NULL,
	"small_sha256" text,
	CONSTRAINT "page_images_storage_name_unique" UNIQUE("storage_name"),
	CONSTRAINT "page_images_kind_check" CHECK ("page_images"."kind" in ('jpeg','png','webp')),
	CONSTRAINT "page_images_storage_name_check" CHECK ("page_images"."storage_name" ~ '^[0-9a-f]{32}[.](jpg|png|webp)$'),
	CONSTRAINT "page_images_sha256_check" CHECK ("page_images"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "page_images_small_sha256_check" CHECK ("page_images"."small_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "conference_pages" ADD CONSTRAINT "conference_pages_conference_id_conferences_id_fk" FOREIGN KEY ("conference_id") REFERENCES "public"."conferences"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_pages" ADD CONSTRAINT "conference_pages_draft_saved_by_person_id_people_id_fk" FOREIGN KEY ("draft_saved_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_pages" ADD CONSTRAINT "conference_pages_published_by_person_id_people_id_fk" FOREIGN KEY ("published_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_images" ADD CONSTRAINT "page_images_conference_id_conferences_id_fk" FOREIGN KEY ("conference_id") REFERENCES "public"."conferences"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_images" ADD CONSTRAINT "page_images_added_by_person_id_people_id_fk" FOREIGN KEY ("added_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_images_conference_idx" ON "page_images" USING btree ("conference_id");