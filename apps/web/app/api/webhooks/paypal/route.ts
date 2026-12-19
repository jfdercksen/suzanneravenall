/*
 * PayPal Webhook Handler
 *
 * Events handled:
 *   PAYMENT.CAPTURE.COMPLETED  → complete Medusa cart to create order, only when
 *                                the captured amount and currency equal the cart's
 *   PAYMENT.CAPTURE.DENIED     → log the failure (console + Sentry via lib/log)
 *
 * Sandbox test steps (run once PayPal sandbox credentials are set):
 *   1. Create a PayPal sandbox buyer account at developer.paypal.com
 *   2. Set PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID in infra/.env
 *   3. Set NODE_ENV=development or PAYPAL_SANDBOX=true to hit sandbox APIs
 *   4. Go to /checkout, select "Outside South Africa", fill in details, click Pay with PayPal
 *   5. Complete payment on PayPal sandbox with the buyer account
 *   6. Verify PayPal redirects to /checkout/confirmation?gateway=paypal&cartId=...&token=...
 *   7. Confirm page calls /api/checkout/paypal/capture and shows medusaOrderId
 *   8. Check VPS logs: docker logs infra-web-1 --tail 50 | grep PayPal
 *   9. Verify webhook fires: [PayPal Webhook] PAYMENT.CAPTURE.COMPLETED in logs
 */

import { NextRequest, NextResponse } from 'next/server'
import { logError, logWarn } from '@/lib/log'
import { compareCapture, loadCart, medusaBase, medusaHeaders, openCapturedSession } from '@/lib/paypal'
import { alertPaymentOnCentsCart, paidCartPredatesWholeUnits } from '@/lib/cart/whole-units'

interface PayPalWebhookHeaders {
  transmissionId: string
  transmissionTime: string
  certUrl: string
  transmissionSig: string
  authAlgo: string
}

// PayPal cert URLs must originate from PayPal's own infrastructure
function isTrustedCertUrl(certUrl: string, isSandbox: boolean): boolean {
  const trustedPrefixes = isSandbox
    ? ['https://api-m.sandbox.paypal.com/', 'https://api.sandbox.paypal.com/']
    : ['https://api-m.paypal.com/', 'https://api.paypal.com/']
  return trustedPrefixes.some((prefix) => certUrl.startsWith(prefix))
}

