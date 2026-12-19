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

/** "1660.00": the string PayFast and PayPal expect. */
export function moneyString(value: AmountLike): string {
  return roundMoney(value).toFixed(2)
}
