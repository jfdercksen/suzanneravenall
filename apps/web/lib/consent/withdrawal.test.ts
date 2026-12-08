import { describe, expect, it } from 'vitest'
import { actionDueBy, receivedAt, withdrawalFormSchema } from './withdrawal'

const NOW = new Date('2026-12-08T09:00:00Z')

describe('withdrawalFormSchema', () => {
  const base = { email: ' Thandi@Example.com ', kind: 'marketing_opt_out', channels: ['email'], received_on: '2026-12-07', received_via: 'phone' }

  it('accepts an opt-out and lowercases the email', () => {
    const r = withdrawalFormSchema.safeParse(base)
    expect(r.success && r.data.email).toBe('thandi@example.com')
  })

  it('needs a channel for a marketing opt-out, but not for a withdrawal', () => {
    expect(withdrawalFormSchema.safeParse({ ...base, channels: [] }).success).toBe(false)
    expect(withdrawalFormSchema.safeParse({ ...base, kind: 'withdrawal', channels: [] }).success).toBe(true)
  })

  it('refuses a bad email, channel or way received', () => {
    expect(withdrawalFormSchema.safeParse({ ...base, email: 'nope' }).success).toBe(false)
    expect(withdrawalFormSchema.safeParse({ ...base, channels: ['fax'] }).success).toBe(false)
    expect(withdrawalFormSchema.safeParse({ ...base, received_via: 'pigeon' }).success).toBe(false)
  })
})

describe('receivedAt', () => {
  it('stores the day as midday Johannesburg time', () => {
    expect(receivedAt('2026-12-07', NOW)).toBe('2026-12-07T10:00:00.000Z')
  })

  it('refuses impossible, future and very old dates', () => {
    expect(receivedAt('2026-02-30', NOW)).toBeNull()
    expect(receivedAt('2026-12-10', NOW)).toBeNull()
    expect(receivedAt('2024-12-01', NOW)).toBeNull()
  })
})

describe('actionDueBy', () => {
  it('is 5 working days later, skipping the weekend', () => {
    // Received Thursday 3 Dec: Fri, Mon, Tue, Wed, Thu -> Thursday 10 Dec.
    expect(actionDueBy('2026-12-03T10:00:00Z').toISOString().slice(0, 10)).toBe('2026-12-10')
    // Received Saturday 5 Dec: Mon to Fri -> Friday 11 Dec.
    expect(actionDueBy('2026-12-05T10:00:00Z').toISOString().slice(0, 10)).toBe('2026-12-11')
  })
})
