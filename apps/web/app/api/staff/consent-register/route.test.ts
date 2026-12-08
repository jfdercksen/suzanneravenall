import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => {
  const logged: unknown[] = []
  const state = { logError: null as null | { message: string } }
  const client = {
    from: (_table: string) => ({
      insert: async (row: unknown) => {
        logged.push(row)
        return { error: state.logError }
      },
    }),
  }
  return { access: vi.fn(), load: vi.fn(), logged, state, client }
})
vi.mock('@/lib/staff/current', () => ({ currentStaffAccess: h.access }))
vi.mock('@/lib/quiz/subscriber', () => ({ getServiceRoleClient: () => h.client }))
vi.mock('@/lib/consent/register-sources', () => ({ loadRegister: h.load, safeDbError: () => 'x: down' }))
vi.mock('@/lib/log', () => ({ logError: vi.fn() }))

import { GET } from './route'
import { orderRows, unsubscribeRows } from '@/lib/consent/register'

const viewer = { id: '3', email: 'team@example.com', name: 'Team', role: 'staff' }
const rows = [
  ...orderRows({ id: 'o1', display_id: 9, email: 'ann@x.co', metadata: { terms_accepted_at: '2026-12-01T08:00:00Z', terms_version: 'terms-2026-11-25' } }),
  ...unsubscribeRows({ email: 'bob@y.co', created_at: '2026-12-03T08:00:00Z' }),
]

describe('GET /api/staff/consent-register', () => {
  beforeEach(() => {
    h.logged.length = 0
    h.state.logError = null
    h.access.mockResolvedValue({ status: 'allowed', viewer })
    h.load.mockResolvedValue({ rows, failed: [] })
  })

  it('refuses anyone without the Staff role, and logs nothing', async () => {
    h.access.mockResolvedValue({ status: 'forbidden', viewer })
    expect((await GET(new Request('http://localhost/api/staff/consent-register'))).status).toBe(401)
    expect(h.load).not.toHaveBeenCalled()
    expect(h.logged).toHaveLength(0)
  })

  it('logs the download, then sends the whole register as a CSV attachment', async () => {
    const res = await GET(new Request('http://localhost/api/staff/consent-register'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/csv')
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="consent-register-\d{4}-\d{2}-\d{2}\.csv"$/)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = await res.text()
    expect(body).toContain('ann@x.co')
    expect(body).toContain('bob@y.co')
    expect(h.logged).toEqual([{ viewer_id: '3', viewer_email: 'team@example.com', viewer_role: 'staff', search: '', row_count: 2 }])
  })

  it('filters by the search and logs it', async () => {
    const res = await GET(new Request('http://localhost/api/staff/consent-register?q=Bob'))
    const body = await res.text()
    expect(body).toContain('bob@y.co')
    expect(body).not.toContain('ann@x.co')
    expect(res.headers.get('content-disposition')).toContain('-filtered.csv')
    expect(h.logged[0]).toMatchObject({ search: '(filtered)', row_count: 1 })
  })

  it('sends nothing when the download cannot be logged', async () => {
    h.state.logError = { message: 'down' }
    const res = await GET(new Request('http://localhost/api/staff/consent-register'))
    expect(res.status).toBe(503)
    expect(await res.text()).not.toContain('ann@x.co')
  })

  it('sends nothing, and logs nothing, when a source could not be read', async () => {
    h.load.mockResolvedValue({ rows, failed: ['orders'] })
    const res = await GET(new Request('http://localhost/api/staff/consent-register'))
    expect(res.status).toBe(503)
    expect(h.logged).toHaveLength(0)
  })

  it('refuses an overlong search', async () => {
    expect((await GET(new Request(`http://localhost/api/staff/consent-register?q=${'a'.repeat(201)}`))).status).toBe(422)
  })
})
