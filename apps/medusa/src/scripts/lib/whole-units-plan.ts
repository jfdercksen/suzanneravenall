/**
 * The plan behind whole-units-2026-12-19.ts: every shop price goes from cents
 * to whole units of its currency (166000 -> 1660, 1750 -> 17.5), the region-
 * rule dollar prices become plain dollar prices, and two dollar prices Johan
 * set on 19 Dec 2026 are added. Pure: no I/O, so it is unit-tested and the
 * script only reads the rows in and writes the plan out.
 *
 * Why the rule prices change: the admin's price grid shows a plain price per
 * currency. Six "Live via Zoom" variants hold their dollar price only behind
 * a region rule (International), so staff cannot see or edit it there. A plain
 * usd price works the same at checkout (the International region is the only
 * usd region), so the rule is removed when the price set has no plain usd
 * price of its own. When it has one, the rule price is converted and left be.
 */

export type PriceRow = {
  id: string
  price_set_id: string
  currency_code: string
  amount: number | string
  raw_amount: { value?: string | number; precision?: number } | null
  rules_count: number | string | null
  price_list_id: string | null
  /** Rule attributes on this price, e.g. ["region_id"]. */
  rule_attributes: string[]
  product_title: string | null
  variant_title: string | null
  product_status: string | null
  /** Last edit; a price edited after the whole-units code went live may have been typed in whole units. */
  updated_at?: string | Date | null
}

export type PriceUpdate = {
  id: string
  product: string
  variant: string
  currency: string
  from: number
  to: number
  rawTo: { value: string; precision: number }
}

export type RuleToPlain = { priceId: string; product: string; variant: string; amount: number }

export type PriceToAdd = {
  productTitle: string
  variantTitle: string
  currency: "usd" | "zar"
  amount: number
}

export type AddPlan = PriceToAdd & {
  priceSetId: string | null
  /** Why it is not added: no such variant, or the currency is priced already. */
  skip: string | null
}

export type WholeUnitsPlan = {
  updates: PriceUpdate[]
  rulesToPlain: RuleToPlain[]
  /** Rule prices left as they are (their set also has a plain price in that currency). */
  rulesKept: RuleToPlain[]
  adds: AddPlan[]
  /** Anything that stops the run: price lists, a rule other than region, an unreadable amount. */
  blockers: string[]
  warnings: string[]
}

/** Johan, 19 Dec 2026: the old shop's own US prices, read off the live WooCommerce store that day. */
export const PRICES_TO_ADD: PriceToAdd[] = [
  { productTitle: "Group Session: Love & Relationships", variantTitle: "Recorded series", currency: "usd", amount: 300 },
  { productTitle: "Suzanne Ravenall Coaching App", variantTitle: "Once-off", currency: "usd", amount: 19 },
]

/** The store metadata key that marks a converted shop; a second conversion is refused while it is set. */
export { WHOLE_UNITS_MARKER } from "@suzanne/integrations"

function num(v: number | string | null | undefined): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : NaN
}

/** Cents to whole units, to the cent, without float noise: 1750 -> 17.5, 166000 -> 1660. */
export function centsToUnits(cents: number): number {
  return Math.round(cents) / 100
}

/** raw_amount for the new amount, keeping the stored precision (Medusa writes 20). */
export function rawFor(amount: number, raw: PriceRow["raw_amount"]): { value: string; precision: number } {
  const precision = Number(raw?.precision)
  return { value: String(amount), precision: Number.isFinite(precision) && precision > 0 ? precision : 20 }
}

/**
 * A nonzero amount under 1000 cents (R10 / $10) is far more likely a price
 * typed in whole units than a real price in cents, so the dry run blocks on it
 * and names it: check it by hand, fix it in the admin, then run again.
 */
export const LOWEST_PLAUSIBLE_CENTS = 1000

/**
 * A shop in cents has a median nonzero price far above R100 (10000 cents);
 * Suzanne's catalogue was around 166000 on 19 Dec 2026. A median under this
 * means the prices are most likely in whole units already (the store marker
 * was lost, or the prices were put back by hand), so a second division is
 * refused.
 */
