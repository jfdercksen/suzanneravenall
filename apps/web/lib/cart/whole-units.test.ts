import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/log', () => ({ logError: vi.fn(), logWarn: vi.fn() }))

import { logError } from '@/lib/log'
import {
  checkoutRefusal,
  paidCartPredatesWholeUnits,
  readShopStatus,
  resetShopStatusCache,
  SHOP_UPDATING_MESSAGE,
  STALE_CART_MESSAGE,
} from './whole-units'

const SINCE = '2026-12-20T06:00:00.000Z'

function answer(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

beforeEach(() => {
  resetShopStatusCache()
  vi.mocked(logError).mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('checkoutRefusal', () => {
  it('lets a cart made after the conversion through', async () => {
    const fetchMock = answer({ whole_units_since: SINCE })
    vi.stubGlobal('fetch', fetchMock)
    expect(await checkoutRefusal({ id: 'cart_1', created_at: '2026-12-20T06:00:00Z' })).toBeNull()
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/\/store\/shop-status$/)
  })

  it('refuses a cart made before the conversion as stale', async () => {
    vi.stubGlobal('fetch', answer({ whole_units_since: SINCE }))
    expect(await checkoutRefusal({ created_at: '2026-12-20T05:59:59Z' })).toEqual({
      status: 409,
      body: { error: STALE_CART_MESSAGE, staleCart: true },
    })
  })

  it('refuses a cart without a creation time once converted', async () => {
    vi.stubGlobal('fetch', answer({ whole_units_since: SINCE }))
    expect((await checkoutRefusal({}))?.status).toBe(409)
  })

  it('keeps checkout closed while the shop is not converted', async () => {
    vi.stubGlobal('fetch', answer({ whole_units_since: null }))
    expect(await checkoutRefusal({ created_at: '2027-01-01T00:00:00Z' })).toEqual({
      status: 503,
      body: { error: SHOP_UPDATING_MESSAGE, shopClosed: true },
    })
  })

  it('keeps checkout closed when the marker is unreadable', async () => {
    vi.stubGlobal('fetch', answer({ whole_units_since: 'soon' }))
    expect((await checkoutRefusal({ created_at: '2027-01-01T00:00:00Z' }))?.status).toBe(503)
  })

  it('fails closed, and logs, when the status cannot be read', async () => {
    vi.stubGlobal('fetch', answer({ message: 'boom' }, 500))
    expect((await checkoutRefusal({ id: 'cart_1', created_at: '2027-01-01T00:00:00Z' }))?.body.shopClosed).toBe(true)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network') }))
    expect((await checkoutRefusal({ created_at: '2027-01-01T00:00:00Z' }))?.status).toBe(503)
    expect(logError).toHaveBeenCalledTimes(2)
  })
})

describe('readShopStatus cache', () => {
  it('caches a converted shop for a minute but never caches "not converted"', async () => {
    const closed = answer({ whole_units_since: null })
    vi.stubGlobal('fetch', closed)
    await readShopStatus(1_000)
    await readShopStatus(1_001)
    expect(closed).toHaveBeenCalledTimes(2)

    const open = answer({ whole_units_since: SINCE })
    vi.stubGlobal('fetch', open)
    expect(await readShopStatus(2_000)).toEqual({ ok: true, since: Date.parse(SINCE) })
    expect(await readShopStatus(61_999)).toEqual({ ok: true, since: Date.parse(SINCE) })
    expect(open).toHaveBeenCalledTimes(1)
    await readShopStatus(62_001)
    expect(open).toHaveBeenCalledTimes(2)
  })
})

describe('paidCartPredatesWholeUnits', () => {
  it('is true for a cents cart, false for a new one, null when unreadable', async () => {
    vi.stubGlobal('fetch', answer({ whole_units_since: SINCE }))
    expect(await paidCartPredatesWholeUnits({ created_at: '2026-12-19T10:00:00Z' })).toBe(true)
    expect(await paidCartPredatesWholeUnits({ created_at: '2026-12-21T10:00:00Z' })).toBe(false)
    resetShopStatusCache()
    vi.stubGlobal('fetch', answer({}, 502))
    expect(await paidCartPredatesWholeUnits({ created_at: '2026-12-21T10:00:00Z' })).toBeNull()
  })
})
