import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ orders: vi.fn(), log: vi.fn() }))
vi.mock('@/lib/medusa/admin-client', () => ({ medusaAdminFetch: h.orders }))
vi.mock('@/lib/log', () => ({ logError: h.log }))
vi.mock('@/app/explore/quizzes', () => ({ quizBySlug: () => undefined }))

import { loadRegister, safeDbError } from './register-sources'

type Table = { rows: unknown[]; count?: number | null; error?: { code: string; message: string; details?: string } }

function client(tables: Record<string, Table>, users: unknown[] = []) {
  return {
    from: (table: string) => {
      const t = tables[table] ?? { rows: [], count: 0 }
      let range: [number, number] = [0, 999]
      const q = {
        select: () => q,
        order: () => q,
        eq: () => q,
        range: (a: number, b: number) => {
          range = [a, b]
          return q
        },
        then: (resolve: (v: unknown) => void) =>
          resolve({ data: t.error ? null : t.rows.slice(range[0], range[1] + 1), error: t.error ?? null, count: t.count === undefined ? t.rows.length : t.count }),
      }
      return q
    },
    auth: { admin: { listUsers: async () => ({ data: { users }, error: null }) } },
  } as never
}

const ordersResponse = (orders: unknown[], count = orders.length) => new Response(JSON.stringify({ orders, count }), { status: 200 })

describe('loadRegister', () => {
  beforeEach(() => {
    h.orders.mockReset()
    h.log.mockReset()
    h.orders.mockResolvedValue(ordersResponse([{ id: 'o1', email: 'a@b.co', metadata: { terms_accepted_at: '2026-12-01T08:00:00Z' } }]))
  })

  it('reads every source and keeps the withdrawals for the page', async () => {
    const w = { id: 'w1', email: 'a@b.co', kind: 'withdrawal', received_at: '2026-12-02T10:00:00Z', received_via: 'phone', created_at: '2026-12-02T10:00:00Z' }
    const load = await loadRegister(client({ consent_withdrawals: { rows: [w] } }))
    expect(load.failed).toEqual([])
    expect(load.rows.map((r) => r.event).sort()).toEqual(['Consent recorded', 'Withdrawal of consent'])
    expect(load.withdrawals).toHaveLength(1)
  })

  it('names a source as failed when it reads fewer rows than its total', async () => {
    const load = await loadRegister(client({ leads: { rows: [], count: 3 } }))
    expect(load.failed).toEqual(['forms'])
  })

  it('names orders as failed when Medusa answers fewer orders than its count, or refuses', async () => {
    h.orders.mockResolvedValueOnce(ordersResponse([{ id: 'o1', metadata: {} }], 2))
    expect((await loadRegister(client({}))).failed).toEqual(['orders'])
    h.orders.mockResolvedValueOnce(new Response('{}', { status: 500 }))
    expect((await loadRegister(client({}))).failed).toEqual(['orders'])
  })

  it('logs why a source failed without the row details a database error can quote', async () => {
    const load = await loadRegister(client({ leads: { rows: [], error: { code: '23514', message: 'check failed', details: 'Failing row contains (thandi@example.com)' } } }))
    expect(load.failed).toEqual(['forms'])
    const logged = JSON.stringify(h.log.mock.calls)
    expect(logged).toContain('23514')
    expect(logged).not.toContain('thandi@example.com')
  })
})

describe('safeDbError', () => {
  it('keeps the code and message only', () => {
    expect(safeDbError({ code: '42P01', message: 'missing' })).toBe('42P01: missing')
    expect(safeDbError(null)).toBe('unknown')
  })
})
