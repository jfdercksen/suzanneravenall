import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/log', () => ({
  logError: vi.fn(),
  logWarn: vi.fn(),
}))

import { logError } from '@/lib/log'
import { POST } from './route'
import { payfastSignature } from '@/lib/payfast-signature'
import { resetShopStatusCache } from '@/lib/cart/whole-units'

const SINCE = '2026-12-01T00:00:00.000Z'
const MEDUSA_BASE = 'http://medusa-test:9000'
const PASSPHRASE = 'test-passphrase'

// Same helper as the route, so the test ITN passes the signature check.
const sign = (params: Record<string, string>) => payfastSignature(params, PASSPHRASE, { includeEmpty: true })

function makeItn(amountGross: string, status = 'COMPLETE'): Request {
  const params: Record<string, string> = {
    m_payment_id: 'cart_1',
    pf_payment_id: '123456',
    // PayFast posts empty fields too and signs them; keep one in the fixture.
    custom_str1: '',
    payment_status: status,
    amount_gross: amountGross,
  }
  const body = new URLSearchParams({ ...params, signature: sign(params) }).toString()
  return new Request('http://localhost/api/webhooks/payfast', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-forwarded-for': '127.0.0.1',
    },
    body,
  })
}

// Answers the PayFast validate call, the Medusa cart GET and the /complete POST.
interface FakeResponse {
  ok: boolean
  status: number
  json?: () => Promise<unknown>
  text?: () => Promise<string>
}

function makeFetchMock({
  cartTotal = 1995,
  cartOk = true,
  sessionOk = true,
  createdAt = '2026-12-18T09:00:00.000Z' as string | null,
  since = SINCE as string | null,
} = {}) {
  return vi.fn(async (url: string | URL, _init?: RequestInit): Promise<FakeResponse> => {
    const href = url.toString()
    if (href.endsWith('/store/shop-status')) {
      return { ok: true, status: 200, json: async () => ({ whole_units_since: since }) }
    }
    if (href.endsWith('/payment-sessions')) {
      return { ok: sessionOk, status: sessionOk ? 200 : 400, json: async () => ({}), text: async () => 'no' }
    }
    if (href.endsWith('/store/payment-collections')) {
      return { ok: true, status: 200, json: async () => ({ payment_collection: { id: 'paycol_1' } }) }
    }
    if (href.includes('payfast.co.za')) {
      return { ok: true, status: 200, text: async () => 'VALID' }
    }
    if (href.endsWith('/complete')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ type: 'order', order: { id: 'order_1' } }),
        text: async () => '',
      }
    }
    return {
      ok: cartOk,
      status: cartOk ? 200 : 500,
      json: async () => ({ cart: { id: 'cart_1', total: cartTotal, currency_code: 'zar', created_at: createdAt } }),
    }
  })
}

function completeCalls(fetchMock: ReturnType<typeof makeFetchMock>) {
  return fetchMock.mock.calls.filter(([u]) => u.toString().endsWith('/complete'))
}

describe('POST /api/webhooks/payfast', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetShopStatusCache()
    process.env.MEDUSA_BACKEND_URL = MEDUSA_BASE
    process.env.PAYFAST_PASSPHRASE = PASSPHRASE
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.MEDUSA_BACKEND_URL
    delete process.env.PAYFAST_PASSPHRASE
  })

  it('completes the cart when amount_gross matches the cart total', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeItn('1995.00') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(1)
    expect(completeCalls(fetchMock)[0]?.[0]).toBe(`${MEDUSA_BASE}/store/carts/cart_1/complete`)
    const session = fetchMock.mock.calls.find(([u]) => u.toString().endsWith('/payment-sessions'))
    expect(session?.[0]).toBe(`${MEDUSA_BASE}/store/payment-collections/paycol_1/payment-sessions`)
    const body = JSON.parse(String(session?.[1]?.body))
    expect(body.provider_id).toBe('pp_payfast_payfast')
    expect(body.data).toMatchObject({ cart_id: 'cart_1', pf_payment_id: '123456', amount_cents: 199500 })
    expect(body.data.itn_proof).toMatch(/^[a-f0-9]{64}$/)
  })

  it('does not complete the cart when the payment session cannot be opened', async () => {
    const fetchMock = makeFetchMock({ sessionOk: false })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeItn('1995.00') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
  })

  it('does not complete the cart when amount_gross is less than the cart total', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeItn('1.00') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('Amount mismatch'),
      undefined,
      expect.objectContaining({ cartId: 'cart_1', expected: 199500, received: 100 }),
    )
  })

  it('does not complete the cart when the cart cannot be loaded', async () => {
    const fetchMock = makeFetchMock({ cartOk: false })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeItn('1995.00') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
  })

  it('places no order, and alerts staff, for a COMPLETE ITN on a cart started before the whole-units marker', async () => {
    const fetchMock = makeFetchMock({ createdAt: '2026-11-20T08:00:00Z' })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeItn('1995.00') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
    expect(fetchMock.mock.calls.some(([u]) => u.toString().endsWith('/payment-sessions'))).toBe(false)
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('NO ORDER PLACED'),
      undefined,
      expect.objectContaining({ cartId: 'cart_1', pfPaymentId: '123456', received: 199500 }),
    )
  })

  it('places no order for a COMPLETE ITN while the shop is not converted', async () => {
    const fetchMock = makeFetchMock({ since: null })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeItn('1995.00') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('NO ORDER PLACED'), undefined, expect.anything())
  })

  it('does not load or complete anything for a non-COMPLETE status', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeItn('1995.00', 'CANCELLED') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
  })

  it('ignores an ITN with a bad signature', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const req = new Request('http://localhost/api/webhooks/payfast', {
      method: 'POST',
      headers: { 'x-forwarded-for': '127.0.0.1' },
      body: 'm_payment_id=cart_1&payment_status=COMPLETE&amount_gross=1995.00&signature=bad',
    })
    const res = await POST(req as never)
    expect(res.status).toBe(200)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('PayFast ITN source IP', () => {
  it('drops an ITN from an address outside the PayFast ranges', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const req = makeItn('1995.00')
    req.headers.set('x-forwarded-for', '8.8.8.8')
    const res = await POST(req as never)
    expect(res.status).toBe(200)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
