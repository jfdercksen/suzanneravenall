import { describe, it, expect, vi } from 'vitest'
import { BasicAuth } from '../auth'
import { SageClient } from '../client'
import { requireCashCustomerId, requireUsdCurrencyId, sageConfigFromEnv } from '../config'
import { SageConfigError } from '../errors'
import { buildSageInvoice, buildSageOrderSnapshot, centsToMajor, centsToRand, invoiceTotalCents, type SageOrderSnapshot } from '../invoice'
import { resolveCustomerId } from '../resolvers'
import { MemoryCustomerMapStore } from '../store'

const USD_ID = 7
const config = sageConfigFromEnv({ SAGE_CURRENCY_ID_USD: String(USD_ID), SAGE_SALES_REP_ID: '3', SAGE_API_KEY: 'K', SAGE_COMPANY_ID: '1' })

// Mock shapes to be replaced by a recorded sandbox answer.
const list = (rows: unknown[]) => new Response(JSON.stringify({ TotalResults: rows.length, Results: rows }), { status: 200 })

describe('cents to major units', () => {
  it('rand and dollars, once; the old name still works', () => {
    expect(centsToMajor(249000)).toBe(2490)
    expect(centsToMajor(15500)).toBe(155)
    expect(centsToMajor({ numeric: 23000 })).toBe(230)
    expect(centsToRand(23000)).toBe(230)
  })
})

describe('USD settings', () => {
  it('SAGE_CURRENCY_ID_USD unset: refused, naming the setting', () => {
    expect(() => requireUsdCurrencyId(sageConfigFromEnv({}))).toThrow(/SAGE_CURRENCY_ID_USD/)
    expect(requireUsdCurrencyId(config)).toBe(USD_ID)
  })
  it('cash mode has one customer per currency; dollars need SAGE_CASH_CUSTOMER_ID_USD', () => {
    const cash = sageConfigFromEnv({ SAGE_CUSTOMER_MODE: 'cash', SAGE_CASH_CUSTOMER_ID: '8' })
    expect(requireCashCustomerId(cash, 'ZAR')).toBe(8)
    expect(() => requireCashCustomerId(cash, 'USD')).toThrow(/SAGE_CASH_CUSTOMER_ID_USD/)
    expect(requireCashCustomerId({ ...cash, cashCustomerIdUsd: 9 }, 'USD')).toBe(9)
    expect(requireCashCustomerId(config, 'USD')).toBeNull()
  })
})

describe('invoice message setting', () => {
  it('reads SAGE_INVOICE_MESSAGE with a literal backslash-n as a line break; unset or blank is null', () => {
    expect(sageConfigFromEnv({}).invoiceMessage).toBeNull()
    expect(sageConfigFromEnv({ SAGE_INVOICE_MESSAGE: '   ' }).invoiceMessage).toBeNull()
    expect(sageConfigFromEnv({ SAGE_INVOICE_MESSAGE: 'Bank: FNB\\nAcc: 123 ' }).invoiceMessage).toBe('Bank: FNB\nAcc: 123')
  })
})

describe('dollar invoice body', () => {
  const order = (over: Partial<SageOrderSnapshot> = {}): SageOrderSnapshot => ({
    id: 'o', displayId: 512, currencyCode: 'USD', total: 155, createdAt: '2026-11-02T08:00:00Z', email: 'a@b.co', customerName: 'Ann',
    items: [{ title: 'Res', productTitle: 'Resonance Repatterning / Coaching (60 Mins)', variantTitle: 'Default', quantity: 1, unitPrice: 155, sageItemCode: 'S0126' }],
    ...over,
  })
  const base = { customerId: 1, taxTypeId: 4, incomeAccountId: 300, itemIds: { S0126: 31 } }

  it('carries the currency id, the sales rep, a dollar price and no exchange rate by default', () => {
    const { body } = buildSageInvoice({ ...base, order: order(), currencyId: USD_ID, salesRepId: 3 })
    expect(body).toMatchObject({ CurrencyId: USD_ID, SalesRepresentativeId: 3, Reference: 'SR_00512', Inclusive: true, Date: '2026-11-02', DueDate: '2026-11-02' })
    expect(body.Lines[0]).toMatchObject({ UnitPriceInclusive: 155, Quantity: 1, DiscountPercentage: 0, TaxTypeId: 4 })
    expect('ExchangeRate' in body).toBe(false)
    expect(invoiceTotalCents(body)).toBe(15500)
  })

  it('includes ExchangeRate only when the order has a settlement rate; rand invoices have no currency fields', () => {
    expect(buildSageInvoice({ ...base, order: order({ exchangeRate: 18.12 }), currencyId: USD_ID }).body.ExchangeRate).toBe(18.12)
    const zar = buildSageInvoice({ ...base, order: order({ currencyCode: 'ZAR', exchangeRate: 18.12 }), currencyId: null }).body
    expect('CurrencyId' in zar || 'ExchangeRate' in zar || 'SalesRepresentativeId' in zar).toBe(false)
  })

  it('a dollar voucher order still adds up in dollars', () => {
    const o = order({ total: 130, items: [{ ...order().items[0], unitPrice: 155 }] })
    const { body } = buildSageInvoice({ ...base, order: o, currencyId: USD_ID })
    expect(body.Lines[1]).toMatchObject({ Description: 'Discount', UnitPriceInclusive: -25 })
    expect(invoiceTotalCents(body)).toBe(13000)
  })
})

