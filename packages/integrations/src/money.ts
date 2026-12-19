/**
 * Shop amounts (Medusa) are WHOLE units of the order's currency: 1660 = R1,660.00,
 * 17.5 = $17.50. Changed 2026-12 from cents (D-whole-units): before then every
 * price, cart total and payment amount was stored 100x (166000), which made the
 * Medusa admin show and accept amounts 100 times off.
 *
 * Gateways and proofs still talk in cents (PayFast/PayPal send "1660.00" strings;
 * our signed proofs carry amount_cents), so the only conversions are here:
 * toMinor at the boundary out, fromMinor at the boundary in.
 */

/** A Medusa money value: number, numeric string, a BigNumber ({ numeric }) or a raw amount ({ value, precision }). */
export type AmountLike = number | string | { numeric?: unknown } | { value?: unknown; precision?: unknown } | null | undefined

/** The value as a plain number; missing or unreadable is 0. */
export function amountOf(value: AmountLike): number {
  if (value && typeof value === 'object') {
    // A BigNumber carries numeric; a raw amount from the database ({ value,
    // precision }) carries value only. Reading only numeric made a raw amount 0.
    const obj = value as { numeric?: unknown; value?: unknown }
    const n = Number(obj.numeric ?? obj.value ?? 0)
    return Number.isFinite(n) ? n : 0
  }
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

/**
 * Whole cents from a whole-unit amount, rounded half up. The toFixed step
 * removes binary noise first (1.005 * 100 = 100.49999...), so 14.875 -> 1488.
 */
export function toMinor(value: AmountLike): number {
  return Math.round(Number((amountOf(value) * 100).toFixed(6)))
}

/** Whole-unit amount from cents (a gateway's cents back into shop units). */
export function fromMinor(minor: number): number {
  return Number.isFinite(minor) ? minor / 100 : 0
}

/** Rounded to the cent, as the gateway and the invoice see it. */
export function roundMoney(value: AmountLike): number {
  return fromMinor(toMinor(value))
}

/** "1660.00": the string PayFast and PayPal expect. */
export function moneyString(value: AmountLike): string {
  return roundMoney(value).toFixed(2)
}

/**
 * True when the amount has a part below the cent (14.875). Such a total cannot
 * be paid and refunded cleanly: the gateway takes 14.88 while Medusa records
 * 14.875 and refuses a 14.88 refund (order #1003, 19 Dec 2026). A percentage
 * voucher on a price with cents is what produces one.
 */
export function hasSubCent(value: AmountLike): boolean {
  const scaled = amountOf(value) * 100
  return Math.abs(scaled - Math.round(scaled)) > 1e-6
}

/** The buyer's message when a voucher would leave a total below the cent. */
export const VOUCHER_SUB_CENT_MESSAGE = 'This code cannot be used on this item. Please contact us and we will help.'

/** Equal to the cent (a fraction such as 14.875 and the paid 14.88 are equal). */
export function sameMoney(a: AmountLike, b: AmountLike): boolean {
  return toMinor(a) === toMinor(b)
}
