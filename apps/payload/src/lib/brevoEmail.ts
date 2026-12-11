import type { EmailAdapter, SendEmailOptions } from 'payload'

/**
 * The CMS's email adapter: Brevo's transactional API over plain fetch, the
 * same provider and env names as the website's sender (apps/web/lib/email/send.ts).
 * Until 11 Dec 2026 the CMS had no adapter, so "Forgot password" mailed
 * nothing and staff could not set their own password.
 *
 * The key is read at send time: a CMS started without it still runs, and the
 * first send fails loudly instead of being dropped.
 */

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email'
const FALLBACK_FROM = 'Dr Suzanne Ravenall <hello@suzanneravenall.com>'

export type MailAddress = { email: string; name?: string }

/** "Name <address>" or a bare address -> { name, email }. */
export function parseAddress(value: string): MailAddress {
  const match = value.trim().match(/^(.*?)\s*<([^<>]+)>$/)
  if (!match) return { email: value.trim() }
  const [, rawName = '', address = ''] = match
  const name = rawName.replace(/^"|"$/g, '').trim()
  return name ? { name, email: address.trim() } : { email: address.trim() }
}

/** Nodemailer-style recipients (string, "a, b", { name, address } or a list) -> Brevo's list. */
export function toAddresses(value: unknown): MailAddress[] {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(toAddresses)
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map(parseAddress)
  }
  if (typeof value === 'object' && 'address' in value) {
    const { address, name } = value as { address?: unknown; name?: unknown }
    if (typeof address !== 'string' || !address) return []
    return typeof name === 'string' && name ? [{ name, email: address }] : [{ email: address }]
  }
  return []
}

function asText(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** Reads BREVO_API_KEY and EMAIL_FROM_ADDRESS; process.env by default. */
export type BrevoEnv = Record<string, string | undefined>

export function brevoEmailAdapter(
  env: BrevoEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): EmailAdapter<string> {
  const sender = parseAddress(env.EMAIL_FROM_ADDRESS || FALLBACK_FROM)

  return ({ payload }) => {
    const logger = payload?.logger ?? console
    if (!env.BREVO_API_KEY) logger.error('[cms email] BREVO_API_KEY is not set: password reset mails will NOT be sent')
    return {
    name: 'brevo',
    defaultFromAddress: sender.email,
    defaultFromName: sender.name ?? 'Dr Suzanne Ravenall',
    /**
     * Never rejects. The only CMS mail is "Forgot password", which Payload
     * answers silently for unknown addresses; an error only for known ones
     * would tell a stranger who has a login. Failures are logged loudly instead
     * and the message id comes back as ''.
     */
    sendEmail: async (message: SendEmailOptions) => {
      try {
        return await send(message)
      } catch (error) {
        logger.error(`[cms email] not sent: ${error instanceof Error ? error.message : String(error)}`)
        return ''
      }
    },
    }
  }

  async function send(message: SendEmailOptions): Promise<string> {
      const apiKey = env.BREVO_API_KEY
      if (!apiKey) throw new Error('BREVO_API_KEY is not configured for the CMS')

      const to = toAddresses(message.to)
      if (to.length === 0) throw new Error('Email has no recipient')
      const html = asText(message.html)
      const text = asText(message.text)
      if (!html && !text) throw new Error('Email needs html or text content')

      const from = toAddresses(message.from)[0] ?? sender
      const body: Record<string, unknown> = {
        sender: from,
        to,
        subject: asText(message.subject) ?? '(no subject)',
      }
      if (html) body.htmlContent = html
      if (text) body.textContent = text
      const replyTo = toAddresses(message.replyTo)[0]
      if (replyTo) body.replyTo = replyTo

      const res = await fetchImpl(BREVO_ENDPOINT, {
        method: 'POST',
        headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      })
      const answer = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string; code?: string }
      if (!res.ok) {
        const detail = answer.message ? `${answer.code ? `${answer.code}: ` : ''}${answer.message}` : `HTTP ${res.status}`
        throw new Error(`Brevo error: ${detail}`)
      }
      if (!answer.messageId) throw new Error('Brevo returned no message id')
      return answer.messageId
  }
}
