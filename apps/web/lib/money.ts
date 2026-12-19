/**
 * Shop amounts (Medusa) are WHOLE units: 1660 = R1,660.00, 17.5 = $17.50 (changed
 * 2026-12 from cents). Browser-safe copy of the helpers in
 * packages/integrations/src/money.ts, which is server-only; keep the two the same.
 */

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

/** Whole cents, rounded half up after removing binary noise (14.875 -> 1488). */
export function toMinor(value: AmountLike): number {
  return Math.round(Number((amountOf(value) * 100).toFixed(6)))
}

/** Whole-unit amount from cents. */
export function fromMinor(minor: number): number {
  return Number.isFinite(minor) ? minor / 100 : 0
}

/** Rounded to the cent. */
export function roundMoney(value: AmountLike): number {
  return fromMinor(toMinor(value))
}

/**
 * The discount to SHOW beside a subtotal and total, so the three add up to the
 * cent. A fractional discount (17.50 less 15% is 2.625) rounds up on its own
 * (2.63) while the total rounds up too (14.875 -> 14.88), and 17.50 - 2.63 is
 * 14.87. Within one cent of Medusa's figure, show subtotal + tax - total instead
 * (2.62). Pass tax only where the document shows a tax line. Web-only helper.
 */
export function displayDiscount(discount: AmountLike, subtotal: AmountLike, total: AmountLike, tax: AmountLike = 0): number {
  const given = amountOf(discount)
  if (given <= 0) return given
  const derivedMinor = toMinor(subtotal) + toMinor(tax) - toMinor(total)
  return Math.abs(derivedMinor - toMinor(given)) <= 1 ? fromMinor(derivedMinor) : given
}

/** True when the amount has a part below the cent (14.875): see packages/integrations/src/money.ts. */
export function hasSubCent(value: AmountLike): boolean {
  const scaled = amountOf(value) * 100
  return Math.abs(scaled - Math.round(scaled)) > 1e-6
}

/** The buyer's message when a voucher would leave a total below the cent (Johan approved, 19 Dec 2026). */
export const VOUCHER_SUB_CENT_MESSAGE = 'This code cannot be used on this item. Please contact us and we will help.'

/** "1660.00": the string PayFast and PayPal expect. */
export function moneyString(value: AmountLike): string {
  return roundMoney(value).toFixed(2)
}
