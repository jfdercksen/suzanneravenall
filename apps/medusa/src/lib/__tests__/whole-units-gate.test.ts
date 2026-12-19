import { describe, expect, it, vi } from 'vitest'
import { assertWholeUnitsShop, readWholeUnitsSince, wholeUnitsCompleteGate } from '../whole-units-gate'

const SINCE = '2026-12-20T06:00:00.000Z'

function scope(opts: { metadata?: Record<string, unknown> | null; cart?: { created_at?: string | null } | null; fail?: boolean }) {
  const graph = vi.fn(async (input: { entity: string }) => {
    if (opts.fail) throw new Error('db down')
    if (input.entity === 'store') return { data: [{ id: 'store_1', metadata: opts.metadata ?? null }] }
    return { data: opts.cart === null ? [] : [{ id: 'cart_1', ...(opts.cart ?? {}) }] }
  })
  return { resolve: <T,>() => ({ graph }) as unknown as T, graph }
}

function response() {
  const out: { code?: number; body?: unknown } = {}
  const res = {
    status(code: number) {
      out.code = code
      return { json: (body: unknown) => void (out.body = body) }
    },
  }
  return { res, out }
}

describe('readWholeUnitsSince', () => {
  it('reads the marker, or null when the shop is not converted', async () => {
    expect(await readWholeUnitsSince(scope({ metadata: { whole_units_since: SINCE } }))).toBe(Date.parse(SINCE))
    expect(await readWholeUnitsSince(scope({ metadata: {} }))).toBeNull()
  })
})

describe('assertWholeUnitsShop', () => {
  it('lets a converted shop through and stops a shop still in cents', async () => {
    await expect(assertWholeUnitsShop(scope({ metadata: { whole_units_since: SINCE } }), 'x')).resolves.toBeUndefined()
    await expect(assertWholeUnitsShop(scope({ metadata: {} }), 'shop-changes')).rejects.toThrow(/shop-changes: this shop's prices are still in cents/)
  })
})

describe('wholeUnitsCompleteGate', () => {
  it('lets a cart made after the conversion complete', async () => {
    const next = vi.fn()
    const { res, out } = response()
    await wholeUnitsCompleteGate({ params: { id: 'cart_1' }, scope: scope({ metadata: { whole_units_since: SINCE }, cart: { created_at: '2026-12-20T07:00:00Z' } }) }, res, next)
    expect(next).toHaveBeenCalledWith()
    expect(out.code).toBeUndefined()
  })

  it('refuses a cart made before the conversion', async () => {
    const next = vi.fn()
    const { res, out } = response()
    await wholeUnitsCompleteGate({ params: { id: 'cart_1' }, scope: scope({ metadata: { whole_units_since: SINCE }, cart: { created_at: '2026-12-19T07:00:00Z' } }) }, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(out.code).toBe(409)
  })

  it('refuses every cart while the shop is not converted', async () => {
    const next = vi.fn()
    const { res, out } = response()
    await wholeUnitsCompleteGate({ params: { id: 'cart_1' }, scope: scope({ metadata: {}, cart: { created_at: '2027-01-01T00:00:00Z' } }) }, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(out.code).toBe(409)
  })

  it('leaves an unknown cart to Medusa', async () => {
    const next = vi.fn()
    const { res } = response()
    await wholeUnitsCompleteGate({ params: { id: 'cart_x' }, scope: scope({ metadata: {}, cart: null }) }, res, next)
    expect(next).toHaveBeenCalledWith()
  })

  describe('a voucher that leaves a total below the cent (order #1003)', () => {
    const AFTER = '2026-12-20T07:00:00Z'
    async function gate(cart: Record<string, unknown>) {
      const next = vi.fn()
      const { res, out } = response()
      await wholeUnitsCompleteGate(
        { params: { id: 'cart_1' }, scope: scope({ metadata: { whole_units_since: SINCE }, cart: { created_at: AFTER, ...cart } as { created_at: string } }) },
        res,
        next,
      )
      return { next, out }
    }
    const line = (unit_price: number, off: number | null, quantity = 1) => ({
      unit_price,
      quantity,
      adjustments: off === null ? [] : [{ amount: off }],
    })

    it('refuses 15 percent on 17.50 (total 14.875)', async () => {
      const { next, out } = await gate({ items: [line(17.5, 2.625)] })
      expect(next).not.toHaveBeenCalled()
      expect(out.code).toBe(409)
      expect(out.body).toMatchObject({ message: 'This code cannot be used on this item. Please contact us and we will help.' })
    })

    it('refuses 10 percent on 17.95 (total 16.155)', async () => {
      const { next, out } = await gate({ items: [line(17.95, 1.795)] })
      expect(next).not.toHaveBeenCalled()
      expect(out.code).toBe(409)
    })

    it('allows 100 percent on 17.50 (total 0)', async () => {
      const { next, out } = await gate({ items: [line(17.5, 17.5)] })
      expect(next).toHaveBeenCalledWith()
      expect(out.code).toBeUndefined()
    })

    it('allows 25 percent on a whole-dollar price (110 less 27.50)', async () => {
      const { next } = await gate({ items: [line(110, 27.5)] })
      expect(next).toHaveBeenCalledWith()
    })

    it('allows a rand order with a percentage voucher (two lines, 25 percent)', async () => {
      const { next } = await gate({ items: [line(2770, 692.5), line(350, 87.5, 2)] })
      expect(next).toHaveBeenCalledWith()
    })

    it('allows a cart with no voucher and reads Medusa amount objects', async () => {
      const { next } = await gate({ items: [{ unit_price: { value: '17.5' }, quantity: 1, adjustments: null }], shipping_methods: [] })
      expect(next).toHaveBeenCalledWith()
    })
  })

  it('fails closed when the check cannot run', async () => {
    const next = vi.fn()
    const { res, out } = response()
    await wholeUnitsCompleteGate({ params: { id: 'cart_1' }, scope: scope({ fail: true }) }, res, next)
    expect(next).not.toHaveBeenCalled()
    expect(out.code).toBe(503)
  })
})