// Returns 'verified' | 'forged' | 'transient_error'
async function verifyWebhookSignature(
  headers: PayPalWebhookHeaders,
  rawBody: string,
  isSandbox: boolean
): Promise<'verified' | 'forged' | 'transient_error'> {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID ?? ''

  if (!webhookId) {
    // PAYPAL_SANDBOX=true bypass only for local dev where no real Medusa data exists.
    // Staging and production must always have PAYPAL_WEBHOOK_ID set.
    const localDevBypass = process.env.PAYPAL_SANDBOX === 'true' && process.env.NODE_ENV === 'development'
    if (localDevBypass) {
      console.warn('[PayPal Webhook] PAYPAL_WEBHOOK_ID not set — bypassing (local dev only)')
      return 'verified'
    }
    logError('[PayPal Webhook] PAYPAL_WEBHOOK_ID not set — rejecting webhook')
    return 'forged'
  }

  // Validate cert_url before forwarding — prevent SSRF via untrusted certificate origin
  if (!isTrustedCertUrl(headers.certUrl, isSandbox)) {
    logError('[PayPal Webhook] cert_url origin not trusted', undefined, { certUrl: headers.certUrl })
    return 'forged'
  }

  const clientId = process.env.PAYPAL_CLIENT_ID ?? ''
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET ?? ''

  if (!clientId || !clientSecret) {
    logError('[PayPal Webhook] Missing credentials for signature verification')
    return 'transient_error'
  }

  try {
    const apiBase = isSandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com'
    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')

    const tokenRes = await fetch(`${apiBase}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    })

    if (!tokenRes.ok) {
      logError('[PayPal Webhook] OAuth token fetch failed', undefined, { status: tokenRes.status })
      return 'transient_error'
    }

    const { access_token } = (await tokenRes.json()) as { access_token: string }

    const verifyRes = await fetch(`${apiBase}/v1/notifications/verify-webhook-signature`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        transmission_id: headers.transmissionId,
        transmission_time: headers.transmissionTime,
        cert_url: headers.certUrl,
        auth_algo: headers.authAlgo,
        transmission_sig: headers.transmissionSig,
        webhook_id: webhookId,
        webhook_event: JSON.parse(rawBody) as unknown,
      }),
    })

    if (!verifyRes.ok) {
      logError('[PayPal Webhook] Verify endpoint returned non-OK', undefined, { status: verifyRes.status })
      return 'transient_error'
    }

    const result = (await verifyRes.json()) as { verification_status: string }
    return result.verification_status === 'SUCCESS' ? 'verified' : 'forged'
  } catch (err) {
    logError('[PayPal Webhook] Signature verification error', err)
    return 'transient_error'
  }
}

async function completeCart(cartId: string): Promise<boolean> {
  try {
    const res = await fetch(`${medusaBase()}/store/carts/${encodeURIComponent(cartId)}/complete`, {
      method: 'POST',
      headers: medusaHeaders(),
    })

    if (res.ok) {
      const data = (await res.json()) as { type?: string; order?: { id: string } }
      if (data.type === 'order') {
        console.info('[PayPal Webhook] Cart completed → order created', {
          cartId,
          orderId: data.order?.id,
        })
        return true
      }
    }

    const errorText = await res.text().catch(() => '')
    console.warn('[PayPal Webhook] Cart complete returned non-OK', {
      cartId,
      status: res.status,
      body: errorText.slice(0, 200),
    })
    return false
  } catch (err) {
    logError('[PayPal Webhook] completeCart network error', err, { cartId })
    return false
  }
}

type ReconcileStatus = 'clear' | 'recovered' | 'pending' | 'alerted' | 'held'

/**
 * KI095: Medusa 2.14.1 can complete a cart into an order row without its
 * payment (#418). The capture event then finds the cart completed; Medusa's
 * reconcile hook checks the cart's payment reached its order and repairs it
 * once, or alerts staff (apps/medusa/src/automations/payment-reconcile.ts).
 * Null means the hook could not be reached or refused the call.
 */
async function reconcileCompletedCart(cartId: string): Promise<ReconcileStatus | null> {
  const secret = process.env.INTERNAL_WEBHOOK_SECRET || process.env.N8N_WEBHOOK_SECRET || ''
  if (!secret) {
    logError('[PayPal Webhook] INTERNAL_WEBHOOK_SECRET not set, cannot ask Medusa to reconcile', undefined, { cartId })
    return null
  }
  try {
    const res = await fetch(`${medusaBase()}/hooks/payment-reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-webhook-secret': secret },
      body: JSON.stringify({ cart_id: cartId }),
    })
    if (!res.ok) {
      logError('[PayPal Webhook] Reconcile hook refused the call', undefined, { cartId, status: res.status })
      return null
    }
    const data = (await res.json()) as { status?: ReconcileStatus }
    return data.status ?? null
  } catch (err) {
    logError('[PayPal Webhook] Reconcile hook unreachable', err, { cartId })
    return null
  }
}

