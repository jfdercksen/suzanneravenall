import type { Metadata } from 'next'
import CheckoutContent from '@/components/checkout/CheckoutContent'
import { termsVersion } from '@/lib/consent/terms'
import { sessionTermsMode } from '@/lib/legal/session-terms'

export const metadata: Metadata = {
  title: 'Checkout',
  description: 'Complete your purchase securely.',
}

// Read per request: SESSION_TERMS_LIVE is a runtime setting and decides the Terms version.
export const dynamic = 'force-dynamic'

export default function CheckoutPage() {
  const version = termsVersion(sessionTermsMode(undefined) === 'live')
  return (
    <>
      {/* The design has no visible page heading; screen readers and crawlers
          still get one (site check M12). */}
      <h1 className="sr-only">Checkout</h1>
      <CheckoutContent termsVersion={version} />
    </>
  )
}
