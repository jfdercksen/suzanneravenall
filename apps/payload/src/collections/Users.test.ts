import { describe, expect, it, vi } from 'vitest'
import { Users } from './Users'

type User = { id: number; role: string }
const req = (user: User | null) => ({ req: { user } }) as never

const update = Users.access?.update as (args: never) => unknown
const roleField = Users.fields.find((f) => 'name' in f && f.name === 'role') as { access?: { update?: (args: never) => unknown } }

describe('Users access', () => {
  it('lets an admin update anyone', () => {
    expect(update(req({ id: 1, role: 'admin' }))).toBe(true)
  })

  it('lets staff and editors update only their own record (their password)', () => {
    expect(update(req({ id: 7, role: 'staff' }))).toEqual({ id: { equals: 7 } })
    expect(update(req({ id: 8, role: 'editor' }))).toEqual({ id: { equals: 8 } })
  })

  it('refuses a visitor who is not signed in', () => {
    expect(update(req(null))).toBe(false)
  })

  it('keeps the role admin-only, so nobody raises their own access', () => {
    expect(roleField.access?.update?.(req({ id: 7, role: 'staff' }))).toBe(false)
    expect(roleField.access?.update?.(req({ id: 1, role: 'admin' }))).toBe(true)
  })

  it('keeps the email address admin-only and lets non-admins read only their own record', () => {
    const emailField = Users.fields.find((f) => 'name' in f && f.name === 'email') as { access?: { update?: (args: never) => unknown } }
    expect(emailField.access?.update?.(req({ id: 7, role: 'staff' }))).toBe(false)
    expect(emailField.access?.update?.(req({ id: 1, role: 'admin' }))).toBe(true)
    const read = Users.access?.read as (args: never) => unknown
    expect(read(req({ id: 7, role: 'staff' }))).toEqual({ id: { equals: 7 } })
    expect(read(req({ id: 1, role: 'admin' }))).toBe(true)
  })

  it('never throws when PAYLOAD_URL is unusable (no oracle for which addresses have a login)', () => {
    const forgot = (Users.auth as { forgotPassword: { generateEmailHTML: (a: unknown) => string } }).forgotPassword
    const before = process.env.PAYLOAD_URL
    delete process.env.PAYLOAD_URL
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(forgot.generateEmailHTML({ token: 't1', user: { name: 'Carla' } })).toContain('ask the site administrator')
      expect(spy).toHaveBeenCalled()
    } finally {
      spy.mockRestore()
      if (before === undefined) delete process.env.PAYLOAD_URL
      else process.env.PAYLOAD_URL = before
    }
  })

  it('builds the reset mail with the /cms link', async () => {
    const forgot = (Users.auth as { forgotPassword: { generateEmailHTML: (a: unknown) => string } }).forgotPassword
    const before = process.env.PAYLOAD_URL
    process.env.PAYLOAD_URL = 'http://169.239.180.49/cms'
    try {
      expect(forgot.generateEmailHTML({ token: 't1', user: { name: 'Carla' } })).toContain('http://169.239.180.49/cms/admin/reset/t1')
    } finally {
      process.env.PAYLOAD_URL = before
    }
  })
})