export const LOWEST_PLAUSIBLE_MEDIAN_CENTS = 10000

export type WholeUnitsOptions = {
  /** Prices edited at or after this time (the whole-units deploy) may have been typed in whole units. */
  editedSince?: Date
  /** Price ids checked by hand and confirmed IN CENTS: converted like the rest. */
  confirmCents?: string[]
  /** Price ids checked by hand and confirmed ALREADY IN WHOLE UNITS: left as they are. */
  keepAsIs?: string[]
}

export function planWholeUnits(
  rows: PriceRow[],
  toAdd: PriceToAdd[] = PRICES_TO_ADD,
  opts: WholeUnitsOptions = {},
): WholeUnitsPlan {
  const blockers: string[] = []
  const warnings: string[] = []
  const updates: PriceUpdate[] = []
  const rulesToPlain: RuleToPlain[] = []
  const rulesKept: RuleToPlain[] = []

  const label = (r: PriceRow) => ({ product: r.product_title ?? "(no product)", variant: r.variant_title ?? "(no variant)" })
  const sinceMs = opts.editedSince?.getTime()
  const confirmCents = new Set(opts.confirmCents ?? [])
  const keepAsIs = new Set(opts.keepAsIs ?? [])

  for (const id of [...confirmCents].filter((id) => keepAsIs.has(id))) {
    blockers.push(`price ${id} is listed both as cents and as whole units: pick one`)
  }
  const known = new Set(rows.map((r) => r.id))
  for (const id of [...confirmCents, ...keepAsIs].filter((id) => !known.has(id))) {
    blockers.push(`price ${id} is listed by hand but is not a live price: check the id`)
  }

  // A second division would sell R1,660 at R16.60: refuse when the prices as a
  // whole already look like whole units.
  const nonzero = rows.map((r) => num(r.amount)).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
  if (nonzero.length > 0) {
    const median = nonzero[Math.floor(nonzero.length / 2)] as number
    if (median < LOWEST_PLAUSIBLE_MEDIAN_CENTS) {
      blockers.push(`the median price is ${median}: under ${LOWEST_PLAUSIBLE_MEDIAN_CENTS} cents, this shop looks converted already`)
    }
  }

  for (const r of rows) {
    const { product, variant } = label(r)
    if (keepAsIs.has(r.id)) {
      warnings.push(`price ${r.id} (${product} / ${variant}) ${r.currency_code} ${String(r.amount)} kept as it is (listed as already in whole units)`)
      continue
    }
    // A price typed in whole units after the deploy (R1660 rather than 166000)
    // looks like any cents price; only its edit time gives it away. It blocks
    // until it is listed by hand as cents or as whole units.
    const editedMs = r.updated_at ? new Date(r.updated_at).getTime() : Number.NaN
    if (sinceMs !== undefined && Number.isFinite(editedMs) && editedMs >= sinceMs && !confirmCents.has(r.id)) {
      blockers.push(
        `price ${r.id} (${product} / ${variant}) ${r.currency_code} ${String(r.amount)} was edited ${new Date(editedMs).toISOString()}, after the deploy: ` +
          `list it in WHOLE_UNITS_CONFIRM_CENTS if it is in cents, or in WHOLE_UNITS_KEEP if it was typed in whole units`,
      )
    }
    if (r.price_list_id) blockers.push(`price ${r.id} (${product} / ${variant}) is in price list ${r.price_list_id}: price lists are not handled`)
    const cents = num(r.amount)
    if (!Number.isFinite(cents)) {
      blockers.push(`price ${r.id} (${product} / ${variant}) has an unreadable amount "${String(r.amount)}"`)
      continue
    }
    const rawValue = num(r.raw_amount?.value)
    if (Number.isFinite(rawValue) && rawValue !== cents) {
      blockers.push(`price ${r.id} (${product} / ${variant}): raw_amount ${rawValue} differs from amount ${cents}`)
    }
    if (!Number.isInteger(cents)) {
      blockers.push(`price ${r.id} (${product} / ${variant}) is ${cents}, not whole cents: is this shop converted already?`)
    } else if (cents > 0 && cents < LOWEST_PLAUSIBLE_CENTS) {
      // An amount typed in whole units after the deploy (R1660 rather than
      // 166000) is still an integer; dividing it again would sell at R16.60.
      blockers.push(`price ${r.id} (${product} / ${variant}) is ${cents}: under ${LOWEST_PLAUSIBLE_CENTS} cents, it looks already in whole units`)
    } else if (cents > 0 && cents % 100 !== 0) {
      warnings.push(`price ${r.id} (${product} / ${variant}) is ${cents} cents: it becomes ${centsToUnits(cents)}, check it is meant to have cents`)
    }
    const to = centsToUnits(cents)
    updates.push({ id: r.id, product, variant, currency: r.currency_code, from: cents, to, rawTo: rawFor(to, r.raw_amount) })
    if (cents === 0 && r.currency_code === "zar") warnings.push(`${product} / ${variant} is R0 (kept at 0)`)
  }

  // Rule prices: plain when their set has no plain price in that currency.
  const plainBySet = new Set(
    rows.filter((r) => num(r.rules_count) === 0 || r.rule_attributes.length === 0).map((r) => `${r.price_set_id}:${r.currency_code}`),
  )
  for (const r of rows) {
    if (r.rule_attributes.length === 0) continue
    const { product, variant } = label(r)
    const other = r.rule_attributes.filter((a) => a !== "region_id")
    if (other.length > 0) {
      blockers.push(`price ${r.id} (${product} / ${variant}) has rule(s) ${other.join(", ")}: only region rules are handled`)
      continue
    }
    const entry = { priceId: r.id, product, variant, amount: centsToUnits(num(r.amount)) }
    if (plainBySet.has(`${r.price_set_id}:${r.currency_code}`)) rulesKept.push(entry)
    else {
      rulesToPlain.push(entry)
      plainBySet.add(`${r.price_set_id}:${r.currency_code}`)
    }
  }

  // Prices to add: found by product and variant title, skipped when that currency is priced.
  const adds: AddPlan[] = toAdd.map((a) => {
    const sets = new Set(
      rows.filter((r) => r.product_title === a.productTitle && r.variant_title === a.variantTitle).map((r) => r.price_set_id),
    )
    if (sets.size === 0) return { ...a, priceSetId: null, skip: "no price set found for this product and variant" }
    if (sets.size > 1) return { ...a, priceSetId: null, skip: `${sets.size} price sets match: add it by hand` }
    const priceSetId = [...sets][0] as string
    const priced = rows.some((r) => r.price_set_id === priceSetId && r.currency_code === a.currency)
    return { ...a, priceSetId, skip: priced ? `already has a ${a.currency} price` : null }
  })
  for (const a of adds) if (a.skip) warnings.push(`not adding ${a.currency} ${a.amount} to ${a.productTitle} / ${a.variantTitle}: ${a.skip}`)

  return { updates, rulesToPlain, rulesKept, adds, blockers, warnings }
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Before-and-after list, one line per price: the record to put any price back by hand. */
export function planCsv(plan: WholeUnitsPlan): string {
  const lines = [["price_id", "product", "variant", "currency", "before_cents", "after_units", "note"].join(",")]
  const plain = new Set(plan.rulesToPlain.map((r) => r.priceId))
  for (const u of plan.updates) {
    lines.push([u.id, u.product, u.variant, u.currency, u.from, u.to, plain.has(u.id) ? "region rule removed: now a plain price" : ""].map(csvCell).join(","))
  }
  for (const a of plan.adds) {
    lines.push(["(new)", a.productTitle, a.variantTitle, a.currency, "", a.amount, a.skip ? `not added: ${a.skip}` : "added"].map(csvCell).join(","))
  }
  return lines.join("\r\n") + "\r\n"
}
