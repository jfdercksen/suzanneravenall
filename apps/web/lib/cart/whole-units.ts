import { cartPredatesWholeUnits, wholeUnitsSinceOf } from '@suzanne/integrations'
import { logError } from '@/lib/log'
import { medusaBase, medusaHeaders } from '@/lib/paypal'
import { hasSubCent, VOUCHER_SUB_CENT_MESSAGE } from '@/lib/money'

/**
 * Server only. The checkout gate for the switch from cents to whole units
 * (Dec 2026). The one source of truth is the marker the price conversion
 * writes in the same database transaction as the prices
 * (store.metadata.whole_units_since), read through Medusa's
 * GET /store/shop-status. Nothing is set by hand, so nothing can be mistyped:
 *
 *   marker missing        prices are still cents: checkout CLOSED (503)
 *   cart made before it   the cart holds cents prices: refused (409, staleCart)
 *   status unreadable     closed too (503): refusing is safe, overcharging is not
 *
 * Deploying this code therefore closes checkout by itself until the conversion
 * commits, and opens it the moment it does.
 */

export const STALE_CART_MESSAGE =
  'Our prices were updated after this cart was started. Please empty your cart and add the items again.'

export const SHOP_UPDATING_MESSAGE =
  'Checkout is closed for a few minutes while we update the shop. Please try again shortly.'

export type ShopStatus = { ok: true; since: number | null } | { ok: false }

// A converted shop stays converted (the marker is never removed), so a
// positive answer is cached briefly; "not converted" and failures are not, so
// checkout opens as soon as the conversion commits.
const CACHE_MS = 60_000
let cached: { since: number; at: number } | null = null

export function resetShopStatusCache(): void {
  cached = null
}

export async function readShopStatus(now: number = Date.now()): Promise<ShopStatus> {
  if (cached && now - cached.at < CACHE_MS) return { ok: true, since: cached.since }
  try {
    const res = await fetch(`${medusaBase()}/store/shop-status`, { headers: medusaHeaders(), cache: 'no-store' })
    if (!res.ok) return { ok: false }
    const data = (await res.json()) as { whole_units_since?: unknown }
    const since = wholeUnitsSinceOf({ whole_units_since: data.whole_units_since })
    if (since !== null) cached = { since, at: now }
    return { ok: true, since }
  } catch {
    return { ok: false }
  }
}

export type CheckoutRefusal = {
  status: number
  body: { error: string; shopClosed?: true; staleCart?: true; voucherSubCent?: true }
}

/** Null when this cart may be sent to a payment gateway (or completed for free); otherwise the answer to give. */
export async function checkoutRefusal(cart: {
  id?: string
  created_at?: string | Date | null
  total?: number | null
}): Promise<CheckoutRefusal | null> {
  // A voucher that leaves a total below the cent (14.875) cannot be refunded in
  // full from the admin (order #1003), so such a cart never reaches a gateway.
  // Medusa's complete gate refuses it too, for carts that skip these routes.
  if (hasSubCent(cart.total)) {
    return { status: 409, body: { error: VOUCHER_SUB_CENT_MESSAGE, voucherSubCent: true } }
  }
  const status = await readShopStatus()
  if (!status.ok) {
    logError('[checkout] shop status could not be read: checkout refused', undefined, { cartId: cart.id ?? null })
    return { status: 503, body: { error: SHOP_UPDATING_MESSAGE, shopClosed: true } }
  }
  if (status.since === null) {
    return { status: 503, body: { error: SHOP_UPDATING_MESSAGE, shopClosed: true } }
  }
  if (cartPredatesWholeUnits(cart.created_at, status.since)) {
    return { status: 409, body: { error: STALE_CART_MESSAGE, staleCart: true } }
  }
  return null
}

/**
 * For the payment webhooks, where the money is already taken: true when the
 * cart was priced in cents (made before the conversion, or the shop is not
 * converted yet), false when it is a whole-units cart, null when the status
 * cannot be read. Such a payment is never turned into an order.
 */
export async function paidCartPredatesWholeUnits(cart: { created_at?: string | Date | null }): Promise<boolean | null> {
  const status = await readShopStatus()
  if (!status.ok) return null
  return cartPredatesWholeUnits(cart.created_at, status.since)
}

/** The staff alert for a payment on a cents cart: money taken, no order placed. */
export function alertPaymentOnCentsCart(gateway: 'PayFast' | 'PayPal', details: Record<string, unknown>): void {
  logError(
    `[${gateway}] Payment received for a cart priced before the switch to whole units: NO ORDER PLACED. Refund it in the ${gateway} portal, or place the order by hand`,
    undefined,
    details,
  )
}
