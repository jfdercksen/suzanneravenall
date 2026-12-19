import { moneyString } from '../money'

/** A shop amount (whole units: 1660 = R1,660.00) as "R 1,660.00" / "USD 17.50". */
export function formatAmount(value: number, currency: string): string {
  const amount = moneyString(value)
  const formatted = amount.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const symbol = currency.toUpperCase() === 'ZAR' ? 'R' : currency.toUpperCase()
  return `${symbol} ${formatted}`
}
