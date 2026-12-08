import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Sage customers per currency (dollar invoices): Sage gives a customer one
 * currency, so sage_customer_map is keyed by (email, currency). Existing rows
 * become ZAR through the column default. Idempotent; the old email-only unique
 * index is replaced by (email, currency).
 */
export class Migration20261130100000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`alter table "sage_customer_map" add column if not exists "currency" text not null default 'ZAR';`)
    this.addSql(`DROP INDEX IF EXISTS "IDX_sage_customer_map_email_unique";`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_sage_customer_map_email_currency_unique" ON "sage_customer_map" ("email", "currency");`)
  }

  async down(): Promise<void> {
    // Dollar rows would collide on email alone: drop them first.
    this.addSql(`DELETE FROM "sage_customer_map" WHERE "currency" <> 'ZAR';`)
    this.addSql(`DROP INDEX IF EXISTS "IDX_sage_customer_map_email_currency_unique";`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_sage_customer_map_email_unique" ON "sage_customer_map" ("email");`)
    this.addSql(`alter table "sage_customer_map" drop column if exists "currency";`)
  }
}
