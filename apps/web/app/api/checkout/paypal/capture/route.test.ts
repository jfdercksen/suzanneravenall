import { createHmac } from 'crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/log', () => ({
  logError: vi.fn(),
  logWarn: vi.fn(),
}))

import { logError } from '@/lib/log'
import { POST } from './route'
import { resetShopStatusCache } from '@/lib/cart/whole-units'

const SINCE = '2026-12-01T00:00:00.000Z'
const MEDUSA_BASE = 'http://medusa-test:9000'
const ORDER_ID = 'ORDER123456789ABCD'

function makeRequest(body: unknown): Request {
  return new Request('http://localhost/api/checkout/paypal/capture', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// Answers PayPal OAuth, the PayPal capture, the Medusa cart GET and /complete.
function makeFetchMock({
  capturedValue = '49.00',
  capturedCurrency = 'USD',
  cartTotal = 49,
  cartCurrency = 'usd',
  cartOk = true,
  sessionOk = true,
  completedAt = null as string | null,
  captureStatus = 'COMPLETED',
  // 'full' answers with custom_id; 'minimal' is PayPal's default answer
  // without it; 'already' is the 422 for an order captured on an earlier call.
  captureShape = 'full' as 'full' | 'minimal' | 'already',
  createdAt = '2026-12-18T09:00:00.000Z' as string | null,
  since = SINCE as string | null,
  // How many cart reads succeed before cartOk takes over (Infinity: all follow cartOk).
  cartReadsOk = 0,
} = {}) {
  let cartReads = 0
  const order = (withCustomId: boolean) => ({
    id: ORDER_ID,
    status: 'COMPLETED',
    purchase_units: [
      {
        ...(withCustomId ? { custom_id: 'cart_1' } : {}),
        payments: {
          captures: [{ id: 'CAP1', status: captureStatus, amount: { value: capturedValue, currency_code: capturedCurrency } }],
        },
      },
    ],
  })
  return vi.fn(async (url: string | URL, _init?: RequestInit) => {
    const href = url.toString()
    if (href.endsWith('/store/shop-status')) {
      return { ok: true, status: 200, json: async () => ({ whole_units_since: since }) }
    }
    if (href.endsWith(`/v2/checkout/orders/${ORDER_ID}`)) {
      return { ok: true, status: 200, json: async () => order(true) }
    }
    if (href.endsWith('/capture') && captureShape === 'already') {
      return { ok: false, status: 422, text: async (): Promise<string> => '{"name":"UNPROCESSABLE_ENTITY","details":[{"issue":"ORDER_ALREADY_CAPTURED"}]}' }
    }
    if (href.endsWith('/capture') && captureShape === 'minimal') {
      return { ok: true, status: 201, json: async () => order(false) }
    }
    if (href.endsWith('/store/payment-collections')) {
      return { ok: true, status: 200, json: async () => ({ payment_collection: { id: 'paycol_1' } }) }
    }
    if (href.endsWith('/payment-sessions')) {
      return { ok: sessionOk, status: sessionOk ? 200 : 400, json: async () => ({}), text: async () => 'refused' }
    }
    if (href.endsWith('/v1/oauth2/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'tok' }) }
    }
    if (href.endsWith('/capture')) {
      return {
        ok: true,
        status: 201,
        json: async () => ({
          id: ORDER_ID,
          status: 'COMPLETED',
          purchase_units: [
            {
              custom_id: 'cart_1',
              payments: {
                captures: [
                  {
                    id: 'CAP1',
                    status: captureStatus,
                    amount: { value: capturedValue, currency_code: capturedCurrency },
                  },
                ],
              },
            },
          ],
        }),
      }
    }
    if (href.endsWith('/complete')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ type: 'order', order: { id: 'order_1' } }),
        text: async () => '',
      }
    }
    cartReads += 1
    const ok = cartReads <= cartReadsOk || cartOk
    return {
      ok,
      status: ok ? 200 : 500,
      json: async () => ({
        cart: { id: 'cart_1', total: cartTotal, currency_code: cartCurrency, completed_at: completedAt, created_at: createdAt },
      }),
    }
  })
}

