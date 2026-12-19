/**
 * clear-test-data-2026-12-19.ts: soft-deletes the shop's test orders,
 * customers and open carts that Johan approved row by row, then restarts
 * order numbers at 1001 (plan in lib/clear-test-data-plan.ts). Inside the
 * medusa container:
 *
 *   1. List (default, changes nothing): writes every candidate to CLEAR_CSV
 *      (default /tmp/clear-candidates-<time>.csv).
 *        docker compose exec medusa npx medusa exec ./src/scripts/clear-test-data-2026-12-19.ts
 *   2. Johan puts "yes" in the approve column of each row to delete and
 *      copies the file back into the container.
 *   3. Dry run against the approved file (still changes nothing):
 *        docker compose exec -e CLEAR_APPROVED=/tmp/approved.csv medusa npx medusa exec ./src/scripts/clear-test-data-2026-12-19.ts
 *   4. Apply:
 *        docker compose exec -e CLEAR_APPROVED=/tmp/approved.csv -e DRY_RUN=false medusa npx medusa exec ./src/scripts/clear-test-data-2026-12-19.ts
 *
 * Soft delete only, through the Order, Cart and Customer modules: the rows get
 * deleted_at and can be restored. Only approved rows that still exist with the
 * same kind and email are deleted. Order numbers restart at 1001 only when no
 * live order is left. Supabase rows, Thinkific enrolments, Vtiger contacts and
 * Sage are not touched: the buyer emails are printed for those lists.
 */

import { readFileSync, writeFileSync } from "node:fs"
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  approvedRows,
  candidatesCsv,
  FIRST_REAL_ORDER,
  planClear,
  sequenceResetAllowed,
  type Candidate,
} from "./lib/clear-test-data-plan"

type Rows = { rows?: Record<string, unknown>[] } | Record<string, unknown>[]
type Db = { raw(sql: string, bindings?: unknown[]): Promise<Rows> }
type SoftDeleter = (ids: string[]) => Promise<unknown>

const rowsOf = (res: Rows): Record<string, unknown>[] => (Array.isArray(res) ? res : res.rows ?? [])
const s = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v))

const ORDERS_SQL = `
SELECT o.id, o.display_id, o.email, o.created_at, o.currency_code, o.status
FROM "order" o WHERE o.deleted_at IS NULL ORDER BY o.display_id`
const CUSTOMERS_SQL = `
SELECT c.id, c.email, c.created_at, c.has_account,
       (SELECT count(*) FROM "order" o WHERE o.customer_id = c.id AND o.deleted_at IS NULL) AS orders
FROM customer c WHERE c.deleted_at IS NULL ORDER BY c.created_at`
const CARTS_SQL = `
SELECT c.id, c.email, c.created_at, c.currency_code
FROM cart c WHERE c.deleted_at IS NULL AND c.completed_at IS NULL ORDER BY c.created_at`

export default async function clearTestData({ container }: ExecArgs): Promise<void> {
  const dryRun = process.env.DRY_RUN !== "false"
  const approvedPath = (process.env.CLEAR_APPROVED ?? "").trim()
  const log = (line: string) => console.log(`[clear-test-data] ${line}`)
  const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Db

  const candidates: Candidate[] = [
    ...rowsOf(await db.raw(ORDERS_SQL)).map((r) => ({
      kind: "order" as const, id: s(r.id), number: s(r.display_id), email: s(r.email), created_at: s(r.created_at),
      total: "", currency: s(r.currency_code), note: s(r.status),
    })),
    ...rowsOf(await db.raw(CUSTOMERS_SQL)).map((r) => ({
      kind: "customer" as const, id: s(r.id), number: "", email: s(r.email), created_at: s(r.created_at), total: "", currency: "",
      note: `${s(r.orders)} live order(s)${r.has_account ? ", has a login" : ""}`,
    })),
    ...rowsOf(await db.raw(CARTS_SQL)).map((r) => ({
      kind: "cart" as const, id: s(r.id), number: "", email: s(r.email), created_at: s(r.created_at), total: "", currency: s(r.currency_code), note: "open cart",
    })),
  ]
  const count = (k: string) => candidates.filter((c) => c.kind === k).length
  log(`candidates: ${count("order")} order(s), ${count("customer")} customer(s), ${count("cart")} open cart(s)`)

  if (!approvedPath) {
    const out = process.env.CLEAR_CSV || `/tmp/clear-candidates-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`
    writeFileSync(out, candidatesCsv(candidates))
    log(`LIST ONLY: written to ${out}. Mark "yes" in the approve column, then run again with CLEAR_APPROVED=<file>. Nothing deleted.`)
    return
  }

  log(dryRun ? `DRY RUN against ${approvedPath}: nothing is deleted (DRY_RUN=false to apply)` : `APPLYING ${approvedPath}`)
  const plan = planClear(candidates, approvedRows(readFileSync(approvedPath, "utf8")))
  log(`to delete: ${plan.toDelete.order.length} order(s), ${plan.toDelete.customer.length} customer(s), ${plan.toDelete.cart.length} cart(s)`)
  log(`left alone (not approved): ${plan.notApproved.length}`)
  for (const r of plan.stale) log(`STALE approved row not deleted (gone or changed): ${r.kind} ${r.id} ${r.email}`)
  // Vtiger is not touched here: the test contacts are marked (never deleted) one
  // by one, outside this script, on their own approved list.
  for (const e of plan.emails) log(`buyer of a deleted order, to check against the Thinkific and Vtiger lists: ${e}`)

  const liveAfter = count("order") - plan.toDelete.order.length
  const [{ max } = { max: 0 }] = rowsOf(await db.raw(`SELECT COALESCE(max(display_id), 0) AS max FROM "order"`)) as Array<{ max: unknown }>
  const reset = sequenceResetAllowed(liveAfter, Number(max))
  log(`order numbers: ${reset.ok ? "restart, " : "NOT restarted: "}${reset.reason}`)

  if (dryRun) {
    log("dry run done")
    return
  }

  const order = container.resolve(Modules.ORDER) as unknown as { softDeleteOrders: SoftDeleter }
  const customer = container.resolve(Modules.CUSTOMER) as unknown as { softDeleteCustomers: SoftDeleter }
  const cart = container.resolve(Modules.CART) as unknown as { softDeleteCarts: SoftDeleter }
  const chunks = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / 100) }, (_, i) => list.slice(i * 100, i * 100 + 100))

  for (const ids of chunks(plan.toDelete.order)) await order.softDeleteOrders(ids)
  log(`${plan.toDelete.order.length} order(s) soft-deleted`)
  for (const ids of chunks(plan.toDelete.cart)) await cart.softDeleteCarts(ids)
  log(`${plan.toDelete.cart.length} cart(s) soft-deleted`)
  for (const ids of chunks(plan.toDelete.customer)) await customer.softDeleteCustomers(ids)
  log(`${plan.toDelete.customer.length} customer(s) soft-deleted`)

  // Re-check against the database, not the plan, before touching the sequence.
  const [{ n } = { n: 1 }] = rowsOf(await db.raw(`SELECT count(*) AS n FROM "order" WHERE deleted_at IS NULL`)) as Array<{ n: unknown }>
  const final = sequenceResetAllowed(Number(n), Number(max))
  if (final.ok) {
    await db.raw(`SELECT setval('public.order_display_id_seq', ?, true)`, [FIRST_REAL_ORDER - 1])
    log(`order numbers restarted: the next order is ${FIRST_REAL_ORDER}`)
  } else {
    log(`order numbers NOT restarted: ${final.reason}`)
  }
  log("done")
}
