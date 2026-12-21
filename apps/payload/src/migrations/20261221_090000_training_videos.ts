import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Staff training videos (21 Dec 2026): the list behind the website's
// /staff/training page. Box copy, with the payload_migrations row:
// infra/scripts/migrations/payload-20261221-training-videos.sql

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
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
  CREATE INDEX "payload_locked_documents_rels_training_videos_id_idx" ON "payload"."payload_locked_documents_rels" USING btree ("training_videos_id");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload"."payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_training_videos_fk";
  DROP INDEX "payload"."payload_locked_documents_rels_training_videos_id_idx";
  ALTER TABLE "payload"."payload_locked_documents_rels" DROP COLUMN "training_videos_id";
  DROP TABLE "payload"."training_videos" CASCADE;
  DROP TYPE "payload"."enum_training_videos_section";`)
}