function paypalCalls(fetchMock: ReturnType<typeof makeFetchMock>) {
  return fetchMock.mock.calls.filter(([u]) => u.toString().includes('paypal.com'))
}

function sessionCalls(fetchMock: ReturnType<typeof makeFetchMock>) {
  return fetchMock.mock.calls.filter(([u]) => u.toString().endsWith('/payment-sessions'))
}

function completeCalls(fetchMock: ReturnType<typeof makeFetchMock>) {
  return fetchMock.mock.calls.filter(([u]) => u.toString().endsWith('/complete'))
}

describe('POST /api/checkout/paypal/capture', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetShopStatusCache()
    process.env.MEDUSA_BACKEND_URL = MEDUSA_BASE
    process.env.PAYPAL_CLIENT_ID = 'client'
    process.env.PAYPAL_CLIENT_SECRET = 'secret'
    process.env.PAYPAL_SANDBOX = 'true'
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.MEDUSA_BACKEND_URL
    delete process.env.PAYPAL_CLIENT_ID
    delete process.env.PAYPAL_CLIENT_SECRET
    delete process.env.PAYPAL_SANDBOX
  })

  it('completes the cart when the captured amount and currency match the cart', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ medusaOrderId: 'order_1' })
    expect(completeCalls(fetchMock)).toHaveLength(1)
    expect(completeCalls(fetchMock)[0]?.[0]).toBe(`${MEDUSA_BASE}/store/carts/cart_1/complete`)
  })

  it('does not complete the cart when the captured amount is less than the cart total', async () => {
    const fetchMock = makeFetchMock({ capturedValue: '1.00' })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
    expect(res.status).toBe(409)
    expect(completeCalls(fetchMock)).toHaveLength(0)
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('Amount mismatch'),
      undefined,
      expect.objectContaining({ cartId: 'cart_1', expected: 4900, received: 100 }),
    )
  })

  it('does not complete the cart when the captured currency differs', async () => {
    const fetchMock = makeFetchMock({ capturedCurrency: 'EUR' })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
    expect(res.status).toBe(409)
    expect(completeCalls(fetchMock)).toHaveLength(0)
  })

  it('captures nothing when the cart cannot be loaded before the capture', async () => {
    const fetchMock = makeFetchMock({ cartOk: false })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
    expect(res.status).toBe(502)
    expect(paypalCalls(fetchMock)).toHaveLength(0)
    expect(completeCalls(fetchMock)).toHaveLength(0)
  })

  it('does not complete the cart when the cart cannot be loaded after the capture', async () => {
    const fetchMock = makeFetchMock({ cartOk: false, cartReadsOk: 1 })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
    expect(res.status).toBe(502)
    expect(completeCalls(fetchMock)).toHaveLength(0)
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('could not be loaded after capture'),
      undefined,
      expect.objectContaining({ cartId: 'cart_1' }),
    )
  })

  describe('whole-units gate', () => {
    it('refuses a cart started before the marker with 409 staleCart and calls PayPal not at all', async () => {
      const fetchMock = makeFetchMock({ createdAt: '2026-11-20T08:00:00Z' })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ staleCart: true })
      expect(paypalCalls(fetchMock)).toHaveLength(0)
      expect(completeCalls(fetchMock)).toHaveLength(0)
    })

    it('refuses with 503 shopClosed, and captures nothing, while the shop is not converted', async () => {
      const fetchMock = makeFetchMock({ since: null })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
      expect(res.status).toBe(503)
      expect(await res.json()).toMatchObject({ shopClosed: true })
      expect(paypalCalls(fetchMock)).toHaveLength(0)
    })

    it('skips the gate for a completed cart (a reload after the order was placed)', async () => {
      const fetchMock = makeFetchMock({ completedAt: '2026-12-18T10:00:00Z', createdAt: '2026-11-20T08:00:00Z' })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
      expect(res.status).toBe(200)
      expect(fetchMock.mock.calls.some(([u]) => u.toString().endsWith('/store/shop-status'))).toBe(false)
      expect(completeCalls(fetchMock)).toHaveLength(0)
    })
  })

  it('rejects a capture whose custom_id is a different cart', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_2' }) as never)
    expect(res.status).toBe(400)
    expect(completeCalls(fetchMock)).toHaveLength(0)
  })

  describe('Medusa payment session (D021)', () => {
    it('opens a captured PayPal session with a proof keyed on the client secret before completing', async () => {
      const fetchMock = makeFetchMock({ capturedValue: '555.00', cartTotal: 555 })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
      expect(res.status).toBe(200)
      const calls = sessionCalls(fetchMock)
      expect(calls).toHaveLength(1)
      expect(calls[0]?.[0]).toBe(`${MEDUSA_BASE}/store/payment-collections/paycol_1/payment-sessions`)
      const body = JSON.parse(String(calls[0]?.[1]?.body)) as { provider_id: string; data: Record<string, unknown> }
      expect(body.provider_id).toBe('pp_paypal_paypal')
      expect(body.data).toMatchObject({
        cart_id: 'cart_1',
        paypal_order_id: ORDER_ID,
        capture_id: 'CAP1',
        amount_cents: 55500,
        currency_code: 'USD',
      })
      const expected = createHmac('sha256', 'secret').update(`cart_1:${ORDER_ID}:CAP1:55500:USD`).digest('hex')
      expect(body.data.capture_proof).toBe(expected)
      // The session is opened before the cart is completed.
      const order = fetchMock.mock.calls.map(([u]) => u.toString())
      expect(order.findIndex((u) => u.endsWith('/payment-sessions'))).toBeLessThan(order.findIndex((u) => u.endsWith('/complete')))
    })

    it('does not complete the cart when Medusa refuses the session', async () => {
      const fetchMock = makeFetchMock({ sessionOk: false })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
      expect(res.status).toBe(502)
      expect(completeCalls(fetchMock)).toHaveLength(0)
      expect(logError).toHaveBeenCalled()
    })

    it('does nothing more for a cart the webhook already completed', async () => {
      const fetchMock = makeFetchMock({ completedAt: '2026-10-21T08:00:00Z' })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
      expect(res.status).toBe(200)
      expect(sessionCalls(fetchMock)).toHaveLength(0)
      expect(completeCalls(fetchMock)).toHaveLength(0)
    })

    it('does not place the order while PayPal holds the capture as PENDING', async () => {
      const fetchMock = makeFetchMock({ captureStatus: 'PENDING' })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
      expect(res.status).toBe(202)
      expect(sessionCalls(fetchMock)).toHaveLength(0)
      expect(completeCalls(fetchMock)).toHaveLength(0)
    })

    // G-00d, 21 Oct: PayPal's default capture answer has no custom_id, so the
    // cart check refused a paid order.
    it('asks PayPal for the full answer, and completes from the order when custom_id is missing', async () => {
      const fetchMock = makeFetchMock({ captureShape: 'minimal' })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
      expect(res.status).toBe(200)
      expect(completeCalls(fetchMock)).toHaveLength(1)
      const capture = fetchMock.mock.calls.find(([u]) => u.toString().endsWith('/capture'))
      expect((capture?.[1]?.headers as Record<string, string>).Prefer).toBe('return=representation')
    })

    it('places the order for a PayPal order captured on an earlier attempt', async () => {
      const fetchMock = makeFetchMock({ captureShape: 'already' })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_1' }) as never)
      expect(res.status).toBe(200)
      expect(sessionCalls(fetchMock)).toHaveLength(1)
      expect(completeCalls(fetchMock)).toHaveLength(1)
    })

    it('still refuses an already-captured order that belongs to another cart', async () => {
      const fetchMock = makeFetchMock({ captureShape: 'already' })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeRequest({ orderId: ORDER_ID, cartId: 'cart_2' }) as never)
      expect(res.status).toBe(400)
      expect(completeCalls(fetchMock)).toHaveLength(0)
    })
  })
})
