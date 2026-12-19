/**
 * Carts started before the shop moved from cents to whole units (Dec 2026)
 * still hold their line prices in cents: a R1,660 programme reads 166000, so a
 * payment built from it would ask for R166,000. The price conversion only
 * touches the price table, so such a cart must never reach a payment gateway.
 *
 * WHOLE_UNITS_SINCE is the ISO time of the conversion (the whole-units script
 * prints it; Medusa's cart-recovery job reads the same setting). Unset means
 * no cut-off. A cart without a readable creation time counts as old once the
 * cut-off is set: refusing a payment is safe, overcharging is not.
 */

export const STALE_CART_MESSAGE =
  'Our prices were updated after this cart was started. Please empty your cart and add the items again.'

export function cartPredatesWholeUnits(
  cart: { created_at?: string | Date | null },
  env: Record<string, string | undefined> = process.env,
): boolean {
  const since = (env.WHOLE_UNITS_SINCE ?? '').trim()
  if (!since) return false
  const cutOff = Date.parse(since)
  if (Number.isNaN(cutOff)) return false
  const created = cart.created_at ? new Date(cart.created_at).getTime() : Number.NaN
  return Number.isNaN(created) || created < cutOff
}
