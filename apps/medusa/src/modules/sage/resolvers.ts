/**
 * Sage customer and item lookups with local memory in front, so Sage is asked
 * once per buyer and once per item code.
 */

import type { CustomerExtras, SageClient } from "./client"
import { requireCashCustomerId, type SageConfig, type SageCurrency } from "./config"
import type { SageCustomer } from "./types"
import { SageApiError, SageHold } from "./errors"
import type { CustomerMapStore, ItemCacheStore } from "./store"

type CustomerClient = Pick<SageClient, "findCustomerByEmail" | "createCustomer">
type ItemClient = Pick<SageClient, "findItemByCode">

/** Sage's currency id of a customer; null means the company's home currency (rand). */
const customerCurrencyId = (c: SageCustomer): number | null => c.CurrencyId ?? c.Currency?.ID ?? null

/**
 * cash mode: the cash customer of the order's currency (SAGE_CASH_CUSTOMER_ID,
 * SAGE_CASH_CUSTOMER_ID_USD). per_customer: our map first; only
 * on a miss search Sage (once) for a customer of the SAME currency, create when
 * absent (with the fuller record in `extra`), then remember. The map is keyed
 * by (email, currency) because Sage gives a customer one currency. An existing
 * Sage customer is only read, never changed.
 */
export async function resolveCustomerId(deps: {
  client: CustomerClient
  map: CustomerMapStore
  config: SageConfig
  email: string
  name: string
  currency?: SageCurrency
  /** Extra fields for a NEW customer: contact name, phone, address. The currency id is added here. */
  extra?: CustomerExtras
}): Promise<number> {
  const currency = deps.currency ?? "ZAR"
  const cash = requireCashCustomerId(deps.config, currency)
  if (cash !== null) return cash

  const email = deps.email.trim().toLowerCase()
  if (!email) throw new SageHold("The order has no customer email; set SAGE_CUSTOMER_MODE=cash or invoice it by hand")

  const known = await deps.map.get(email, currency)
  if (known !== null) return known

  const usdId = deps.config.currencyIdUsd
  const sameCurrency = (c: SageCustomer): boolean =>
    currency === "USD" ? usdId !== null && customerCurrencyId(c) === usdId : customerCurrencyId(c) === null || customerCurrencyId(c) !== usdId
  const found = await deps.client.findCustomerByEmail(email, sameCurrency)
  const customer = found ?? (await createWithUniqueName(deps.client, deps.name || email, email, currency, { ...deps.extra, currencyId: currency === "USD" ? usdId : null }))
  await deps.map.put(email, customer.ID, currency)
  return customer.ID
}

/** Sage's answer when a customer name is taken (practice company, 8 Dec 2026). */
const NAME_TAKEN = /name must be unique/i

/**
 * Sage refuses a second customer with the same name. That happens when a rand
 * customer buys in dollars (one currency per customer, so a second customer is
 * needed) and when two buyers share a name. The plain name is tried first; on
 * a clash the dollar customer becomes "Name (USD)", and as a last resort the
 * email goes in brackets, which is unique per currency.
 */
async function createWithUniqueName(
  client: CustomerClient,
  name: string,
  email: string,
  currency: SageCurrency,
  extra: CustomerExtras,
): Promise<SageCustomer> {
  const names = [name, ...(currency === "USD" ? [`${name} (USD)`, `${name} (${email}, USD)`] : [`${name} (${email})`])]
  for (let i = 0; ; i++) {
    try {
      return await client.createCustomer(names[i], email, i === 0 ? extra : { ...extra, contactName: extra.contactName ?? name })
    } catch (err) {
      const taken = err instanceof SageApiError && NAME_TAKEN.test(err.message)
      if (!taken || i === names.length - 1) throw err
    }
  }
}

export class ItemResolver {
  private readonly memory = new Map<string, number>()

  constructor(
    private readonly client: ItemClient,
    private readonly store: ItemCacheStore,
  ) {}

  /** Sage item id per code; null when Sage has no such code (not cached, so a code added later is found). */
  async resolve(codes: string[]): Promise<Record<string, number | null>> {
    const out: Record<string, number | null> = {}
    for (const code of new Set(codes)) {
      const mem = this.memory.get(code)
      if (mem !== undefined) {
        out[code] = mem
        continue
      }
      const stored = await this.store.get(code)
      if (stored !== null) {
        this.memory.set(code, stored)
        out[code] = stored
        continue
      }
      const item = await this.client.findItemByCode(code)
      if (!item) {
        out[code] = null
        continue
      }
      await this.store.put(code, item.ID)
      this.memory.set(code, item.ID)
      out[code] = item.ID
    }
    return out
  }
}
