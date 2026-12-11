/**
 * The CMS "Forgot password" mail.
 *
 * Payload 3.83 builds the reset link from the ORIGIN of serverURL (formatAdminURL),
 * so with PAYLOAD_URL = https://host/cms its own link drops the /cms prefix and
 * lands on /admin/reset/..., which nginx sends to Medusa. We build the link
 * from PAYLOAD_URL itself, path included.
 */

const ADMIN_RESET_PATH = '/admin/reset/'

/** https://host/cms + token -> https://host/cms/admin/reset/<token>; null when PAYLOAD_URL is unusable. */
export function resetLink(payloadUrl: string | undefined, token: string): string | null {
  if (!payloadUrl || !token) return null
  let base: URL
  try {
    base = new URL(payloadUrl)
  } catch {
    return null
  }
  if (base.protocol !== 'https:' && base.protocol !== 'http:') return null
  const path = base.pathname.replace(/\/+$/, '')
  return `${base.origin}${path}${ADMIN_RESET_PATH}${encodeURIComponent(token)}`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export const RESET_SUBJECT = 'Set your password for the Suzanne Ravenall website'

/** The mail body; with no link (a misconfigured server) it asks them to contact the team. */
export function resetEmailHtml(link: string | null, name?: string | null): string {
  const greeting = name && name.trim() ? `Hello ${escapeHtml(name.trim())},` : 'Hello,'
  if (!link) {
    return [
      '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#0A0A0A">',
      `<p>${greeting}</p>`,
      '<p>Someone asked to reset the password for your login to the Suzanne Ravenall website team area, but the reset link could not be created. Please ask the site administrator to set your password.</p>',
      '</div>',
    ].join('')
  }
  const href = escapeHtml(link)
  return [
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#0A0A0A">',
    `<p>${greeting}</p>`,
    '<p>Someone asked to set or reset the password for your login to the Suzanne Ravenall website team area.</p>',
    `<p><a href="${href}" style="display:inline-block;padding:10px 18px;background:#171717;color:#FFFFFF;text-decoration:none">Choose your password</a></p>`,
    `<p>Or copy this address into your browser:<br>${href}</p>`,
    '<p>The link works once and expires after one hour. If you did not ask for this, ignore this email; your password stays as it is.</p>',
    '</div>',
  ].join('')
}
