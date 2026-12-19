import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  send: vi.fn(),
  download: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
  gate: vi.fn(),
  invite: vi.fn(),
}))

vi.mock('@/lib/email/order-confirmation', () => ({ sendOrderConfirmationEmail: h.send }))
vi.mock('@/lib/invoices/storage', () => ({ downloadInvoicePdf: h.download }))
vi.mock('@/lib/log', () => ({ logError: h.logError, logWarn: h.logWarn }))
vi.mock('@/lib/booking/order-link', () => ({ orderGateLink: h.gate }))
vi.mock('@/lib/portal/portal-invite', () => ({ portalInviteFor: h.invite }))

import { POST } from './route'

const SECRET = 'test-secret'
const INVOICE_URL = 'https://db.example.test/storage/v1/object/sign/invoices/order_1.pdf?token=abc'

const medusaOrder = {
  id: 'order_1',
  display_id: 42,
  created_at: '2026-10-06T08:00:00.000Z',
  currency_code: 'zar',
  customer: { first_name: 'Alice', email: 'alice@example.com' },
  items: [{ id: 'i1', title: 'Inner Circle Coaching', quantity: 1, unit_price: 9900 }],
  subtotal: 9900,
  tax_total: 0,
  total: 9900,
}

function makeRequest(body: unknown, secret = SECRET) {
  return new Request('http://localhost/api/email/order-confirmation', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-webhook-secret': secret },
    body: JSON.stringify(body),
  })
}

