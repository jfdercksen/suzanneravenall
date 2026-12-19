/**
 * whole-units-2026-12-19.ts: the shop's prices go from cents to whole units
 * (Johan, "Full fix first", 19 Dec 2026; plan in lib/whole-units-plan.ts).
 * Run ONLY in the switch-over window, after the code that reads whole units is
 * deployed and with checkout closed, inside the medusa container:
 *
 *   Dry run (default, changes nothing, writes the before/after list):
 *     docker compose exec medusa npx medusa exec ./src/scripts/whole-units-2026-12-19.ts
 *   Apply:
 *     docker compose exec -e DRY_RUN=false medusa npx medusa exec ./src/scripts/whole-units-2026-12-19.ts
 *
 * Apply does, in ONE database transaction, with new carts held off by a lock:
 * every price amount and its raw_amount divided by 100 (soft-deleted ones
 * too); the region rules removed from dollar prices whose set has no plain
 * dollar price; the store marked (metadata.whole_units_since, the time after
 * the lock). Then, through the Pricing module, it adds the dollar prices in
 * PRICES_TO_ADD that are still missing.
 *
 * The marker is the switch: from the deploy until it commits, checkout is
 * closed (web lib/cart/whole-units.ts, Medusa lib/whole-units-gate.ts); after
 * it, any cart older than the marker is refused and never chased. Nothing is
 * set by hand. Orders are not converted, so the run is refused while any live
 * order exists (clear-test-data-2026-12-19.ts first; Johan, 19 Dec 2026: all
 * test data). A price edited after the deploy blocks until it is listed by
 * hand (WHOLE_UNITS_CONFIRM_CENTS or WHOLE_UNITS_KEEP, comma-separated ids).
 *
 * Safe to run twice: with the marker set, the conversion is refused and only
 * the missing additions run; without it, a median price under R100 in cents
 * is read as "already converted" and blocks. The list goes to WHOLE_UNITS_CSV (default
 * /tmp/whole-units-<time>.csv): the record to put any price back by hand.
 * Exits non-zero on any blocker; nothing is written then.
 */

import { writeFileSync } from "node:fs"
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { centsToUnits, planCsv, planWholeUnits, rawFor, WHOLE_UNITS_MARKER, type PriceRow } from "./lib/whole-units-plan"

type Rows = { rows?: Record<string, unknown>[] } | Record<string, unknown>[]
type Trx = { raw(sql: string, bindings?: unknown[]): Promise<Rows> }
type Knex = Trx & { transaction<T>(fn: (trx: Trx) => Promise<T>): Promise<T> }
type PricingModule = {
  addPrices(input: { priceSetId: string; prices: Array<{ amount: number; currency_code: string }> }): Promise<unknown>
}

const rowsOf = (res: Rows): Record<string, unknown>[] => (Array.isArray(res) ? res : res.rows ?? [])

const PRICES_SQL = `
SELECT p.id, p.price_set_id, p.currency_code, p.amount, p.raw_amount, p.rules_count, p.price_list_id, p.updated_at,
       COALESCE(array_remove(array_agg(DISTINCT r.attribute), NULL), '{}') AS rule_attributes,
       min(pr.title) AS product_title, min(pv.title) AS variant_title, min(pr.status) AS product_status
FROM price p
LEFT JOIN price_rule r ON r.price_id = p.id AND r.deleted_at IS NULL
LEFT JOIN product_variant_price_set vps ON vps.price_set_id = p.price_set_id AND vps.deleted_at IS NULL
LEFT JOIN product_variant pv ON pv.id = vps.variant_id AND pv.deleted_at IS NULL
LEFT JOIN product pr ON pr.id = pv.product_id AND pr.deleted_at IS NULL
WHERE p.deleted_at IS NULL
GROUP BY p.id
ORDER BY min(pr.title), min(pv.title), p.currency_code`

/**
 * Amounts outside the price table that would stay in cents; the plan expects
 * none (read 19 Dec 2026). Shipping option prices live in the price table and
 * are converted with the rest, so they are not listed here.
 */
const OTHER_AMOUNTS_SQL = `
SELECT
  (SELECT count(*) FROM promotion_application_method WHERE deleted_at IS NULL AND type = 'fixed') AS fixed_vouchers,
  (SELECT count(*) FROM promotion_campaign_budget WHERE deleted_at IS NULL AND type = 'spend') AS spend_budgets,
  (SELECT count(*) FROM price_list WHERE deleted_at IS NULL) AS price_lists`

/**
 * Orders keep their amounts in cents (only prices are converted), so every
 * order would read 100 times too high afterwards. Johan, 19 Dec 2026: every
 * order so far is test data; clear-test-data-2026-12-19.ts runs first.
 */
