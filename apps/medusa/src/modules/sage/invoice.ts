/**
 * Order to Sage TaxInvoice/Save body: pure functions, no I/O.
 *
 * Amounts: on this shop Medusa amounts are MINOR units (249000 = R2,490.00,
 * 23000 = $230.00) in every currency. buildSageOrderSnapshot converts each
 * amount to major units of the order's own currency exactly once, through
 * centsToMajor (BigNumber-aware via toAmount, rounded to 2 decimals);
 * everything after that (this builder, the job payload, the Sage body) is in
 * those major units, so a dollar order gives a true dollar invoice. Arithmetic here is in whole cents so the invoice total
 * equals the order total exactly.
 *
 * Lines: a variant with variant.metadata.sage_item_code that Sage knows becomes
 * an item line (SelectionId = Sage item id). Otherwise an account line on
 * SAGE_INCOME_ACCOUNT_ID, with a warning. The difference between the item lines
 * and the order total (a voucher, a fee) is one extra account line, negative
 * for a discount, so the totals always agree.
 *
 * The company is not VAT registered: TaxTypeId is SAGE_TAX_TYPE_ID or the
 * build refuses. Nothing here ever picks 15%.
 *
 * Refunds are not built: no credit note is posted. Carla issues the credit
 * note in Sage by hand. The staff alert on a refund is not wired yet: no order
 * refund subscriber exists in this app.
 */

import { orderBusiness, orderBuyer, srInvoiceReference, toOrderSnapshot } from "@suzanne/integrations"
import { toAmount } from "../payment-payfast/cancel-plan"
import { DEFAULT_INVOICE_MESSAGE } from "./config"
import { SageConfigError } from "./errors"
import { LINE_TYPE_ACCOUNT, LINE_TYPE_ITEM, type SageInvoiceBody, type SageInvoiceLine } from "./types"

export type SageOrderItem = {
  title: string
  productTitle: string | null
  variantTitle: string | null
  quantity: number
  /** Major units of the order's currency (converted from Medusa cents), tax inclusive. */
  unitPrice: number
  sageItemCode: string | null
}

/** What the SAGE_INVOICE job carries: plain JSON, amounts in major units of the order's currency. */
export type SageOrderSnapshot = {
  id: string
  displayId: number | null
  currencyCode: string
  total: number
  createdAt: string
  email: string
  /** The person. */
  customerName: string
  /** Business order: the company, used as the Sage customer Name (the person is then ContactName). */
  companyName?: string | null
  phone?: string | null
  /** Billing address, for a new Sage customer's postal and delivery address. */
  address?: SageOrderAddress | null
  /** Settlement rate from the order metadata (`settlement_rate`), when something recorded one. Nothing writes it today. */
  exchangeRate?: number | null
  items: SageOrderItem[]
}

export type SageOrderAddress = { line1: string | null; line2: string | null; city: string | null; postalCode: string | null; country: string | null }

const cents = (amount: number): number => Math.round(amount * 100)

/** The one place Medusa minor units (cents) become major units: 249000 -> 2490, rounded to 2 decimals. Works for rand and dollars. */
export function centsToMajor(value: unknown): number {
  return Math.round(toAmount(value as never)) / 100
}

/** The old name, kept working. */
export const centsToRand = centsToMajor

type RawAddress = {
  address_1?: string | null
  address_2?: string | null
  city?: string | null
  postal_code?: string | null
  country_code?: string | null
  phone?: string | null
  company?: string | null
}

const clean = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : null)

function addressOf(a: RawAddress | null | undefined): SageOrderAddress | null {
  if (!a) return null
  const out = { line1: clean(a.address_1), line2: clean(a.address_2), city: clean(a.city), postalCode: clean(a.postal_code), country: clean(a.country_code)?.toUpperCase() ?? null }
  return Object.values(out).some(Boolean) ? out : null
}

