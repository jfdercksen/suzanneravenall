import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Staff training video files on our own server (Johan, 21 Dec 2026): the
// upload collection, and the video and captions links on each training video.
// The Bunny ID becomes optional. Box copy, with the payload_migrations row:
// infra/scripts/migrations/payload-20261221-training-video-files.sql

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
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
  CREATE INDEX "payload_locked_documents_rels_training_video_files_id_idx" ON "payload"."payload_locked_documents_rels" USING btree ("training_video_files_id");`)
}

// Best effort: a record that has only a video file blocks restoring NOT NULL.
export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload"."payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_training_video_files_fk";
  DROP INDEX "payload"."payload_locked_documents_rels_training_video_files_id_idx";
  ALTER TABLE "payload"."payload_locked_documents_rels" DROP COLUMN "training_video_files_id";
  ALTER TABLE "payload"."training_videos" DROP COLUMN "video_file_id";
  ALTER TABLE "payload"."training_videos" DROP COLUMN "captions_file_id";
  DROP TABLE "payload"."training_video_files" CASCADE;
  ALTER TABLE "payload"."training_videos" ALTER COLUMN "bunny_video_id" SET NOT NULL;`)
}
