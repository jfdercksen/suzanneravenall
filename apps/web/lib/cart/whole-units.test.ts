import { describe, expect, it } from 'vitest'
import { cartPredatesWholeUnits } from './whole-units'

const env = { WHOLE_UNITS_SINCE: '2026-12-20T06:00:00Z' }

describe('cartPredatesWholeUnits', () => {
  it('flags a cart started before the switch to whole units', () => {
    expect(cartPredatesWholeUnits({ created_at: '2026-12-20T05:59:59Z' }, env)).toBe(true)
  })

  it('lets a cart started at or after the switch through', () => {
    expect(cartPredatesWholeUnits({ created_at: '2026-12-20T06:00:00Z' }, env)).toBe(false)
    expect(cartPredatesWholeUnits({ created_at: new Date('2026-12-21T00:00:00Z') }, env)).toBe(false)
  })

  it('treats a cart without a readable start time as old once the cut-off is set', () => {
    expect(cartPredatesWholeUnits({}, env)).toBe(true)
    expect(cartPredatesWholeUnits({ created_at: 'not a date' }, env)).toBe(true)
  })

  it('has no cut-off when the setting is unset, blank or unreadable', () => {
    expect(cartPredatesWholeUnits({ created_at: '2020-01-01T00:00:00Z' }, {})).toBe(false)
    expect(cartPredatesWholeUnits({}, { WHOLE_UNITS_SINCE: ' ' })).toBe(false)
    expect(cartPredatesWholeUnits({}, { WHOLE_UNITS_SINCE: 'soon' })).toBe(false)
  })
})
