import { describe, expect, it, vi } from 'vitest'
import { brevoEmailAdapter, parseAddress, toAddresses, type BrevoEnv } from './brevoEmail'

const ENV = { BREVO_API_KEY: 'test-key', EMAIL_FROM_ADDRESS: 'Dr Suzanne Ravenall <hello@suzanneravenall.com>' }

function okFetch() {
  return vi.fn(async () => new Response(JSON.stringify({ messageId: '<m1@brevo>' }), { status: 201 }))
}

function adapter(env: BrevoEnv = ENV, fetchImpl: typeof fetch = okFetch(), logger = { error: vi.fn() }) {
  return brevoEmailAdapter(env, fetchImpl)({ payload: { logger } as never })
}

describe('parseAddress and toAddresses', () => {
  it('reads "Name <address>", a quoted name and a bare address', () => {
    expect(parseAddress('Dr Suzanne Ravenall <hello@x.co>')).toEqual({ name: 'Dr Suzanne Ravenall', email: 'hello@x.co' })
    expect(parseAddress('"Team" <t@x.co>')).toEqual({ name: 'Team', email: 't@x.co' })
    expect(parseAddress(' a@x.co ')).toEqual({ email: 'a@x.co' })
  })

  it('accepts the shapes Payload and nodemailer use for recipients', () => {
    expect(toAddresses('a@x.co, B <b@x.co>')).toEqual([{ email: 'a@x.co' }, { name: 'B', email: 'b@x.co' }])
    expect(toAddresses([{ name: 'C', address: 'c@x.co' }, 'd@x.co'])).toEqual([{ name: 'C', email: 'c@x.co' }, { email: 'd@x.co' }])
    expect(toAddresses(undefined)).toEqual([])
    expect(toAddresses({ address: '' })).toEqual([])
  })
})

describe('brevoEmailAdapter', () => {
  it('takes its default sender from EMAIL_FROM_ADDRESS', () => {
    const a = adapter()
    expect(a.defaultFromAddress).toBe('hello@suzanneravenall.com')
    expect(a.defaultFromName).toBe('Dr Suzanne Ravenall')
  })

  it("sends Payload's reset mail to Brevo with the key, sender, recipient and html", async () => {
    const fetchImpl = okFetch()
    const a = adapter(ENV, fetchImpl)
    const id = await a.sendEmail({ from: '"Dr Suzanne Ravenall" <hello@suzanneravenall.com>', to: 'support@ravenallinstitute.com', subject: 'Set your password', html: '<p>x</p>' })
    expect(id).toBe('<m1@brevo>')
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.brevo.com/v3/smtp/email')
    expect((init.headers as Record<string, string>)['api-key']).toBe('test-key')
    expect(JSON.parse(String(init.body))).toEqual({
      sender: { name: 'Dr Suzanne Ravenall', email: 'hello@suzanneravenall.com' },
      to: [{ email: 'support@ravenallinstitute.com' }],
      subject: 'Set your password',
      htmlContent: '<p>x</p>',
    })
  })

  it('warns at start-up when the key is missing, and logs instead of sending', async () => {
    const fetchImpl = okFetch()
    const logger = { error: vi.fn() }
    const a = adapter({ EMAIL_FROM_ADDRESS: ENV.EMAIL_FROM_ADDRESS }, fetchImpl, logger)
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('BREVO_API_KEY is not set'))
    await expect(a.sendEmail({ to: 'a@x.co', html: 'x' })).resolves.toBe('')
    expect(logger.error).toHaveBeenLastCalledWith(expect.stringContaining('BREVO_API_KEY is not configured'))
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('never rejects, so a failed send cannot reveal which addresses have a login; every failure is logged', async () => {
    const logger = { error: vi.fn() }
    const refusing = vi.fn(async () => new Response(JSON.stringify({ code: 'unauthorized', message: 'Key not found' }), { status: 401 }))
    await expect(adapter(ENV, refusing, logger).sendEmail({ to: 'a@x.co', html: 'x' })).resolves.toBe('')
    expect(logger.error).toHaveBeenCalledWith('[cms email] not sent: Brevo error: unauthorized: Key not found')
    await expect(adapter(ENV, okFetch(), logger).sendEmail({ html: 'x' })).resolves.toBe('')
    expect(logger.error).toHaveBeenLastCalledWith(expect.stringContaining('recipient'))
    await expect(adapter(ENV, okFetch(), logger).sendEmail({ to: 'a@x.co' })).resolves.toBe('')
    expect(logger.error).toHaveBeenLastCalledWith(expect.stringContaining('content'))
  })
})
