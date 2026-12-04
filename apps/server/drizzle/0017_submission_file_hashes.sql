ALTER TABLE "submission_files" ADD COLUMN "sha256" text;--> statement-breakpoint
ALTER TABLE "submission_files" ADD COLUMN "small_sha256" text;--> statement-breakpoint
ALTER TABLE "submission_files" ADD CONSTRAINT "submission_files_sha256_check" CHECK ("submission_files"."sha256" ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "submission_files" ADD CONSTRAINT "submission_files_small_sha256_check" CHECK ("submission_files"."small_sha256" ~ '^[0-9a-f]{64}$');