const LIVE_ORDERS_SQL = `SELECT count(*) AS n FROM "order" WHERE deleted_at IS NULL`

/** Soft-deleted prices, converted too so that a restore never brings a cents price back. */
const DELETED_PRICES_SQL = `SELECT id, amount, raw_amount FROM price WHERE deleted_at IS NOT NULL`

const idList = (v: string | undefined): string[] => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean)

export default async function wholeUnits({ container }: ExecArgs): Promise<void> {
  const dryRun = process.env.DRY_RUN !== "false"
  const log = (line: string) => console.log(`[whole-units] ${line}`)
  log(dryRun ? "DRY RUN: nothing is written (DRY_RUN=false to apply)" : "APPLYING")

  const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Knex

  const [store] = rowsOf(await db.raw(`SELECT id, metadata FROM store WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1`))
  if (!store) {
    log("BLOCKER no store row")
    process.exitCode = 1
    return
  }
  const metadata = (store.metadata ?? {}) as Record<string, unknown>
  const converted = typeof metadata[WHOLE_UNITS_MARKER] === "string"
  if (converted) log(`the shop was converted at ${String(metadata[WHOLE_UNITS_MARKER])}: the conversion is skipped, only missing prices are added`)

  const [other] = rowsOf(await db.raw(OTHER_AMOUNTS_SQL))
  const blockers: string[] = []
  for (const [k, v] of Object.entries(other ?? {})) {
    if (Number(v) > 0) blockers.push(`${k}: ${String(v)} (the plan expects none; they would stay in cents)`)
  }
  const [orders] = rowsOf(await db.raw(LIVE_ORDERS_SQL))
  const liveOrders = Number(orders?.n ?? 0)
  if (!converted && liveOrders > 0) {
    blockers.push(`${liveOrders} live order(s): their amounts stay in cents and would read 100 times too high; run clear-test-data-2026-12-19.ts first`)
  }

  const rows = rowsOf(await db.raw(PRICES_SQL)).map((r) => ({
    ...r,
    rule_attributes: Array.isArray(r.rule_attributes) ? (r.rule_attributes as string[]) : [],
  })) as unknown as PriceRow[]

  // After the conversion the plan is only used for the additions; its updates are not applied.
  // A price edited since the whole-units code went live (WHOLE_UNITS_DEPLOYED_AT,
  // ISO; default the last 3 days) blocks until it is listed by hand:
  // WHOLE_UNITS_CONFIRM_CENTS=<price ids> are in cents, WHOLE_UNITS_KEEP=<price ids>
  // were typed in whole units and stay as they are.
  const deployedAt = Date.parse(process.env.WHOLE_UNITS_DEPLOYED_AT ?? "")
  const editedSince = new Date(Number.isNaN(deployedAt) ? Date.now() - 3 * 24 * 60 * 60 * 1000 : deployedAt)
  const plan = planWholeUnits(rows, undefined, {
    editedSince,
    confirmCents: idList(process.env.WHOLE_UNITS_CONFIRM_CENTS),
    keepAsIs: idList(process.env.WHOLE_UNITS_KEEP),
  })
  if (!converted) blockers.push(...plan.blockers)

  // Soft-deleted prices: converted in the same transaction, never a blocker.
  const deletedUpdates = rowsOf(await db.raw(DELETED_PRICES_SQL))
    .map((r) => ({ id: String(r.id), from: Number(r.amount), raw: r.raw_amount as PriceRow["raw_amount"] }))
    .filter((r) => Number.isInteger(r.from))
    .map((r) => ({ id: r.id, from: r.from, to: centsToUnits(r.from), rawTo: rawFor(centsToUnits(r.from), r.raw) }))
  if (!converted) log(`${deletedUpdates.length} soft-deleted price(s) converted too, so a restore brings no cents back`)

  const csvPath = process.env.WHOLE_UNITS_CSV || `/tmp/whole-units-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`
  writeFileSync(csvPath, planCsv(plan))
  log(`before/after list written to ${csvPath}`)

  if (!converted) {
    const byCurrency = new Map<string, number>()
    for (const u of plan.updates) byCurrency.set(u.currency, (byCurrency.get(u.currency) ?? 0) + 1)
    log(`${plan.updates.length} price(s) to convert: ${[...byCurrency].map(([c, n]) => `${c} ${n}`).join(", ")}`)
    for (const u of plan.updates.slice(0, 5)) log(`  e.g. ${u.product} / ${u.variant} ${u.currency}: ${u.from} -> ${u.to}`)
    for (const r of plan.rulesToPlain) log(`rule -> plain: ${r.product} / ${r.variant} (${r.priceId}) ${r.amount}`)
    for (const r of plan.rulesKept) log(`rule kept (a plain price exists): ${r.product} / ${r.variant} (${r.priceId})`)
  }
  for (const a of plan.adds) log(`${a.skip ? "skip" : "add"}: ${a.productTitle} / ${a.variantTitle} ${a.currency} ${a.amount}${a.skip ? ` (${a.skip})` : ""}`)
  for (const w of plan.warnings) log(`warning: ${w}`)
  for (const b of blockers) log(`BLOCKER ${b}`)

  if (blockers.length > 0) {
    log("nothing written: fix the blockers first")
    process.exitCode = 1
    return
  }
  if (dryRun) {
    log("dry run done")
    return
  }

  if (!converted) {
    let since = ""
    await db.transaction(async (trx) => {
      // Re-read the marker inside the transaction, locked, so two runs cannot both convert.
      const [locked] = rowsOf(await trx.raw(`SELECT metadata FROM store WHERE id = ? FOR UPDATE`, [store.id]))
      if (typeof ((locked?.metadata ?? {}) as Record<string, unknown>)[WHOLE_UNITS_MARKER] === "string") {
        throw new Error("another run converted the shop meanwhile; nothing written")
      }
      // No cart can be created while the prices change: a cart made in this
      // window would copy cents prices yet carry a time after the marker. Reads
      // go on; writes to carts wait the second or two this transaction takes.
      // The marker is the time AFTER the lock, so every cart older than it was
      // made on cents prices and every newer one on whole units.
      await trx.raw(`LOCK TABLE cart IN SHARE MODE`)
      const [clock] = rowsOf(await trx.raw(`SELECT clock_timestamp() AS now`))
      since = new Date(clock?.now as string | Date).toISOString()
      for (const u of plan.updates) {
        const res = await trx.raw(`UPDATE price SET amount = ?, raw_amount = ?::jsonb, updated_at = now() WHERE id = ? AND amount = ?`, [
          u.to,
          JSON.stringify(u.rawTo),
          u.id,
          u.from,
        ])
        // A price edited since it was read would be skipped silently and then
        // left in cents for good (the marker stops a rerun): roll everything back.
        const changed = (res as { rowCount?: number }).rowCount
        if (changed !== 1) {
          throw new Error(`price ${u.id} changed since it was read (${String(changed)} row(s) updated); nothing written, run again`)
        }
      }
      for (const d of deletedUpdates) {
        await trx.raw(`UPDATE price SET amount = ?, raw_amount = ?::jsonb WHERE id = ? AND amount = ? AND deleted_at IS NOT NULL`, [
          d.to,
          JSON.stringify(d.rawTo),
          d.id,
          d.from,
        ])
      }
      const ruleIds = plan.rulesToPlain.map((r) => r.priceId)
      if (ruleIds.length > 0) {
        // knex expands an array binding into a list, so the placeholders are spelled out.
        const list = ruleIds.map(() => "?").join(", ")
        await trx.raw(`UPDATE price_rule SET deleted_at = now() WHERE deleted_at IS NULL AND price_id IN (${list})`, ruleIds)
        await trx.raw(`UPDATE price SET rules_count = 0, updated_at = now() WHERE id IN (${list})`, ruleIds)
      }
      await trx.raw(`UPDATE store SET metadata = COALESCE(metadata, '{}'::jsonb) || ?::jsonb, updated_at = now() WHERE id = ?`, [
        JSON.stringify({ [WHOLE_UNITS_MARKER]: since }),
        store.id,
      ])
    })
    log(`converted ${plan.updates.length} price(s), ${plan.rulesToPlain.length} rule price(s) made plain, marker ${since}`)
    log("checkout is open again (it reads the marker); carts started before the marker are refused and get no reminder")
  }

  const pricing = container.resolve(Modules.PRICING) as unknown as PricingModule
  try {
    for (const a of plan.adds) {
      if (a.skip || !a.priceSetId) continue
      await pricing.addPrices({ priceSetId: a.priceSetId, prices: [{ amount: a.amount, currency_code: a.currency }] })
      log(`added ${a.currency} ${a.amount} to ${a.productTitle} / ${a.variantTitle}`)
    }
  } catch (err) {
    log(`adding prices failed (${err instanceof Error ? err.message : String(err)}): the conversion stands; run the script again to finish the additions`)
    process.exitCode = 1
    return
  }
  log("NEXT: restart the web container (its price cache holds the old amounts for up to 5 minutes)")
  log("NEXT: run the search reindex job (the raw update fires no product events, so search shows cents until then)")
  log("done: check a few prices in the admin and on /shop")
}
