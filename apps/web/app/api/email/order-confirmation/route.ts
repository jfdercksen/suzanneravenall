import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual, createHash } from 'crypto'
import { sendOrderConfirmationEmail } from '@/lib/email/order-confirmation'
import type { OrderEmailData, OrderProductType } from '@/lib/email/types'
import { logError, logWarn } from '@/lib/log'
import { downloadInvoicePdf } from '@/lib/invoices/storage'
import { downloadsForOrder, isDownloadOnlyOrder, signDownloadUrls } from '@/lib/downloads/storage'
import { medusaAdminAuthHeader } from '@/lib/medusa/admin-auth'
import { readOrderBusiness } from '@/lib/checkout/business'
import { bookerName, isInPersonSession, type SessionLine } from '@suzanne/integrations'
import { orderProductType, type OrderCategoryForType } from '@/lib/checkout/orderProductType'
import { orderGateLink } from '@/lib/booking/order-link'
import { portalInviteFor } from '@/lib/portal/portal-invite'
import { displayDiscount } from '@/lib/money'
import { companyVatNumber } from '@/lib/email/company'

interface MedusaOrderItem {
  id: string
  title: string
  product_title?: string | null
  variant?: {
    title?: string
    metadata?: Record<string, unknown> | null
    product?: {
      title?: string
      handle?: string | null
      metadata?: Record<string, unknown> | null
      categories?: OrderCategoryForType[] | null
    } | null
  } | null
  quantity: number
  unit_price: number
}

interface MedusaAdminOrder {
  id: string
  display_id: number
  created_at: string
  currency_code: string
  customer?: {
    first_name?: string
    last_name?: string
    email: string
  }
  billing_address?: {
    first_name?: string | null
    last_name?: string | null
    company?: string | null
  } | null
  items: MedusaOrderItem[]
  subtotal: number
  discount_total?: number
  tax_total: number
  total: number
  metadata?: Record<string, unknown> | null
}

function businessForEmail(b: ReturnType<typeof readOrderBusiness>): OrderEmailData['business'] {
  return b ? { companyName: b.companyName, vatNumber: b.vatNumber } : null
}

