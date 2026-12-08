import { siteUrl } from '@/lib/email/site-url'

/** A staff form post must come from this site: its Origin is this site's address (KI138: pages use referrer same-origin). */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return false
  const allowed = new Set([new URL(request.url).origin, siteUrl()])
  return allowed.has(origin)
}
