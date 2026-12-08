import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => {
  const inserts: Array<{ table: string; row: unknown; opts?: unknown }> = []
  const state = { insertError: null as null | { message: string }, upsertError: null as null | { message: string } }
  const client = {
    from: (table: string) => ({
      insert: async (row: unknown) => {
        inserts.push({ table, row })
        return { error: state.insertError }
      },
      upsert: async (row: unknown, opts: unknown) => {
        inserts.push({ table, row, opts })
        return { error: state.upsertError }
      },
    }),
  }
  return { access: vi.fn(), inserts, state, client }
})
vi.mock('@/lib/staff/current', () => ({ currentStaffAccess: h.access }))
vi.mock('@/lib/quiz/subscriber', () => ({ getServiceRoleClient: () => h.client }))
vi.mock('@/lib/log', () => ({ logError: vi.fn() }))

import { POST } from './route'

const viewer = { id: '3', email: 'team@example.com', name: 'Team', role: 'staff' }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date())

function req(fields: Array<[string, string]>, origin: string | null = 'http://localhost') {
  return new Request('http://localhost/api/staff/consent-withdrawals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(origin ? { origin } : {}) },
    body: new URLSearchParams(fields),
  })
}
const optOut = (channels: string[]): Array<[string, string]> => [
  ['email', 'Thandi@Example.com'],
  ['client_name', 'Thandi'],
  ['kind', 'marketing_opt_out'],
  ...channels.map((c): [string, string] => ['channels', c]),
  ['received_on', today],
  ['received_via', 'whatsapp'],
]

describe('POST /api/staff/consent-withdrawals', () => {
  beforeEach(() => {
    h.inserts.length = 0
    h.state.insertError = null
    h.state.upsertError = null
    h.access.mockResolvedValue({ status: 'allowed', viewer })
  })

  it('refuses a post from another site or with no Origin', async () => {
    expect((await POST(req(optOut(['sms']), 'https://evil.example'))).status).toBe(403)
    expect((await POST(req(optOut(['sms']), null))).status).toBe(403)
    expect(h.inserts).toHaveLength(0)
  })

  it('refuses anyone without the Staff role', async () => {
    h.access.mockResolvedValue({ status: 'forbidden', viewer })
    expect((await POST(req(optOut(['sms'])))).status).toBe(401)
    h.access.mockResolvedValue({ status: 'signed-out' })
    expect((await POST(req(optOut(['sms'])))).status).toBe(401)
    expect(h.inserts).toHaveLength(0)
  })

  it('logs a WhatsApp and SMS opt-out without touching the email list', async () => {
    const res = await POST(req(optOut(['whatsapp', 'sms'])))
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toContain('/staff/consent?done=logged')
    expect(h.inserts).toHaveLength(1)
    expect(h.inserts[0]).toMatchObject({
      table: 'consent_withdrawals',
      row: { email: 'thandi@example.com', kind: 'marketing_opt_out', channels: ['whatsapp', 'sms'], received_via: 'whatsapp', logged_by_email: 'team@example.com' },
    })
  })

  it('stops marketing email at once for an email opt-out, keeping an earlier link unsubscribe as it is', async () => {
    await POST(req(optOut(['email'])))
    expect(h.inserts[1]).toEqual({ table: 'email_unsubscribes', row: { email: 'thandi@example.com', source: 'staff' }, opts: { onConflict: 'email', ignoreDuplicates: true } })
  })

  it('stops marketing email for a withdrawal and stores no channels', async () => {
    const fields: Array<[string, string]> = [['email', 'a@b.co'], ['kind', 'withdrawal'], ['channels', 'sms'], ['received_on', today], ['received_via', 'email']]
    await POST(req(fields))
    expect(h.inserts[0]).toMatchObject({ table: 'consent_withdrawals', row: { kind: 'withdrawal', channels: [] } })
    expect(h.inserts[1]?.table).toBe('email_unsubscribes')
  })

  it('sends the team back with a reason when the form is wrong', async () => {
    expect((await POST(req(optOut([])))).headers.get('location')).toContain('done=invalid')
    const future: Array<[string, string]> = optOut(['sms']).map(([k, v]) => [k, k === 'received_on' ? '2099-01-01' : v])
    expect((await POST(req(future))).headers.get('location')).toContain('done=invalid-date')
    expect(h.inserts).toHaveLength(0)
  })

  it('says so when the log is saved but the email stop fails', async () => {
    h.state.upsertError = { message: 'down' }
    expect((await POST(req(optOut(['email'])))).headers.get('location')).toContain('done=logged-email-failed')
  })

  it('reports an error and stops when the log cannot be saved', async () => {
    h.state.insertError = { message: 'down' }
    expect((await POST(req(optOut(['email'])))).headers.get('location')).toContain('done=error')
    expect(h.inserts).toHaveLength(1)
  })
})
