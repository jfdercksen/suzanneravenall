import { describe, expect, it } from 'vitest'
import { cartPredatesWholeUnits, wholeUnitsSinceOf, WHOLE_UNITS_MARKER } from './whole-units'

const SINCE = '2026-12-20T08:00:00.000Z'
const SINCE_MS = Date.parse(SINCE)

describe('wholeUnitsSinceOf', () => {
  it('reads the conversion time from the store metadata', () => {
    expect(wholeUnitsSinceOf({ [WHOLE_UNITS_MARKER]: SINCE, other: 1 })).toBe(SINCE_MS)
  })

  it('returns null when the shop is not converted', () => {
    expect(wholeUnitsSinceOf({})).toBeNull()
    expect(wholeUnitsSinceOf(null)).toBeNull()
    expect(wholeUnitsSinceOf(undefined)).toBeNull()
  })

  it('returns null for a marker that is not a readable time', () => {
    expect(wholeUnitsSinceOf({ [WHOLE_UNITS_MARKER]: 'yesterday-ish' })).toBeNull()
    expect(wholeUnitsSinceOf({ [WHOLE_UNITS_MARKER]: '' })).toBeNull()
    expect(wholeUnitsSinceOf({ [WHOLE_UNITS_MARKER]: 1766217600000 })).toBeNull()
  })
})

describe('cartPredatesWholeUnits', () => {
  it('lets a cart made after the conversion through', () => {
    expect(cartPredatesWholeUnits('2026-12-20T08:00:01Z', SINCE_MS)).toBe(false)
    expect(cartPredatesWholeUnits(new Date(SINCE_MS + 1), SINCE_MS)).toBe(false)
  })

  it('stops a cart made before the conversion', () => {
    expect(cartPredatesWholeUnits('2026-12-19T23:59:59Z', SINCE_MS)).toBe(true)
  })

  it('stops every cart while the shop is not converted', () => {
    expect(cartPredatesWholeUnits('2027-01-01T00:00:00Z', null)).toBe(true)
  })

  it('stops a cart without a readable creation time', () => {
    expect(cartPredatesWholeUnits(null, SINCE_MS)).toBe(true)
    expect(cartPredatesWholeUnits(undefined, SINCE_MS)).toBe(true)
    expect(cartPredatesWholeUnits('not a date', SINCE_MS)).toBe(true)
  })
})