/** metadata.settlement_rate as a positive number, else null. No payment provider stores one today. */
function settlementRate(metadata: Record<string, unknown> | null | undefined): number | null {
  const n = Number(metadata?.settlement_rate)
  return Number.isFinite(n) && n > 0 ? n : null
}

type RawItem = {
  title?: string | null
  quantity?: unknown
  unit_price?: unknown
  variant?: { title?: string | null; metadata?: Record<string, unknown> | null; product?: { title?: string | null } | null } | null
}

/** Builds the job payload from the Query graph order (ORDER_GRAPH_FIELDS). */
export function buildSageOrderSnapshot(order: unknown, receivedAt: Date = new Date()): SageOrderSnapshot {
  const raw = order as {
    id: string
    display_id?: number | string | null
    currency_code?: string | null
    total?: unknown
    created_at?: string | Date | null
    items?: RawItem[] | null
    metadata?: Record<string, unknown> | null
    billing_address?: RawAddress | null
    shipping_address?: RawAddress | null
    customer?: { phone?: string | null } | null
  }
  const plain = toOrderSnapshot(order)
  const buyer = orderBuyer({ ...plain, customer: { ...plain.customer, email: plain.customer?.email || plain.email } })
  const display = Number(raw.display_id)
  const created = raw.created_at ? new Date(raw.created_at) : receivedAt
  return {
    id: raw.id,
    displayId: Number.isInteger(display) && display > 0 ? display : null,
    currencyCode: String(raw.currency_code ?? "").toUpperCase(),
    total: centsToMajor(raw.total),
    createdAt: Number.isNaN(created.getTime()) ? receivedAt.toISOString() : created.toISOString(),
    email: buyer.email,
    companyName: orderBusiness({ metadata: raw.metadata, billing_address: raw.billing_address })?.companyName ?? null,
    phone: clean(raw.billing_address?.phone) ?? clean(raw.shipping_address?.phone) ?? clean(raw.customer?.phone),
    address: addressOf(raw.billing_address ?? raw.shipping_address),
    exchangeRate: settlementRate(raw.metadata),
    customerName: `${buyer.firstName} ${buyer.lastName === buyer.firstName ? "" : buyer.lastName}`.trim(),
    items: (raw.items ?? []).map((item) => {
      const code = item.variant?.metadata?.sage_item_code
      return {
        title: item.title ?? "Item",
        productTitle: item.variant?.product?.title ?? null,
        variantTitle: item.variant?.title ?? null,
        quantity: toAmount(item.quantity as never) || 1,
        unitPrice: centsToMajor(item.unit_price),
        sageItemCode: typeof code === "string" && code.trim() ? code.trim() : null,
      }
    }),
  }
}

/** The calendar date of an instant in South Africa (SAST, UTC+2, no daylight saving), YYYY-MM-DD. */
export function sastDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso))
}

function describe(item: SageOrderItem): string {
  const product = item.productTitle ?? item.title
  const text = item.variantTitle && item.variantTitle !== "Default" && item.variantTitle !== product ? `${product} - ${item.variantTitle}` : product
  return text.slice(0, 200)
}

export type BuildInput = {
  order: SageOrderSnapshot
  customerId: number
  taxTypeId: number | null
  incomeAccountId: number | null
  /** Dollar invoice: Sage's currency id (SAGE_CURRENCY_ID_USD). Null for rand. */
  currencyId?: number | null
  /** SAGE_SALES_REP_ID, optional. */
  salesRepId?: number | null
  /** SAGE_INVOICE_MESSAGE (the banking details); null or missing = DEFAULT_INVOICE_MESSAGE. */
  message?: string | null
  /** Sage item id per code: a number = known, null = Sage has no such code, missing = not looked up. */
  itemIds: Record<string, number | null | undefined>
}

