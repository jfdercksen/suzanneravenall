-- Payload CMS: staff training video files on our own server (21 Dec 2026),
-- for the review/production box. Same SQL as
-- apps/payload/src/migrations/20261221_140000_training_video_files.ts (UP),
-- plus the payload_migrations row so a later `payload migrate` treats it as
-- applied. The Payload container does not run migrations itself, so this is
-- applied by hand against the payload database:
--   docker compose exec -T postgres psql -U <user> -d <payload db> -v ON_ERROR_STOP=1 < this file
-- Needs payload-20261221-training-videos.sql first. Apply BEFORE the payload
-- deploy that adds the file collection.
-- Idempotence: the whole change is skipped when the file table already exists.

BEGIN;
DO $$
BEGIN
  IF to_regclass('"payload"."training_videos"') IS NULL THEN
    RAISE EXCEPTION 'payload.training_videos is missing: apply payload-20261221-training-videos.sql first';
  END IF;
  IF to_regclass('"payload"."training_video_files"') IS NOT NULL THEN
    RAISE NOTICE 'training_video_files already exists; nothing to do';
    RETURN;
  END IF;

  CREATE TABLE "payload"."training_video_files" (
    "id" serial PRIMARY KEY NOT NULL,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "url" varchar,
    "thumbnail_u_r_l" varchar,
    "filename" varchar,
    "mime_type" varchar,
    "filesize" numeric,
    "width" numeric,
    "height" numeric,
    "focal_x" numeric,
    "focal_y" numeric
  );
  ALTER TABLE "payload"."training_videos" ALTER COLUMN "bunny_video_id" DROP NOT NULL;
  ALTER TABLE "payload"."training_videos" ADD COLUMN "video_file_id" integer;
  ALTER TABLE "payload"."training_videos" ADD COLUMN "captions_file_id" integer;
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD COLUMN "training_video_files_id" integer;
  CREATE INDEX "training_video_files_updated_at_idx" ON "payload"."training_video_files" USING btree ("updated_at");
  CREATE INDEX "training_video_files_created_at_idx" ON "payload"."training_video_files" USING btree ("created_at");
  CREATE UNIQUE INDEX "training_video_files_filename_idx" ON "payload"."training_video_files" USING btree ("filename");
  ALTER TABLE "payload"."training_videos" ADD CONSTRAINT "training_videos_video_file_id_training_video_files_id_fk" FOREIGN KEY ("video_file_id") REFERENCES "payload"."training_video_files"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload"."training_videos" ADD CONSTRAINT "training_videos_captions_file_id_training_video_files_id_fk" FOREIGN KEY ("captions_file_id") REFERENCES "payload"."training_video_files"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_training_video_files_fk" FOREIGN KEY ("training_video_files_id") REFERENCES "payload"."training_video_files"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "training_videos_video_file_idx" ON "payload"."training_videos" USING btree ("video_file_id");
  CREATE INDEX "training_videos_captions_file_idx" ON "payload"."training_videos" USING btree ("captions_file_id");
  CREATE INDEX "payload_locked_documents_rels_training_video_files_id_idx" ON "payload"."payload_locked_documents_rels" USING btree ("training_video_files_id");
END $$;

INSERT INTO "payload"."payload_migrations" ("name", "batch")
SELECT '20261221_140000_training_video_files', (SELECT COALESCE(MAX("batch"), 0) + 1 FROM "payload"."payload_migrations")
WHERE NOT EXISTS (SELECT 1 FROM "payload"."payload_migrations" WHERE "name" = '20261221_140000_training_video_files');

COMMIT;
