import { createHash, createHmac, timingSafeEqual } from 'crypto'
import { AbstractPaymentProvider } from '@medusajs/framework/utils'
import { moneyString, roundMoney, toMinor, type AmountLike } from '@suzanne/integrations'
import type {
  InitiatePaymentInput,
  InitiatePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  RefundPaymentInput,
  RefundPaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  ProviderWebhookPayload,
  WebhookActionResult,
} from '@medusajs/framework/types'
import type { PayFastOptions, PayFastSessionData, PayFastITN } from './types'

// MD5 of alpha-sorted URL-encoded key=value pairs, with passphrase appended
function buildSignature(params: Record<string, string>, passphrase: string): string {
  const queryString = Object.entries(params)
    .sort(([a], [b]) => a.localeCompare(b))
    .filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%20/g, '+')}`)
    .join('&')

  const withPassphrase = passphrase
    ? `${queryString}&passphrase=${encodeURIComponent(passphrase).replace(/%20/g, '+')}`
    : queryString

  return createHash('md5').update(withPassphrase).digest('hex')
}

// The web app's ITN handler (apps/web/app/api/webhooks/payfast/route.ts)
// verifies PayFast's payment notification, then opens this session with
// data { cart_id, pf_payment_id, amount_cents, itn_proof }. itn_proof is an
// HMAC of those values keyed with the PayFast passphrase, which only our
// servers hold, so a session is authorised only for a payment we verified
// and only for the amount the cart costs.
function itnProofValid(data: Record<string, unknown> | undefined, amount: unknown, passphrase: string): boolean {
  if (!data || !passphrase) return false
  const cartId = typeof data['cart_id'] === 'string' ? data['cart_id'] : ''
  const pfPaymentId = typeof data['pf_payment_id'] === 'string' ? data['pf_payment_id'] : ''
  const amountCents = Number(data['amount_cents'])
  const proof = typeof data['itn_proof'] === 'string' ? data['itn_proof'] : ''
  if (!cartId || !pfPaymentId || !Number.isFinite(amountCents) || !proof) return false
  // The session amount is in whole rand (Medusa); the proof carries cents.
  if (toMinor(amount as AmountLike) !== Math.round(amountCents)) return false
  const expected = createHmac('sha256', passphrase).update(`${cartId}:${pfPaymentId}:${amountCents}`).digest('hex')
  const a = Buffer.from(proof)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function verifyITNSignature(itn: Record<string, string>, passphrase: string): boolean {
  const { signature, ...params } = itn
  const expected = buildSignature(params, passphrase)
  return signature === expected
}

class PayFastPaymentProvider extends AbstractPaymentProvider<PayFastOptions> {
  static identifier = 'payfast'

  constructor(container: Record<string, unknown>, options: PayFastOptions) {
    super(container, options)
    this.options_ = options
  }

  protected options_: PayFastOptions

  async initiatePayment(
    input: InitiatePaymentInput
  ): Promise<InitiatePaymentOutput> {
    const { amount, currency_code, context } = input

    if (currency_code.toLowerCase() !== 'zar') {
      throw new Error('PayFast only supports ZAR payments')
    }

    // context is typed as PaymentProviderContext which may not have cart_id/item_name
    // at the type level, but they are passed at runtime — use index access
    const ctx = context as Record<string, unknown> | undefined
    const inputData = (input as { data?: Record<string, unknown> }).data
    const cartId =
      (ctx?.['cart_id'] as string | undefined) ??
      (typeof inputData?.['cart_id'] === 'string' ? (inputData['cart_id'] as string) : '')
    if (!cartId) {
      throw new Error('cart_id is required in payment context')
    }

    const amountFormatted = moneyString(amount as AmountLike)
    const itemName =
      ((ctx?.['item_name'] as string | undefined) ?? 'Dr. Suzanne Ravenall Programme').slice(
        0,
        255
      )

    const params: Record<string, string> = {
      merchant_id: this.options_.merchantId,
      merchant_key: this.options_.merchantKey,
      return_url: `${this.options_.siteUrl}/checkout/confirmation`,
      cancel_url: `${this.options_.siteUrl}/cart`,
      notify_url: `${this.options_.siteUrl}/api/webhooks/payfast`,
      m_payment_id: cartId,
      amount: amountFormatted,
      item_name: itemName,
    }

    const signature = buildSignature(params, this.options_.passphrase)

    const sessionData: PayFastSessionData = {
      cartId,
      params: { ...params, signature },
      endpoint: this.options_.sandboxMode
        ? 'https://sandbox.payfast.co.za/eng/process'
        : 'https://www.payfast.co.za/eng/process',
      status: itnProofValid(inputData, amount, this.options_.passphrase) ? 'authorized' : 'pending',
    }

    return {
      id: `payfast_${cartId}`,
      data: sessionData as unknown as Record<string, unknown>,
    }
  }

  async updatePayment(
    input: UpdatePaymentInput
  ): Promise<UpdatePaymentOutput> {
    // Re-initiate with updated data
    return this.initiatePayment(input)
  }

  async authorizePayment(
    input: AuthorizePaymentInput
  ): Promise<AuthorizePaymentOutput> {
    const sessionData = input.data as unknown as PayFastSessionData

    // The session reads 'authorized' only when initiatePayment saw a valid ITN
    // proof, i.e. PayFast has already taken the money (a COMPLETE ITN is a
    // settled payment, there is no separate capture step). Returning 'captured'
    // makes Medusa record the capture as part of authorisation, so the order
    // reads as paid instead of sitting at Authorized with nothing captured
    // (KI086). Medusa skips authorisation for a session that already has a
    // payment, so ITN retries cannot capture twice. 'captured' is accepted too
    // in case the session data was already moved on.
    if (sessionData?.status === 'authorized' || sessionData?.status === 'captured') {
      return {
        status: 'captured',
        data: { ...input.data, status: 'captured' },
      }
    }

    return {
      status: 'pending',
      data: { ...input.data },
    }
  }

  async capturePayment(
    input: CapturePaymentInput
  ): Promise<CapturePaymentOutput> {
    // PayFast captures immediately on COMPLETE ITN — nothing to do server-side
    return {
      data: {
        ...(input.data ?? {}),
        status: 'captured',
      },
    }
  }

  async refundPayment(
    input: RefundPaymentInput
  ): Promise<RefundPaymentOutput> {
    // No money moves here: this account has no PayFast refund API. This call
    // only records a refund that staff have already made in the PayFast
    // merchant portal (admin: Refund on the payment). An admin cancel no
    // longer reaches it for a captured PayFast payment: the cancel route keeps
    // the payment captured and flags the order instead (KI087,
    // api/admin/orders/[id]/cancel/route.ts).
    return {
      data: {
        ...(input.data ?? {}),
        refund_note: 'Recorded only: the refund itself is made in the PayFast merchant portal',
      },
    }
  }

  async cancelPayment(
    input: CancelPaymentInput
  ): Promise<CancelPaymentOutput> {
    return {
      data: {
        ...(input.data ?? {}),
        status: 'canceled',
      },
    }
  }

  async deletePayment(
    input: DeletePaymentInput
  ): Promise<DeletePaymentOutput> {
    return { data: { ...(input.data ?? {}), deleted: true } }
  }

  async getPaymentStatus(
    input: GetPaymentStatusInput
  ): Promise<GetPaymentStatusOutput> {
    const session = input.data as unknown as PayFastSessionData
    switch (session?.status) {
      case 'authorized':
        return { status: 'authorized' }
      case 'captured':
        return { status: 'captured' }
      case 'failed':
        return { status: 'error' }
      case 'canceled':
        return { status: 'canceled' }
      default:
        return { status: 'pending' }
    }
  }

  async retrievePayment(
    input: RetrievePaymentInput
  ): Promise<RetrievePaymentOutput> {
    return { data: input.data ?? {} }
  }

  async getWebhookActionAndData(
    data: ProviderWebhookPayload['payload']
  ): Promise<WebhookActionResult> {
    try {
      const itn = data.data as PayFastITN

      if (!verifyITNSignature(itn as unknown as Record<string, string>, this.options_.passphrase)) {
        console.error('[PayFast] ITN signature verification failed', { m_payment_id: itn.m_payment_id })
        return {
          action: 'failed',
          data: { session_id: itn.m_payment_id, amount: 0 },
        }
      }

      if (itn.payment_status === 'COMPLETE') {
        console.info('[PayFast] ITN COMPLETE', {
          cartId: itn.m_payment_id,
          pfPaymentId: itn.pf_payment_id,
          amountGross: itn.amount_gross,
        })

        return {
          action: 'authorized',
          data: {
            session_id: itn.m_payment_id,
            // PayFast sends "1660.00"; the shop keeps whole rand.
            amount: roundMoney(parseFloat(itn.amount_gross)),
          },
        }
      }

      return {
        action: 'failed',
        data: { session_id: itn.m_payment_id, amount: 0 },
      }
    } catch (err) {
      console.error('[PayFast] getWebhookActionAndData error', err)
      return { action: 'failed', data: { session_id: '', amount: 0 } }
    }
  }
}

export default PayFastPaymentProvider
