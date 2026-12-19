import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import type { ReactElement, ReactNode } from 'react'
import InvoiceDocument, { type InvoiceOrder } from './InvoiceDocument'

/**
 * VAT-aware invoice rendering tests.
 *
 * Ravenall Institute is NOT VAT registered, so the default (COMPANY_VAT_NUMBER
 * unset) must produce a plain INVOICE: no VAT column, no VAT breakdown rows,
 * no "TAX INVOICE" title, and the company registration number instead of a
 * VAT registration line. Setting COMPANY_VAT_NUMBER switches the document to
 * the full SA tax-invoice layout.
 *
 * We assert against the React element tree returned by the component (react-pdf
 * primitives are plain elements) rather than rendering an actual PDF - fast,
 * and exact about which strings appear.
 */

// Flatten the element tree to text. Immediate children of one element are
// concatenated (so "Reg No: " + value stays one string); separate elements are
// newline-separated so unrelated strings can never join into a false match.
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && 'props' in node) {
    const el = node as ReactElement<{ children?: ReactNode }>
    return `${textOf(el.props.children)}\n`
  }
  return ''
}

const order: InvoiceOrder = {
  id: 'order_1',
  display_id: 42,
  created_at: '2026-08-04T09:00:00.000Z',
  currency_code: 'zar',
  customer: { first_name: 'Alice', last_name: 'Smith', email: 'alice@example.com' },
  billing_address: { address_1: '1 Test Road', city: 'Johannesburg', country_code: 'za' },
  items: [
    { id: 'i1', title: 'Inner Circle Coaching', variant_title: 'Self Study', quantity: 1, unit_price: 2500 },
  ],
  subtotal: 2500,
  tax_total: 0,
  total: 2500,
  payment_method: 'PayFast',
  payment_reference: 'pf_123',
}

function renderText(o: InvoiceOrder): { title: string; text: string } {
  const el = InvoiceDocument({ order: o }) as ReactElement<{ title?: string; children?: ReactNode }>
  return { title: el.props.title ?? '', text: textOf(el) }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('InvoiceDocument - VAT off (default: not VAT registered)', () => {
  beforeEach(() => {
    vi.stubEnv('COMPANY_VAT_NUMBER', '')
  })

  it('renders a plain INVOICE, not a TAX INVOICE', () => {
    const { title, text } = renderText(order)
    expect(title).toBe('Invoice SR_00042')
    expect(text).toContain('INVOICE')
    expect(text).not.toContain('TAX INVOICE')
  })

  it('shows the company registration number and no VAT registration line', () => {
    const { text } = renderText(order)
    expect(text).toContain('Reg No: 2012/180720/07')
    expect(text).not.toContain('VAT Reg')
  })

  it('renders no VAT column, no VAT rows, and a single TOTAL', () => {
    const { text } = renderText(order)
    expect(text).not.toContain('VAT')
    expect(text).not.toContain('Subtotal')
    expect(text).toContain('TOTAL')
    expect(text).toContain('R 2,500.00')
  })

  it('shows the tax-inclusive unit price unchanged (no 15/115 extraction)', () => {
    const { text } = renderText(order)
    // R2,500 as-is, not the ex-VAT R2,173.91
    expect(text).toContain('R 2,500.00')
    expect(text).not.toContain('R 2,173.91')
  })

  it('still renders nothing VAT-ish when order.tax_total > 0 (data inconsistency)', () => {
    // If Medusa's region tax config charged tax while the company is not VAT
    // registered, the document must not surface it as a VAT line.
    const { text } = renderText({ ...order, subtotal: 2173.91, tax_total: 326.09 })
    expect(text).not.toContain('VAT')
    expect(text).toContain('TOTAL')
    expect(text).toContain('R 2,500.00')
  })

  it('shows a fractional discount so the lines add up to the total (review, 19 Dec 2026)', () => {
    // 17.50 less 15% = 2.625 off, total 14.875: the total rounds to 14.88, so the discount shows 2.62.
    const { text } = renderText({
      ...order,
      currency_code: 'usd',
      items: [{ id: 'i1', title: 'Coaching App', variant_title: 'Once-off', quantity: 1, unit_price: 17.5 }],
      subtotal: 17.5,
      discount_total: 2.625,
      total: 14.875,
    })
    expect(text).toMatch(/-\$\s?2\.62/)
    expect(text).toMatch(/\$\s?14\.88/)
    expect(text).not.toMatch(/2\.63/)
  })
})

describe('InvoiceDocument - VAT on (COMPANY_VAT_NUMBER set)', () => {
  beforeEach(() => {
    vi.stubEnv('COMPANY_VAT_NUMBER', '4123456789')
  })

  it('renders the full SA tax-invoice layout', () => {
    const { title, text } = renderText({ ...order, subtotal: 2173.91, tax_total: 326.09 })
    expect(title).toBe('Tax Invoice SR_00042')
    expect(text).toContain('TAX INVOICE')
    expect(text).toContain('VAT Reg: 4123456789')
    expect(text).toContain('VAT 15%')
    expect(text).toContain('Subtotal (excl VAT)')
    expect(text).toContain('VAT (15%)')
    expect(text).toContain('TOTAL (incl VAT)')
  })

  it('keeps the registration number line alongside the VAT number', () => {
    const { text } = renderText(order)
    expect(text).toContain('Reg No: 2012/180720/07')
  })

  it('extracts the ex-VAT unit price from tax-inclusive pricing', () => {
    const { text } = renderText({ ...order, subtotal: 2173.91, tax_total: 326.09 })
    // R2,500 * 100/115 = R2,173.91
    expect(text).toContain('R 2,173.91')
  })
})

// Business checkout (Shayna, 22 Oct): the company goes above the contact person.
describe('InvoiceDocument - business checkout', () => {
  it('shows company, VAT and registration number above the contact person', () => {
    const { text } = renderText({
      ...order,
      business: {
        companyName: 'Acme (Pty) Ltd',
        vatNumber: '4123456789',
        registrationNumber: '2020/123456/07',
        address: '1 Main Road\nSandton',
      },
    })
    const billTo = text.slice(text.indexOf('BILL TO'))
    const company = billTo.indexOf('Acme (Pty) Ltd')
    expect(company).toBeGreaterThan(0)
    expect(billTo).toContain('VAT No: 4123456789')
    expect(billTo).toContain('Reg No: 2020/123456/07')
    expect(billTo).toContain('1 Main Road\nSandton')
    expect(billTo.indexOf('Attention: Alice Smith')).toBeGreaterThan(company)
  })

  it('leaves a personal invoice unchanged', () => {
    const { text } = renderText({ ...order, business: null })
    expect(text).toBe(renderText(order).text)
    expect(text).not.toContain('Attention:')
    expect(text).not.toContain('VAT No:')
  })

  it('omits the VAT and registration lines when not given', () => {
    const { text } = renderText({
      ...order,
      business: { companyName: 'Beta CC', vatNumber: null, registrationNumber: null, address: null },
    })
    const billTo = text.slice(text.indexOf('BILL TO'))
    expect(billTo).toContain('Beta CC')
    expect(billTo).not.toContain('VAT No:')
    expect(billTo).toContain('Attention: Alice Smith')
  })
})
