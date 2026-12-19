/**
 * The shop moved from cents to whole units in Dec 2026. The price conversion
 * (apps/medusa/src/scripts/whole-units-2026-12-19.ts) writes one marker in the
 * same transaction as the prices: store.metadata.whole_units_since, the time
 * from which every new cart is priced in whole units. Everything that takes or
 * asks for money reads that one marker, never a setting typed by hand:
 *
 *   no marker            the code expects whole units but the prices are still
 *                        cents: checkout is CLOSED (and no cart reminder goes)
 *   marker, cart older   the cart copied its line prices in cents: refused
 *   marker, cart newer   normal checkout
 *
 * Everything fails closed: an unreadable marker or cart time counts as "not
 * safe to charge". Refusing a payment is recoverable; charging 100 times over
 * is not.
 */

export const WHOLE_UNITS_MARKER = 'whole_units_since'

/** The conversion time in ms from the store metadata, or null when the shop is not converted (or the marker is unreadable). */
export function wholeUnitsSinceOf(metadata: unknown): number | null {
  if (!metadata || typeof metadata !== 'object') return null
  const raw = (metadata as Record<string, unknown>)[WHOLE_UNITS_MARKER]
  if (typeof raw !== 'string' || !raw.trim()) return null
  const ms = Date.parse(raw.trim())
  return Number.isFinite(ms) ? ms : null
}

/**
 * True when a cart must not be charged or chased: the shop is not converted
 * (since null), the cart has no readable creation time, or it was made before
 * the conversion.
 */
export function cartPredatesWholeUnits(createdAt: string | Date | null | undefined, sinceMs: number | null): boolean {
  if (sinceMs === null || !Number.isFinite(sinceMs)) return true
  const created = createdAt ? new Date(createdAt).getTime() : Number.NaN
  return !Number.isFinite(created) || created < sinceMs
}
