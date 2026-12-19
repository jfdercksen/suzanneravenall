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

// A PAYMENT.CAPTURE.COMPLETED event: the resource is the capture itself.
function makeEvent(value: string, currency = 'USD', eventType = 'PAYMENT.CAPTURE.COMPLETED'): Request {
  return new Request('http://localhost/api/webhooks/paypal', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'paypal-transmission-id': 't1',
      'paypal-transmission-time': '2026-10-06T10:00:00Z',
      'paypal-cert-url': 'https://api-m.sandbox.paypal.com/v1/notifications/certs/CERT',
      'paypal-transmission-sig': 'sig',
      'paypal-auth-algo': 'SHA256withRSA',
    },
    body: JSON.stringify({
      event_type: eventType,
      resource: {
        id: 'CAP1',
        custom_id: 'cart_1',
        amount: { value, currency_code: currency },
      },
    }),
  })
}

// Answers PayPal OAuth, signature verification, the Medusa cart GET and /complete.
function makeFetchMock({
  cartTotal = 49,
  cartCurrency = 'usd',
  cartOk = true,
  completedAt = null as string | null,
  sessionOk = true,
  reconcile = { ok: true, status: 'clear' } as { ok: boolean; status?: string },
  createdAt = '2026-12-18T09:00:00.000Z' as string | null,
  since = SINCE as string | null,
  statusCode = 200,
} = {}) {
  return vi.fn(async (url: string | URL, _init?: RequestInit) => {
    const href = url.toString()
    if (href.endsWith('/store/shop-status')) {
      return {
        ok: statusCode >= 200 && statusCode < 300,
        status: statusCode,
        json: async () => ({ whole_units_since: since }),
      }
    }
    if (href.endsWith('/hooks/payment-reconcile')) {
      return { ok: reconcile.ok, status: reconcile.ok ? 200 : 500, json: async () => ({ status: reconcile.status }) }
    }
    if (href.endsWith('/store/payment-collections')) {
      return { ok: true, status: 200, json: async () => ({ payment_collection: { id: 'paycol_1' } }) }
    }
    if (href.endsWith('/payment-sessions')) {
      return { ok: sessionOk, status: sessionOk ? 200 : 400, json: async () => ({}), text: async () => '' }
    }
    if (href.endsWith('/v1/oauth2/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'tok' }) }
    }
    if (href.endsWith('/verify-webhook-signature')) {
      return { ok: true, status: 200, json: async () => ({ verification_status: 'SUCCESS' }) }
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
      json: async () => ({
        cart: { id: 'cart_1', total: cartTotal, currency_code: cartCurrency, completed_at: completedAt, created_at: createdAt },
      }),
    }
  })
}

function completeCalls(fetchMock: ReturnType<typeof makeFetchMock>) {
  return fetchMock.mock.calls.filter(([u]) => u.toString().endsWith('/complete'))
}

describe('POST /api/webhooks/paypal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetShopStatusCache()
    process.env.MEDUSA_BACKEND_URL = MEDUSA_BASE
    process.env.PAYPAL_CLIENT_ID = 'client'
    process.env.PAYPAL_CLIENT_SECRET = 'secret'
    process.env.PAYPAL_WEBHOOK_ID = 'WH1'
    // The test cert URL is the sandbox host, as on the review box.
    process.env.PAYPAL_SANDBOX = 'true'
    process.env.INTERNAL_WEBHOOK_SECRET = 'internal'
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.MEDUSA_BACKEND_URL
    delete process.env.PAYPAL_CLIENT_ID
    delete process.env.PAYPAL_CLIENT_SECRET
    delete process.env.PAYPAL_WEBHOOK_ID
    delete process.env.PAYPAL_SANDBOX
    delete process.env.INTERNAL_WEBHOOK_SECRET
  })

  it('completes the cart when the captured amount matches the cart total', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeEvent('49.00') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(1)
    expect(completeCalls(fetchMock)[0]?.[0]).toBe(`${MEDUSA_BASE}/store/carts/cart_1/complete`)
    // A captured PayPal session is opened first, so Medusa has a paid session (D021).
    const sessions = fetchMock.mock.calls.filter(([u]) => u.toString().endsWith('/payment-sessions'))
    expect(sessions).toHaveLength(1)
    expect(JSON.parse(String(sessions[0]?.[1]?.body))).toMatchObject({
      provider_id: 'pp_paypal_paypal',
      data: { cart_id: 'cart_1', capture_id: 'CAP1', amount_cents: 4900, currency_code: 'USD' },
    })
  })

  it('asks PayPal to retry when the order could not be placed', async () => {
    const fetchMock = makeFetchMock({ sessionOk: false })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeEvent('49.00') as never)
    expect(res.status).toBe(500)
    expect(completeCalls(fetchMock)).toHaveLength(0)
  })

  it('leaves a cart the capture route already completed alone once Medusa confirms its order is paid', async () => {
    const fetchMock = makeFetchMock({ completedAt: '2026-10-21T08:00:00Z' })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeEvent('49.00') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
    const hook = fetchMock.mock.calls.find(([u]) => u.toString().endsWith('/hooks/payment-reconcile'))
    expect(hook?.[0]).toBe(`${MEDUSA_BASE}/hooks/payment-reconcile`)
    expect(new Headers(hook?.[1]?.headers).get('x-webhook-secret')).toBe('internal')
    expect(JSON.parse(String(hook?.[1]?.body))).toEqual({ cart_id: 'cart_1' })
  })

  it('asks PayPal to retry, without calling Medusa, when the internal secret is not configured', async () => {
    delete process.env.INTERNAL_WEBHOOK_SECRET
    const fetchMock = makeFetchMock({ completedAt: '2026-10-21T08:00:00Z' })
    vi.stubGlobal('fetch', fetchMock)
    expect((await POST(makeEvent('49.00') as never)).status).toBe(500)
    expect(fetchMock.mock.calls.some(([u]) => u.toString().endsWith('/hooks/payment-reconcile'))).toBe(false)
    expect(logError).toHaveBeenCalledWith(
      '[PayPal Webhook] INTERNAL_WEBHOOK_SECRET not set, cannot ask Medusa to reconcile',
      undefined,
      expect.objectContaining({ cartId: 'cart_1' })
    )
  })

  it('answers 200 when Medusa recovered the stuck order (KI095)', async () => {
    vi.stubGlobal('fetch', makeFetchMock({ completedAt: '2026-10-21T08:00:00Z', reconcile: { ok: true, status: 'recovered' } }))
    expect((await POST(makeEvent('49.00') as never)).status).toBe(200)
  })

  it('answers 200 and logs when staff were alerted about the stuck order', async () => {
    vi.stubGlobal('fetch', makeFetchMock({ completedAt: '2026-10-21T08:00:00Z', reconcile: { ok: true, status: 'alerted' } }))
    expect((await POST(makeEvent('49.00') as never)).status).toBe(200)
    expect(logError).toHaveBeenCalledWith(
      '[PayPal Webhook] Paid order could not be completed, staff alerted',
      undefined,
      expect.objectContaining({ cartId: 'cart_1' })
    )
  })

  it('asks PayPal to retry while the reconcile is pending or Medusa cannot be reached', async () => {
    vi.stubGlobal('fetch', makeFetchMock({ completedAt: '2026-10-21T08:00:00Z', reconcile: { ok: true, status: 'pending' } }))
    expect((await POST(makeEvent('49.00') as never)).status).toBe(500)
    vi.stubGlobal('fetch', makeFetchMock({ completedAt: '2026-10-21T08:00:00Z', reconcile: { ok: false } }))
    expect((await POST(makeEvent('49.00') as never)).status).toBe(500)
  })

  it('does not complete the cart when the captured amount is less than the cart total', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeEvent('1.00') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('Amount mismatch'),
      undefined,
      expect.objectContaining({ cartId: 'cart_1', expected: 4900, received: 100 }),
    )
  })

  it('does not complete the cart when the captured currency differs', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeEvent('49.00', 'EUR') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
  })

  it('does not complete the cart when the cart cannot be loaded, and asks PayPal to retry', async () => {
    const fetchMock = makeFetchMock({ cartOk: false })
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeEvent('49.00') as never)
    expect(res.status).toBe(500)
    expect(completeCalls(fetchMock)).toHaveLength(0)
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('could not be loaded'),
      undefined,
      expect.objectContaining({ cartId: 'cart_1' }),
    )
  })

  describe('whole-units gate', () => {
    it('answers 200 and places no order for a payment on a cart started before the marker', async () => {
      const fetchMock = makeFetchMock({ createdAt: '2026-11-20T08:00:00Z' })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeEvent('49.00') as never)
      expect(res.status).toBe(200)
      expect(completeCalls(fetchMock)).toHaveLength(0)
      expect(fetchMock.mock.calls.some(([u]) => u.toString().endsWith('/payment-sessions'))).toBe(false)
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining('NO ORDER PLACED'),
        undefined,
        expect.objectContaining({ cartId: 'cart_1', captureId: 'CAP1' }),
      )
    })

    it('treats every payment as a cents cart while the shop is not converted', async () => {
      const fetchMock = makeFetchMock({ since: null })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeEvent('49.00') as never)
      expect(res.status).toBe(200)
      expect(completeCalls(fetchMock)).toHaveLength(0)
      expect(logError).toHaveBeenCalledWith(expect.stringContaining('NO ORDER PLACED'), undefined, expect.anything())
    })

    it('asks PayPal to retry, completing nothing, when the shop status cannot be read', async () => {
      const fetchMock = makeFetchMock({ statusCode: 500 })
      vi.stubGlobal('fetch', fetchMock)
      const res = await POST(makeEvent('49.00') as never)
      expect(res.status).toBe(500)
      expect(completeCalls(fetchMock)).toHaveLength(0)
    })
  })

  it('does not load or complete anything for a denied capture', async () => {
    const fetchMock = makeFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const res = await POST(makeEvent('49.00', 'USD', 'PAYMENT.CAPTURE.DENIED') as never)
    expect(res.status).toBe(200)
    expect(completeCalls(fetchMock)).toHaveLength(0)
  })
})
