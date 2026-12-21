-- Payload CMS: staff training videos (21 Dec 2026), for the review/production box.
-- Same SQL as apps/payload/src/migrations/20261221_090000_training_videos.ts (UP),
-- plus the payload_migrations row so a later `payload migrate` treats it as
-- applied. The Payload container does not run migrations itself, so this is
-- applied by hand against the payload database:
--   docker compose exec -T postgres psql -U <user> -d <payload db> -v ON_ERROR_STOP=1 < this file
-- Apply BEFORE the payload deploy that adds the collection: without the table
-- the CMS list and the website's /staff/training page cannot read it.
-- Idempotence: the whole file is skipped when the table already exists.

BEGIN;
DO $$
BEGIN
  IF to_regclass('"payload"."training_videos"') IS NOT NULL THEN
    RAISE NOTICE 'training_videos already exists; nothing to do';
    RETURN;
  END IF;

  CREATE TYPE "payload"."enum_training_videos_section" AS ENUM('getting-started', 'shop', 'bookings', 'content');
  CREATE TABLE "payload"."training_videos" (
    "id" serial PRIMARY KEY NOT NULL,
    "title" varchar NOT NULL,
    "section" "payload"."enum_training_videos_section" DEFAULT 'getting-started' NOT NULL,
    "sort_order" numeric DEFAULT 10 NOT NULL,
    "published" boolean DEFAULT true,
    "bunny_video_id" varchar NOT NULL,
    "summary" varchar,
    "script" varchar,
    "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
    "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD COLUMN "training_videos_id" integer;
  CREATE INDEX "training_videos_updated_at_idx" ON "payload"."training_videos" USING btree ("updated_at");
  CREATE INDEX "training_videos_created_at_idx" ON "payload"."training_videos" USING btree ("created_at");
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_training_videos_fk" FOREIGN KEY ("training_videos_id") REFERENCES "payload"."training_videos"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_training_videos_id_idx" ON "payload"."payload_locked_documents_rels" USING btree ("training_videos_id");
END $$;

INSERT INTO "payload"."payload_migrations" ("name", "batch")
SELECT '20261221_090000_training_videos', (SELECT COALESCE(MAX("batch"), 0) + 1 FROM "payload"."payload_migrations")
WHERE NOT EXISTS (SELECT 1 FROM "payload"."payload_migrations" WHERE "name" = '20261221_090000_training_videos');

COMMIT;
