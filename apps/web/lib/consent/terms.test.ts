import { describe, it, expect } from 'vitest'
import { isoDate, termsVersion, TERMS_LAST_UPDATED } from './terms'

describe('termsVersion', () => {
  it('is the Last updated date as yyyy-mm-dd', () => {
    expect(TERMS_LAST_UPDATED).toBe('25 November 2026')
    expect(termsVersion(false)).toBe('terms-2026-11-25')
  })

  it('marks the session rules section when it is shown', () => {
    expect(termsVersion(true)).toBe('terms-2026-11-25+session-rules')
  })

  it('reads single-digit days and any month case', () => {
    expect(isoDate('3 march 2027')).toBe('2027-03-03')
    expect(isoDate('not a date')).toBe('not a date')
  })
})
