/**
 * The plan behind store-settings-2026-12-19.ts (Johan's switch-over decisions,
 * 19 Dec 2026): the store is called "Ravenall Institute", sells in rand (the
 * default) and dollars with the euro removed, defaults to the South Africa
 * region, and every product sits in the default sales channel. Pure, no I/O.
 *
 * The currencies matter for staff: the admin's price grid shows one column per
 * store currency, so with only "eur" set staff saw neither the rand nor the
 * dollar price where they edit prices.
 */

export const STORE_NAME = "Ravenall Institute"
export const STORE_CURRENCIES = [
  { currency_code: "zar", is_default: true },
  { currency_code: "usd", is_default: false },
] as const
export const DEFAULT_REGION_NAME = "South Africa"

export type StoreFacts = {
  id: string
  name: string | null
  default_region_id: string | null
  default_sales_channel_id: string | null
  supported_currencies: Array<{ currency_code: string; is_default?: boolean | null }>
}

export type RegionFacts = { id: string; name: string; currency_code: string }

export type ProductFacts = { id: string; title: string | null; status: string | null; sales_channel_ids: string[] }

export type StoreUpdate = {
  name?: string
  default_region_id?: string
  supported_currencies?: Array<{ currency_code: string; is_default: boolean }>
}

export type StoreSettingsPlan = {
  update: StoreUpdate
  /** What changes, as old -> new lines for the log. */
  changes: string[]
  /** Products in no sales channel, to link to the default one. */
  linkProductIds: string[]
  linkProductTitles: string[]
  blockers: string[]
}

function currenciesMatch(current: StoreFacts["supported_currencies"]): boolean {
  if (current.length !== STORE_CURRENCIES.length) return false
  return STORE_CURRENCIES.every((want) =>
    current.some((c) => c.currency_code.toLowerCase() === want.currency_code && Boolean(c.is_default) === want.is_default),
  )
}

function describeCurrencies(list: StoreFacts["supported_currencies"]): string {
  return list.length === 0 ? "(none)" : list.map((c) => `${c.currency_code}${c.is_default ? " (default)" : ""}`).join(", ")
}

export function planStoreSettings(store: StoreFacts, regions: RegionFacts[], products: ProductFacts[]): StoreSettingsPlan {
  const blockers: string[] = []
  const changes: string[] = []
  const update: StoreUpdate = {}

  if (store.name !== STORE_NAME) {
    update.name = STORE_NAME
    changes.push(`name: "${store.name ?? ""}" -> "${STORE_NAME}"`)
  }

  if (!currenciesMatch(store.supported_currencies)) {
    update.supported_currencies = STORE_CURRENCIES.map((c) => ({ ...c }))
    changes.push(`currencies: ${describeCurrencies(store.supported_currencies)} -> ${describeCurrencies([...STORE_CURRENCIES])}`)
  }

  const sa = regions.filter((r) => r.name === DEFAULT_REGION_NAME)
  if (sa.length !== 1) {
    blockers.push(`expected one region named "${DEFAULT_REGION_NAME}", found ${sa.length}`)
  } else if (sa[0].currency_code.toLowerCase() !== "zar") {
    blockers.push(`region "${DEFAULT_REGION_NAME}" is in ${sa[0].currency_code}, not zar`)
  } else if (store.default_region_id !== sa[0].id) {
    update.default_region_id = sa[0].id
    changes.push(`default region: ${store.default_region_id ?? "(none)"} -> ${sa[0].id} (${DEFAULT_REGION_NAME})`)
  }
  for (const want of STORE_CURRENCIES) {
    if (!regions.some((r) => r.currency_code.toLowerCase() === want.currency_code)) {
      blockers.push(`no region sells in ${want.currency_code}`)
    }
  }

  const unlinked = products.filter((p) => p.sales_channel_ids.length === 0)
  if (unlinked.length > 0 && !store.default_sales_channel_id) {
    blockers.push(`${unlinked.length} product(s) are in no sales channel and the store has no default channel to link them to`)
  }

  return {
    update,
    changes,
    linkProductIds: store.default_sales_channel_id ? unlinked.map((p) => p.id) : [],
    linkProductTitles: unlinked.map((p) => `${p.title ?? p.id} (${p.status ?? "?"})`),
    blockers,
  }
}