export function buildSageInvoice(input: BuildInput): { body: SageInvoiceBody; warnings: string[] } {
  const { order } = input
  if (input.taxTypeId === null) throw new SageConfigError("SAGE_TAX_TYPE_ID is not set; the link will not guess a VAT type")
  const taxTypeId = input.taxTypeId
  if (order.displayId === null) throw new Error(`Order ${order.id} has no order number for the invoice reference`)
  if (order.items.length === 0) throw new Error(`Order ${order.id} has no items`)

  const warnings: string[] = []
  const accountLine = (description: string, quantity: number, unitPriceInclusive: number): SageInvoiceLine => {
    if (input.incomeAccountId === null) throw new SageConfigError("SAGE_INCOME_ACCOUNT_ID is not set but this invoice needs an account line")
    return {
      SelectionId: input.incomeAccountId,
      LineType: LINE_TYPE_ACCOUNT,
      TaxTypeId: taxTypeId,
      Description: description,
      Quantity: quantity,
      UnitPriceInclusive: unitPriceInclusive,
      DiscountPercentage: 0,
    }
  }

  let linesCents = 0
  const lines: SageInvoiceLine[] = order.items.map((item, i) => {
    const unit = cents(item.unitPrice) / 100
    linesCents += cents(item.unitPrice) * item.quantity
    const code = item.sageItemCode
    const description = describe(item)
    const sageId = code ? input.itemIds[code] : undefined
    if (code && typeof sageId === "number") {
      return {
        SelectionId: sageId,
        LineType: LINE_TYPE_ITEM,
        TaxTypeId: taxTypeId,
        Description: description,
        Quantity: item.quantity,
        UnitPriceInclusive: unit,
        DiscountPercentage: 0,
      }
    }
    warnings.push(
      code
        ? `line ${i + 1} (${description}): item code "${code}" is not known in Sage, posted to the income account`
        : `line ${i + 1} (${description}): the variant has no sage_item_code, posted to the income account`,
    )
    // Carla tracks sales by SKU (2 Dec 2026). An item line prints it ("S0126 - ..."); a code
    // Sage does not know goes on the account line in the same form, so the SKU still shows.
    const accountText = code ? `${code} - ${description}`.slice(0, 200) : description
    // Sage refuses an account line with a quantity other than 1 (sandbox, 30 Nov 2026:
    // "Account Lines can only have a Quantity of 1"), so several of one product go on
    // one line at the line total, with the count in the description.
    if (item.quantity === 1) return accountLine(accountText, 1, unit)
    return accountLine(`${accountText} (${item.quantity} x ${unit.toFixed(2)})`, 1, (cents(item.unitPrice) * item.quantity) / 100)
  })

  // A voucher (negative) or a fee (positive) is the gap between the lines and what the buyer paid.
  const diff = cents(order.total) - linesCents
  if (diff !== 0) {
    lines.push(accountLine(diff < 0 ? "Discount" : "Other charges", 1, diff / 100))
    warnings.push(`order total differs from the item lines by ${(diff / 100).toFixed(2)}: added as a "${diff < 0 ? "Discount" : "Other charges"}" line`)
  }

  const date = sastDate(order.createdAt)
  return {
    body: {
      CustomerId: input.customerId,
      Date: date,
      DueDate: date, // paid at checkout
      Inclusive: true,
      Reference: srInvoiceReference(order.displayId),
      Message: input.message?.trim() || DEFAULT_INVOICE_MESSAGE,
      Lines: lines,
      ...(input.currencyId ? { CurrencyId: input.currencyId } : {}),
      // Sent only when the order carries a rate; whether Sage SA needs one is a sandbox check.
      ...(input.currencyId && order.exchangeRate ? { ExchangeRate: order.exchangeRate } : {}),
      ...(input.salesRepId ? { SalesRepresentativeId: input.salesRepId } : {}),
    },
    warnings,
  }
}

/** Invoice total in cents, for the check that it equals the order total. */
export function invoiceTotalCents(body: SageInvoiceBody): number {
  return body.Lines.reduce((sum, l) => sum + Math.round(l.UnitPriceInclusive * 100) * l.Quantity, 0)
}