describe('POST /api/email/order-confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('N8N_WEBHOOK_SECRET', SECRET)
    vi.stubEnv('MEDUSA_API_TOKEN', 'sk_test')
    vi.stubEnv('MEDUSA_BACKEND_URL', 'http://medusa.test')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ order: medusaOrder }), { status: 200 }))
    )
    h.send.mockResolvedValue('msg-1')
    h.gate.mockResolvedValue(null)
    h.invite.mockResolvedValue({ kind: 'signup', url: 'http://site/portal/signup?email=alice%40example.com' })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('rejects a wrong webhook secret', async () => {
    const res = await POST(makeRequest({ orderId: 'order_1' }, 'nope') as never)
    expect(res.status).toBe(401)
    expect(h.send).not.toHaveBeenCalled()
  })

  it('attaches the stored invoice PDF when it is available', async () => {
    const pdf = Buffer.from('%PDF-1.4')
    h.download.mockResolvedValue({ pdf })

    const res = await POST(makeRequest({ orderId: 'order_1', invoiceUrl: INVOICE_URL }) as never)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ emailId: 'msg-1' })
    expect(h.download).toHaveBeenCalledWith('order_1')
    const arg = h.send.mock.calls[0]![0]
    expect(arg.invoicePdf).toBe(pdf)
    expect(arg.invoiceUrl).toBe(INVOICE_URL)
    expect(arg.order).toMatchObject({ displayId: 42, email: 'alice@example.com', firstName: 'Alice' })
    expect(h.logWarn).not.toHaveBeenCalled()
  })

  it('shows a half-cent discount so subtotal, discount and total add up (order #1003)', async () => {
    h.download.mockResolvedValue({ pdf: Buffer.from('%PDF') })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            order: {
              ...medusaOrder,
              currency_code: 'usd',
              items: [{ id: 'i1', title: 'Breakthrough Trilogy', quantity: 1, unit_price: 17.5 }],
              subtotal: 17.5,
              discount_total: 2.625,
              total: 14.875,
            },
          }),
          { status: 200 }
        )
      )
    )

    const res = await POST(makeRequest({ orderId: 'order_1' }) as never)

    expect(res.status).toBe(200)
    expect(h.send.mock.calls[0]![0].order.discountTotal).toBe(2.62)
  })

  it('falls back to the link and logs it when the PDF is not ready', async () => {
    h.download.mockResolvedValue({ pdf: null, reason: 'Object not found' })

    const res = await POST(makeRequest({ orderId: 'order_1', invoiceUrl: INVOICE_URL }) as never)

    expect(res.status).toBe(200)
    const arg = h.send.mock.calls[0]![0]
    expect(arg.invoicePdf).toBeNull()
    expect(arg.invoiceUrl).toBe(INVOICE_URL)
    expect(h.logWarn).toHaveBeenCalledWith(
      expect.stringContaining('invoice PDF not attached for order_1: Object not found; sending the download link instead'),
      undefined,
      { orderId: 'order_1', hasInvoiceUrl: true }
    )
  })

  it('still sends the email when there is neither a PDF nor a link', async () => {
    h.download.mockResolvedValue({ pdf: null, reason: 'Object not found' })

    const res = await POST(makeRequest({ orderId: 'order_1' }) as never)

    expect(res.status).toBe(200)
    const arg = h.send.mock.calls[0]![0]
    expect(arg.invoicePdf).toBeNull()
    expect(arg.invoiceUrl).toBeNull()
    expect(h.logWarn.mock.calls[0]![0]).toContain('no invoice link either')
  })

  it('returns 500 when the send fails', async () => {
    h.download.mockResolvedValue({ pdf: Buffer.from('%PDF') })
    h.send.mockRejectedValue(new Error('Brevo error: bad attachment'))

    const res = await POST(makeRequest({ orderId: 'order_1' }) as never)

    expect(res.status).toBe(500)
    expect(h.logError).toHaveBeenCalled()
  })

  describe('booking link and portal invite (J-07, H-13)', () => {
    const sessionOrder = {
      ...medusaOrder,
      display_id: 431,
      customer: { first_name: 'Johan', last_name: 'QA Test', email: 'johan+limit1023@aiautomations.co.za' },
      items: [
        { id: 'b1', title: 'A Book', quantity: 1, unit_price: 100, variant: { title: 'Paperback', product: { title: 'A Book', handle: 'a-book', categories: [{ handle: 'books' }] } } },
        {
          id: 's1',
          title: 'Package of 04 (60 min online)',
          product_title: 'Private Session',
          quantity: 1,
          unit_price: 0,
          variant: { title: 'Package of 04 (60 min online)', product: { title: 'Private Session', handle: 'private-session', categories: [{ handle: 'private-sessions' }] } },
        },
      ],
    }

    beforeEach(() => {
      h.download.mockResolvedValue({ pdf: null, reason: 'none' })
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ order: sessionOrder }), { status: 200 })))
    })

    it('replaces the Cal.com page with the per-order link, issued for the session line', async () => {
      h.gate.mockResolvedValue('http://site/book/' + 'a'.repeat(43))
      await POST(makeRequest({ orderId: 'order_1', productType: 'session', calBookingUrl: 'http://cal/suzanneravenall/session-60' }) as never)
      expect(h.gate).toHaveBeenCalledWith({
        orderId: 'order_1',
        displayId: 431,
        email: 'johan+limit1023@aiautomations.co.za',
        name: 'Johan QA Test',
        line: { productTitle: 'Private Session', productHandle: 'private-session', variantTitle: 'Package of 04 (60 min online)', quantity: 1 },
      })
      expect(h.send.mock.calls[0]![0].order.calBookingUrl).toBe('http://site/book/' + 'a'.repeat(43))
    })

    it('keeps the Cal.com page when the link cannot be issued', async () => {
      await POST(makeRequest({ orderId: 'order_1', productType: 'session', calBookingUrl: 'http://cal/suzanneravenall/session-60' }) as never)
      expect(h.send.mock.calls[0]![0].order.calBookingUrl).toBe('http://cal/suzanneravenall/session-60')
    })

    describe('in-person sessions (27 Nov 2026)', () => {
      const line = (id: string, variant: string) => ({
        id,
        title: variant,
        product_title: 'Rapid Repatterning Session',
        quantity: 1,
        unit_price: 0,
        variant: { title: variant, product: { title: 'Rapid Repatterning Session', handle: 'rapid-repatterning-session', categories: [{ handle: 'private-sessions' }] } },
      })
      const stubOrder = (items: unknown[]) =>
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ order: { ...sessionOrder, items } }), { status: 200 })))

      it('passes inPersonArranged through to the mail', async () => {
        await POST(makeRequest({ orderId: 'order_1', productType: 'session', calBookingUrl: 'http://cal/x/session-60', inPersonArranged: true }) as never)
        expect(h.send.mock.calls[0]![0].order.inPersonArranged).toBe(true)
      })

      it('ignores a flag that is not boolean true', async () => {
        await POST(makeRequest({ orderId: 'order_1', productType: 'other', inPersonArranged: 'yes' }) as never)
        expect(h.send.mock.calls[0]![0].order).not.toHaveProperty('inPersonArranged')
      })

      it('does not re-add a booking link for an all in-person order, even when a gate link could be issued', async () => {
        stubOrder([line('s1', '90 min in-person')])
        h.gate.mockResolvedValue('http://site/book/' + 'a'.repeat(43))
        await POST(makeRequest({ orderId: 'order_1', productType: 'session', calBookingUrl: 'http://cal/x/session-90', inPersonArranged: true }) as never)
        expect(h.gate).not.toHaveBeenCalled()
        const order = h.send.mock.calls[0]![0].order
        expect(order.calBookingUrl).toBeNull()
        expect(order.inPersonArranged).toBe(true)
      })

      it('mixed: the gate link is issued for the first online line, not the in-person one', async () => {
        stubOrder([line('s1', '90 min in-person'), line('s2', '45 min online')])
        h.gate.mockResolvedValue('http://site/book/' + 'b'.repeat(43))
        await POST(makeRequest({ orderId: 'order_1', productType: 'session', calBookingUrl: 'http://cal/x/session-45', inPersonArranged: true }) as never)
        expect(h.gate.mock.calls[0]![0].line.variantTitle).toBe('45 min online')
        const order = h.send.mock.calls[0]![0].order
        expect(order.calBookingUrl).toBe('http://site/book/' + 'b'.repeat(43))
        expect(order.inPersonArranged).toBe(true)
      })
    })

    it('issues no link for an order that is not a session order', async () => {
      await POST(makeRequest({ orderId: 'order_1', productType: 'other' }) as never)
      expect(h.gate).not.toHaveBeenCalled()
    })

    it('adds the signup invite for a buyer without an account', async () => {
      await POST(makeRequest({ orderId: 'order_1' }) as never)
      expect(h.invite).toHaveBeenCalledWith('johan+limit1023@aiautomations.co.za')
      expect(h.send.mock.calls[0]![0].order.portalInvite).toEqual({ kind: 'signup', url: 'http://site/portal/signup?email=alice%40example.com' })
    })

    it('adds the login link for a buyer who has an account', async () => {
      h.invite.mockResolvedValue({ kind: 'login', url: 'http://site/portal/login?email=x' })
      await POST(makeRequest({ orderId: 'order_1' }) as never)
      expect(h.send.mock.calls[0]![0].order.portalInvite).toMatchObject({ kind: 'login' })
    })
  })
})