describe('buildSageOrderSnapshot customer details', () => {
  const raw = {
    id: 'o', display_id: 512, currency_code: 'usd', total: 15500, created_at: '2026-11-02T08:00:00Z', email: 'a@b.co',
    metadata: { settlement_rate: '18.5' },
    customer: { email: null },
    billing_address: { first_name: 'Ann', last_name: 'Lee', phone: '+1 555 0100', address_1: '1 Main St', address_2: '', city: 'Austin', postal_code: '78701', country_code: 'us' },
    items: [{ title: 'Res', quantity: 1, unit_price: 15500, variant: { title: 'Default', metadata: { sage_item_code: 'S0126' }, product: { title: 'Res' } } }],
  }
  it('takes phone, address, exchange rate and dollars from the order', () => {
    const s = buildSageOrderSnapshot(raw)
    expect(s).toMatchObject({ currencyCode: 'USD', total: 155, phone: '+1 555 0100', exchangeRate: 18.5, companyName: null, customerName: 'Ann Lee' })
    expect(s.address).toEqual({ line1: '1 Main St', line2: null, city: 'Austin', postalCode: '78701', country: 'US' })
    expect(s.items[0].unitPrice).toBe(155)
  })
  it('ignores a missing or invalid rate; reads the company of a business order', () => {
    expect(buildSageOrderSnapshot({ ...raw, metadata: { settlement_rate: 'x' } }).exchangeRate).toBeNull()
    expect(buildSageOrderSnapshot({ ...raw, metadata: {}, billing_address: { ...raw.billing_address, company: 'Acme (Pty) Ltd' } }).companyName).toBe('Acme (Pty) Ltd')
  })
})

describe('customers per currency', () => {
  const customers: Array<{ ID: number; Email: string; Name: string; CurrencyId?: number | null }> = []
  const posts: Array<Record<string, unknown>> = []
  const fetchImpl = vi.fn(async (input: string, init?: RequestInit) => {
    const u = new URL(input)
    if (u.pathname.endsWith('/Customer/Get')) return list(customers.filter((c) => u.searchParams.get('$filter')?.includes(`'${c.Email}'`)))
    if (u.pathname.endsWith('/Customer/Save')) {
      const b = JSON.parse(String(init?.body))
      posts.push(b)
      return new Response(JSON.stringify({ ID: 100 + posts.length, Name: b.Name }), { status: 200 })
    }
    return new Response('?', { status: 404 })
  })
  const client = new SageClient(config, new BasicAuth({ email: 'e@x.co', password: 'p' }), { fetchImpl })

  it('the same email gets a second, dollar customer with CurrencyId, address and phone; ZAR is reused after', async () => {
    const map = new MemoryCustomerMapStore()
    customers.push({ ID: 50, Email: 'ann@x.co', Name: 'Ann' }) // an existing rand customer in Sage
    const extra = { contactName: 'Ann Lee', phone: '+1 555 0100', address: { line1: '1 Main St', line2: null, city: 'Austin', postalCode: '78701', country: 'US' } }

    expect(await resolveCustomerId({ client, map, config, email: 'ann@x.co', name: 'Ann Lee', currency: 'ZAR', extra })).toBe(50)
    const usd = await resolveCustomerId({ client, map, config, email: 'ann@x.co', name: 'Ann Lee', currency: 'USD', extra })
    expect(usd).toBe(101)
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      Name: 'Ann Lee', ContactName: 'Ann Lee', Email: 'ann@x.co', CurrencyId: USD_ID, Telephone: '+1 555 0100',
      PostalAddress01: '1 Main St', PostalAddress02: 'Austin', PostalAddress03: '78701', PostalAddress04: 'US', DeliveryAddress01: '1 Main St',
    })
    expect(await map.get('ann@x.co', 'USD')).toBe(101)
    expect(await map.get('ann@x.co', 'ZAR')).toBe(50)
    // second dollar order: from the map, no Sage call
    fetchImpl.mockClear()
    expect(await resolveCustomerId({ client, map, config, email: 'ann@x.co', name: 'Ann Lee', currency: 'USD', extra })).toBe(101)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('finds an existing dollar customer in Sage instead of creating one; a business order uses the company as Name', async () => {
    customers.push({ ID: 60, Email: 'bo@x.co', Name: 'Bo', CurrencyId: USD_ID })
    posts.length = 0
    const found = await resolveCustomerId({ client, map: new MemoryCustomerMapStore(), config, email: 'bo@x.co', name: 'Bo', currency: 'USD' })
    expect(found).toBe(60)
    expect(posts).toHaveLength(0)
    await resolveCustomerId({ client, map: new MemoryCustomerMapStore(), config, email: 'new@x.co', name: 'Acme (Pty) Ltd', currency: 'ZAR', extra: { contactName: 'Ann Lee' } })
    expect(posts[0]).toMatchObject({ Name: 'Acme (Pty) Ltd', ContactName: 'Ann Lee' })
    expect('CurrencyId' in posts[0]).toBe(false)
  })

  it('a dollar cash customer needs its own setting', async () => {
    const cash = sageConfigFromEnv({ SAGE_CUSTOMER_MODE: 'cash', SAGE_CASH_CUSTOMER_ID: '8' })
    await expect(resolveCustomerId({ client, map: new MemoryCustomerMapStore(), config: cash, email: '', name: '', currency: 'USD' })).rejects.toBeInstanceOf(SageConfigError)
  })

  it('the Pg-style map keeps the two currencies apart', async () => {
    const map = new MemoryCustomerMapStore()
    await map.put('A@x.co', 1)
    await map.put('a@x.co', 2, 'USD')
    expect([await map.get('a@x.co'), await map.get('a@x.co', 'usd')]).toEqual([1, 2])
  })
})
