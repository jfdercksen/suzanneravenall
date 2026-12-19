import { describe, expect, it } from 'vitest'
import { amountOf, fromMinor, moneyString, roundMoney, sameMoney, toMinor } from './money'

describe('money', () => {
  it('reads numbers, numeric strings and Medusa BigNumber objects', () => {
    expect(amountOf(1660)).toBe(1660)
    expect(amountOf('17.5')).toBe(17.5)
    expect(amountOf({ numeric: 230 })).toBe(230)
    expect(amountOf(null)).toBe(0)
    expect(amountOf('abc')).toBe(0)
    expect(amountOf({ numeric: 'x' })).toBe(0)
  })

  it('reads a raw database amount ({ value, precision }), not as 0', () => {
    expect(amountOf({ value: '230', precision: 20 })).toBe(230)
    expect(toMinor({ value: '17.5', precision: 20 })).toBe(1750)
  })

  it('turns whole units into cents, rounding half up without float noise', () => {
    expect(toMinor(1660)).toBe(166000)
    expect(toMinor(17.5)).toBe(1750)
    expect(toMinor(1.005)).toBe(101)
    expect(toMinor(14.875)).toBe(1488)
    expect(toMinor({ numeric: 0.1 + 0.2 })).toBe(30)
  })

  it('turns cents back into whole units', () => {
    expect(fromMinor(166000)).toBe(1660)
    expect(fromMinor(1750)).toBe(17.5)
    expect(fromMinor(Number.NaN)).toBe(0)
  })

  it('rounds to the cent and formats for the gateways', () => {
    expect(roundMoney(14.875)).toBe(14.88)
    expect(moneyString(1660)).toBe('1660.00')
    expect(moneyString({ numeric: 17.5 })).toBe('17.50')
    expect(moneyString(undefined)).toBe('0.00')
  })

  it('compares amounts to the cent', () => {
    expect(sameMoney(0.1 + 0.2, 0.3)).toBe(true)
    expect(sameMoney({ numeric: 230 }, '230.00')).toBe(true)
    expect(sameMoney(230, 230.01)).toBe(false)
  })
})
