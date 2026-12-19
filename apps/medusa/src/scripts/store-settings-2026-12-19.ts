/**
 * store-settings-2026-12-19.ts: the store's name, currencies, default region
 * and sales channel links (plan in lib/store-settings-plan.ts). Run in the
 * switch-over window, after whole-units-2026-12-19.ts, inside the medusa
 * container:
 *
 *   Dry run (default, changes nothing):
 *     docker compose exec medusa npx medusa exec ./src/scripts/store-settings-2026-12-19.ts
 *   Apply:
 *     docker compose exec -e DRY_RUN=false medusa npx medusa exec ./src/scripts/store-settings-2026-12-19.ts
 *
 * Every change prints as old -> new: the record to set a value back in the
 * admin (Settings > Store). Idempotent: a second run plans nothing. Prices,
 * products and orders are not touched; linking a product to the default sales
 * channel adds a link only. Exits non-zero on a blocker; nothing is written then.
 */

import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { linkProductsToSalesChannelWorkflow, updateStoresWorkflow } from "@medusajs/medusa/core-flows"
import { planStoreSettings, type ProductFacts, type RegionFacts, type StoreFacts } from "./lib/store-settings-plan"

type Query = {
  graph(input: { entity: string; fields: string[]; filters?: Record<string, unknown>; pagination?: { skip: number; take: number } }): Promise<{ data: unknown[] }>
}

export default async function storeSettings({ container }: ExecArgs): Promise<void> {
  const dryRun = process.env.DRY_RUN !== "false"
  const log = (line: string) => console.log(`[store-settings] ${line}`)
  log(dryRun ? "DRY RUN: nothing is written (DRY_RUN=false to apply)" : "APPLYING")

  const query = container.resolve(ContainerRegistrationKeys.QUERY) as Query
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "name", "default_region_id", "default_sales_channel_id", "supported_currencies.currency_code", "supported_currencies.is_default"],
  })
  const store = stores[0] as StoreFacts | undefined
  if (!store) {
    log("BLOCKER no store")
    process.exitCode = 1
    return
  }
  const { data: regions } = await query.graph({ entity: "region", fields: ["id", "name", "currency_code"] })
  const { data: rawProducts } = await query.graph({
    entity: "product",
    fields: ["id", "title", "status", "sales_channels.id"],
    pagination: { skip: 0, take: 1000 },
  })
  const products: ProductFacts[] = (rawProducts as Array<{ id: string; title?: string | null; status?: string | null; sales_channels?: Array<{ id: string }> | null }>).map((p) => ({
    id: p.id,
    title: p.title ?? null,
    status: p.status ?? null,
    sales_channel_ids: (p.sales_channels ?? []).map((s) => s.id),
  }))

  const plan = planStoreSettings({ ...store, supported_currencies: store.supported_currencies ?? [] }, regions as RegionFacts[], products)
  log(`store ${store.id}; ${products.length} product(s) read`)
  for (const c of plan.changes) log(`change ${c}`)
  for (const t of plan.linkProductTitles) log(`link to the default sales channel: ${t}`)
  for (const b of plan.blockers) log(`BLOCKER ${b}`)
  if (plan.changes.length === 0 && plan.linkProductTitles.length === 0) log("nothing to change")

  if (plan.blockers.length > 0) {
    log("nothing written: fix the blockers first")
    process.exitCode = 1
    return
  }
  if (dryRun) {
    log("dry run done")
    return
  }

  if (Object.keys(plan.update).length > 0) {
    await updateStoresWorkflow(container).run({ input: { selector: { id: store.id }, update: plan.update } })
    log("store updated")
  }
  if (plan.linkProductIds.length > 0 && store.default_sales_channel_id) {
    await linkProductsToSalesChannelWorkflow(container).run({ input: { id: store.default_sales_channel_id, add: plan.linkProductIds } })
    log(`${plan.linkProductIds.length} product(s) linked to ${store.default_sales_channel_id}`)
  }
  log("done: check Settings > Store in the admin")
}