export async function POST(req: NextRequest) {
  // Same switch as the create and capture routes: the review box runs
  // NODE_ENV=production against the PayPal sandbox.
  const isSandbox = process.env.PAYPAL_SANDBOX === 'true'
  const rawBody = await req.text()

  const webhookHeaders: PayPalWebhookHeaders = {
    transmissionId: req.headers.get('paypal-transmission-id') ?? '',
    transmissionTime: req.headers.get('paypal-transmission-time') ?? '',
    certUrl: req.headers.get('paypal-cert-url') ?? '',
    transmissionSig: req.headers.get('paypal-transmission-sig') ?? '',
    authAlgo: req.headers.get('paypal-auth-algo') ?? '',
  }

  const verifyResult = await verifyWebhookSignature(webhookHeaders, rawBody, isSandbox)

  if (verifyResult === 'transient_error') {
    // Return 500 so PayPal retries the event — do not silently drop legitimate events
    logError('[PayPal Webhook] Transient verification error — returning 500 for retry', undefined, {
      transmissionId: webhookHeaders.transmissionId,
    })
    return new NextResponse('Verification error', { status: 500 })
  }

  if (verifyResult === 'forged') {
    // Return 200 so PayPal does not retry a confirmed forgery
    logError('[PayPal Webhook] Signature verification failed — confirmed forgery', undefined, {
      transmissionId: webhookHeaders.transmissionId,
    })
    return new NextResponse('OK', { status: 200 })
  }

  let event: {
    event_type?: string
    resource?: {
      id?: string
      custom_id?: string
      // PAYMENT.CAPTURE.* events carry a capture resource: amount sits here.
      amount?: { value?: string; currency_code?: string }
      // ...and the PayPal order it belongs to here.
      supplementary_data?: { related_ids?: { order_id?: string } }
      purchase_units?: Array<{
        custom_id?: string
        payments?: {
          captures?: Array<{ id: string; amount?: { value?: string; currency_code?: string } }>
        }
      }>
    }
  }

  try {
    event = JSON.parse(rawBody) as typeof event
  } catch {
    logError('[PayPal Webhook] Failed to parse body')
    return new NextResponse('OK', { status: 200 })
  }

  const eventType = event.event_type ?? ''

  if (isSandbox) {
    console.info('[PayPal Webhook] Received (sandbox)', {
      eventType,
      resourceId: event.resource?.id,
    })
  }

  if (eventType === 'PAYMENT.CAPTURE.COMPLETED') {
    const cartId =
      event.resource?.purchase_units?.[0]?.custom_id ??
      event.resource?.custom_id ??
      ''

    const nestedCapture = event.resource?.purchase_units?.[0]?.payments?.captures?.[0]
    const captureId = nestedCapture?.id ?? event.resource?.id ?? ''
    const captured = event.resource?.amount ?? nestedCapture?.amount

    console.info('[PayPal Webhook] PAYMENT.CAPTURE.COMPLETED', {
      cartId,
      captureId,
      amount: captured?.value ?? null,
      currency: captured?.currency_code ?? null,
    })

    if (cartId) {
      // Only complete when PayPal collected exactly the cart total, in the cart
      // currency. A mismatch is logged and left alone (200: a retry cannot fix
      // it). Anything that may be temporary answers 500, so PayPal retries the
      // event: the buyer has paid and the order must still be placed.
      const cart = await loadCart(cartId)
      if (!cart) {
        logError('[PayPal Webhook] Cart could not be loaded, not completing', undefined, {
          cartId,
          captureId,
          received: captured?.value ?? null,
          currency: captured?.currency_code ?? null,
        })
        return new NextResponse('Cart unavailable', { status: 500 })
      } else {
        // Paid for a cart priced in cents (begun before the switch to whole
        // units): it never becomes an order; staff refund it. Answered 200, a
        // retry cannot fix it. An unreadable shop status is retried.
        if (!cart.completed_at) {
          const centsCart = await paidCartPredatesWholeUnits(cart)
          if (centsCart === null) return new NextResponse('Shop status unavailable', { status: 500 })
          if (centsCart) {
            alertPaymentOnCentsCart('PayPal', {
              cartId,
              captureId,
              received: captured?.value ?? null,
              currency: captured?.currency_code ?? null,
            })
            return new NextResponse('OK', { status: 200 })
          }
        }
        const check = compareCapture(cart, captured)
        if (!check.ok) {
          logError('[PayPal Webhook] Amount mismatch, not completing cart', undefined, {
            cartId,
            captureId,
            expected: check.expected,
            received: Number.isFinite(check.received) ? check.received : null,
            expectedCurrency: check.expectedCurrency,
            receivedCurrency: check.receivedCurrency,
          })
        } else if (cart.completed_at) {
          const status = await reconcileCompletedCart(cartId)
          console.info('[PayPal Webhook] Cart already completed', { cartId, captureId, reconcile: status })
          // Too soon to judge (or Medusa unreachable): PayPal retries the event.
          if (status === null || status === 'pending') {
            return new NextResponse('Order payment not confirmed yet', { status: 500 })
          }
          if (status === 'alerted') {
            logError('[PayPal Webhook] Paid order could not be completed, staff alerted', undefined, { cartId, captureId })
          }
        } else {
          const opened = await openCapturedSession(
            {
              cartId,
              orderId: event.resource?.supplementary_data?.related_ids?.order_id ?? '',
              captureId,
              amountCents: check.received,
              currencyCode: check.receivedCurrency ?? '',
            },
            process.env.PAYPAL_CLIENT_SECRET ?? ''
          )
          const placed = opened && (await completeCart(cartId))
          // The capture route may have placed the order in the meantime.
          if (!placed && !(await loadCart(cartId))?.completed_at) {
            return new NextResponse('Order not placed yet', { status: 500 })
          }
        }
      }
    } else {
      console.warn('[PayPal Webhook] PAYMENT.CAPTURE.COMPLETED — no cartId found in custom_id')
    }
  } else if (eventType === 'PAYMENT.CAPTURE.DENIED') {
    const cartId = event.resource?.purchase_units?.[0]?.custom_id ?? event.resource?.id ?? ''
    // Reaches Sentry once the DSN is set (KI001) — a denied capture is a lost sale.
    logWarn('[PayPal Webhook] PAYMENT.CAPTURE.DENIED', undefined, { cartId, resourceId: event.resource?.id })
  }

  return new NextResponse('OK', { status: 200 })
}