function verifySecret(provided: string, expected: string): boolean {
  try {
    const a = createHash('sha256').update(provided).digest()
    const b = createHash('sha256').update(expected).digest()
    return timingSafeEqual(a, b)
  } catch {
    return false
  }
}

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET
  if (!webhookSecret) {
    logError('[email/order-confirmation] N8N_WEBHOOK_SECRET is not set')
    return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })
  }

  const provided = req.headers.get('x-webhook-secret') ?? ''
  if (!provided || !verifySecret(provided, webhookSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const medusaBase = process.env.MEDUSA_BACKEND_URL ?? 'http://medusa:9000'
  const medusaToken = process.env.MEDUSA_API_TOKEN
  if (!medusaToken) {
    logError('[email/order-confirmation] MEDUSA_API_TOKEN is not set')
    return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })
  }

  let orderId: string
  let invoiceUrl: string | null
  let productType: OrderProductType | undefined
  let calBookingUrl: string | null
  let inPersonArranged = false
  try {
    const body = (await req.json()) as {
      orderId?: unknown
      invoiceUrl?: unknown
      productType?: unknown
      calBookingUrl?: unknown
      inPersonArranged?: unknown
    }
    if (!body.orderId || typeof body.orderId !== 'string') {
      return NextResponse.json({ error: 'orderId is required' }, { status: 400 })
    }
    orderId = body.orderId
    invoiceUrl = typeof body.invoiceUrl === 'string' ? body.invoiceUrl : null
    const VALID_PRODUCT_TYPES: OrderProductType[] = ['session', 'self-paced', 'live', 'live-course', 'group', 'mentorship', 'download', 'other']
    productType =
      typeof body.productType === 'string' && VALID_PRODUCT_TYPES.includes(body.productType as OrderProductType)
        ? (body.productType as OrderProductType)
        : undefined
    calBookingUrl = typeof body.calBookingUrl === 'string' ? body.calBookingUrl : null
    inPersonArranged = body.inPersonArranged === true
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  // Fetch order from Medusa admin API
  let order: MedusaAdminOrder
  try {
    // `fields=` REPLACES Medusa's default field list, so the scalars must be
    // named or currency_code, total and created_at arrive undefined (order #3).
    const fields = ['id', 'display_id', 'status', 'currency_code', 'email', 'customer_id', 'created_at', 'subtotal', 'discount_total', 'tax_total', 'shipping_total', 'total', 'metadata', '*items', '*items.variant', 'items.variant.metadata', '*items.variant.product', 'items.variant.product.metadata', '*items.variant.product.categories', 'items.variant.product.categories.parent_category.handle', 'items.variant.product.categories.parent_category.parent_category.handle', '*customer', '*billing_address'].join(',')
    const res = await fetch(
      `${medusaBase}/admin/orders/${orderId}?fields=${encodeURIComponent(fields)}`,
      {
        headers: {
          Authorization: medusaAdminAuthHeader(medusaToken),
          'Content-Type': 'application/json',
        },
      }
    )

    if (res.status === 404) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      logError(
        `[email/order-confirmation] Medusa fetch failed for ${orderId}: ${res.status} ${detail.slice(0, 200)}`,
        undefined,
        { orderId, status: res.status }
      )
      return NextResponse.json({ error: 'Failed to fetch order' }, { status: 502 })
    }

    const data = (await res.json()) as { order: MedusaAdminOrder }
    order = data.order
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logError(`[email/order-confirmation] Medusa request error: ${msg}`, err, { orderId })
    return NextResponse.json({ error: 'Failed to fetch order' }, { status: 502 })
  }

  const customerEmail = order.customer?.email
  if (!customerEmail) {
    logError(`[email/order-confirmation] order ${orderId} has no customer email — cannot send`, undefined, { orderId })
    return NextResponse.json({ error: 'Order has no customer email' }, { status: 422 })
  }

  const emailOrder: OrderEmailData = {
    id: order.id,
    displayId: order.display_id,
    createdAt: order.created_at,
    currency: order.currency_code,
    // A guest customer has no name; checkout puts it on the billing address.
    firstName: order.customer?.first_name || order.billing_address?.first_name || null,
    email: customerEmail,
    items: order.items.map((item) => ({
      id: item.id,
      title: item.title,
      variantTitle: item.variant?.title ?? null,
      quantity: item.quantity,
      unitPrice: item.unit_price,
    })),
    subtotal: order.subtotal,
    // Shown so subtotal, discount and total add up to the cent (order #1003:
    // 17.50 less 15% showed -2.63 with a total of 14.88). The tax line only
    // appears for a VAT-registered company, so only then does tax count.
    discountTotal: displayDiscount(
      order.discount_total,
      order.subtotal,
      order.total,
      companyVatNumber() !== null ? order.tax_total : 0
    ),
    taxTotal: order.tax_total,
    total: order.total,
    productType,
    calBookingUrl,
    ...(inPersonArranged ? { inPersonArranged: true } : {}),
    business: businessForEmail(readOrderBusiness(order)),
  }

  // Session orders: the per-order /book link instead of the reusable Cal.com
  // page (J-07). Same line rule as the order mail: the first session line.
  if (productType === 'session') {
    // In-person lines are arranged by the team (27 Nov 2026): the gate link is
    // built from the first ONLINE session line, and an all in-person order
    // gets no booking link at all, whatever the caller sent.
    const lineOf = (item: MedusaOrderItem): SessionLine => ({
      productTitle: item.variant?.product?.title ?? item.product_title ?? item.title,
      productHandle: item.variant?.product?.handle ?? null,
      variantTitle: item.variant?.title ?? null,
    })
    const sessionItems = order.items.filter((item) => orderProductType([item]) === 'session')
    const onlineItems = sessionItems.filter((item) => !isInPersonSession(lineOf(item)))
    const allInPerson = sessionItems.length > 0 && onlineItems.length === 0
    if (allInPerson) {
      emailOrder.calBookingUrl = null
      emailOrder.inPersonArranged = true
    } else if (sessionItems.length > onlineItems.length) {
      emailOrder.inPersonArranged = true
    }
    const sessionItem = allInPerson ? undefined : (onlineItems[0] ?? order.items[0])
    const gateLink = sessionItem
      ? await orderGateLink({
          orderId: order.id,
          displayId: order.display_id,
          email: customerEmail,
          name:
            bookerName(order.customer?.first_name, order.customer?.last_name) ??
            bookerName(order.billing_address?.first_name, order.billing_address?.last_name),
          line: {
            // Same title rule as the confirmation page and the portal: product, snapshot, line.
            productTitle: sessionItem.variant?.product?.title ?? sessionItem.product_title ?? sessionItem.title,
            productHandle: sessionItem.variant?.product?.handle ?? null,
            variantTitle: sessionItem.variant?.title ?? null,
            quantity: sessionItem.quantity,
          },
        })
      : null
    if (gateLink) emailOrder.calBookingUrl = gateLink
  }

  // Every order: the portal block, signup or login (H-13).
  emailOrder.portalInvite = await portalInviteFor(customerEmail)

  // Files bought as a download (metadata.download_file on the product or
  // variant): one signed link each, listed above the order summary. When the
  // whole order is downloads, the next steps say so instead of promising a
  // course access email.
  const downloadFiles = downloadsForOrder(order.items)
  if (downloadFiles.length > 0) {
    emailOrder.downloads = await signDownloadUrls(downloadFiles)
    if (isDownloadOnlyOrder(order.items)) emailOrder.productType = 'download'
    if (emailOrder.downloads.length < downloadFiles.length) {
      logWarn(
        `[email/order-confirmation] ${downloadFiles.length - emailOrder.downloads.length} of ${downloadFiles.length} download links could not be signed for ${orderId}`,
        undefined,
        { orderId }
      )
    }
  }

  // Attach the stored invoice PDF. The Medusa subscriber generates it just
  // before calling this route; if it is not readable yet, fall back to the
  // 7-day link (or the reply-for-a-copy line) and log it.
  const invoice = await downloadInvoicePdf(order.id)
  if (!invoice.pdf) {
    logWarn(
      `[email/order-confirmation] invoice PDF not attached for ${orderId}: ${invoice.reason}; ${invoiceUrl ? 'sending the download link instead' : 'no invoice link either'}`,
      undefined,
      { orderId, hasInvoiceUrl: Boolean(invoiceUrl) }
    )
  }

  try {
    const emailId = await sendOrderConfirmationEmail({
      order: emailOrder,
      invoiceUrl,
      invoicePdf: invoice.pdf,
    })
    return NextResponse.json({ emailId })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logError(`[email/order-confirmation] send failed for ${orderId}: ${msg}`, err, { orderId })
    return NextResponse.json({ error: 'Failed to send email' }, { status: 500 })
  }
}
