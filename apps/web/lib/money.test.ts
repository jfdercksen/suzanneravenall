import { describe, expect, it } from 'vitest'
import { displayDiscount } from './money'

describe('displayDiscount', () => {
  it('shows a half-cent discount so subtotal less discount is the rounded total (order #1003)', () => {
    // 17.50 less 15% = 2.625; the total 14.875 shows as 14.88, so the discount must show 2.62.
    expect(displayDiscount(2.625, 17.5, 14.875)).toBe(2.62)
  })

  it('leaves a whole-cent discount as it is', () => {
    expect(displayDiscount(350, 350, 0)).toBe(350)
    expect(displayDiscount(10, 110, 100)).toBe(10)
  })

  it('counts tax when the document shows a tax line', () => {
    // subtotal 100 excl VAT, discount 10.005, tax 13.50, total 103.495 -> 103.50 shown
    expect(displayDiscount(10.005, 100, 103.495, 13.5)).toBe(10)
  })

  it('keeps Medusa figure when the derived one is more than a cent away (e.g. shipping)', () => {
    expect(displayDiscount(10, 110, 105)).toBe(10)
  })

  it('returns 0 for no discount and reads Medusa amount objects', () => {
    expect(displayDiscount(0, 100, 100)).toBe(0)
    expect(displayDiscount(undefined, 100, 100)).toBe(0)
    expect(displayDiscount({ numeric: 2.625 }, { value: '17.5' }, '14.875')).toBe(2.62)
  })
})
