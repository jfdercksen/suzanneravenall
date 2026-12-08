/**
 * The POPIA Consent Register (Johan to Suzanne and Shayna, 8 Dec 2026; go-live
 * gate G10): every recorded consent, marketing choice, opt-out and withdrawal
 * as one list, newest first, and as one spreadsheet with the columns Shayna
 * asked for on 27 Nov: client, date and time, form version, each answer and
 * channel.
 *
 * Pure: the rows come in as the database and Medusa return them
 * (lib/consent/register-sources.ts reads them) and go out as RegisterRow and
 * CSV. It never carries a quiz or intake answer: the register records the
 * consent, not the health information it covers.
 */

import { MARKETING_CHANNEL_LABELS, normaliseMarketingChoice, type MarketingChannel } from './marketing'

export type RegisterEvent =
  | 'Consent recorded'
  | 'Unsubscribed (email link)'
  | 'Withdrawal of consent'
  | 'Marketing opt-out'

export interface RegisterRow {
  /** ISO time of the event; the sort key. */
  at: string
  client: string
  email: string
  event: RegisterEvent
  /** Where it was given: "Checkout, order #1042", "Contact form", "Diagnostic: Stress", ... */
  source: string
  /** The wording version of the form it was given on (opt-in, quiz consent or intake form). */
  formVersion: string
  termsAccepted: '' | 'Yes'
  termsVersion: string
  /** The required consent to process answers (diagnostics). */
  processingConsent: '' | 'Yes'
  processingConsentVersion: string
  /** The intake form's tick: a disclaimer ("not a substitute for medical treatment"), not a consent. */
  disclaimerAcknowledged: '' | 'Yes'
  disclaimerVersion: string
  /** Yes / No, or '' where the event has no marketing choice. */
  marketingOptIn: '' | 'Yes' | 'No'
  channels: string
  /** Withdrawals and staff-logged opt-outs: how it reached the team and when it was actioned. */
  receivedVia: string
  actionedAt: string
  notes: string
  /** The record it came from: order id, or table and row id. */
  reference: string
}

const BLANK: Omit<RegisterRow, 'at' | 'client' | 'email' | 'event' | 'source' | 'reference'> = {
  formVersion: '',
  termsAccepted: '',
  termsVersion: '',
  processingConsent: '',
  processingConsentVersion: '',
  disclaimerAcknowledged: '',
  disclaimerVersion: '',
  marketingOptIn: '',
  channels: '',
  receivedVia: '',
  actionedAt: '',
  notes: '',
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function nameOf(first: unknown, last: unknown, fallback = ''): string {
  return [clean(first), clean(last)].filter(Boolean).join(' ') || fallback
}

function channelText(channels: readonly string[]): string {
  return channels
    .filter((c): c is MarketingChannel => c in MARKETING_CHANNEL_LABELS)
    .map((c) => MARKETING_CHANNEL_LABELS[c])
    .join(', ')
}

/** The stored marketing columns as the two register cells; '' when no choice was recorded. */
function marketingCells(optIn: unknown, channels: unknown, choiceAt: unknown): Pick<RegisterRow, 'marketingOptIn' | 'channels'> {
  if (!clean(choiceAt)) return { marketingOptIn: '', channels: '' }
  const list = Array.isArray(channels) ? channels : typeof channels === 'string' ? channels.split(',') : []
  const choice = normaliseMarketingChoice({ optIn: optIn === true || optIn === 'true', channels: list.map((c) => String(c).trim()) as MarketingChannel[] })
  return { marketingOptIn: choice.optIn ? 'Yes' : 'No', channels: channelText(choice.channels) }
}

function validTime(...values: unknown[]): string {
  for (const v of values) {
    const s = clean(v)
    if (s && !Number.isNaN(new Date(s).getTime())) return s
  }
  return ''
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

export interface OrderSource {
  id: string
  display_id?: number | null
  email?: string | null
  created_at?: string | null
  metadata?: Record<string, unknown> | null
  billing_address?: { first_name?: string | null; last_name?: string | null } | null
  customer?: { first_name?: string | null; last_name?: string | null } | null
}

/** A checkout: the Terms tick and the marketing choice. Orders with neither recorded are not consent records. */
export function orderRows(order: OrderSource): RegisterRow[] {
  const meta = order.metadata ?? {}
  const termsAt = validTime(meta.terms_accepted_at)
  const choiceAt = validTime(meta.marketing_choice_at)
  if (!termsAt && !choiceAt) return []
  const email = clean(order.email).toLowerCase()
  return [
    {
      ...BLANK,
      at: termsAt || choiceAt,
      client: nameOf(order.billing_address?.first_name, order.billing_address?.last_name, nameOf(order.customer?.first_name, order.customer?.last_name, email)),
      email,
      event: 'Consent recorded',
      source: `Checkout, order ${order.display_id ? `#${order.display_id}` : order.id}`,
      formVersion: clean(meta.marketing_form_version),
      termsAccepted: termsAt ? 'Yes' : '',
      termsVersion: clean(meta.terms_version) || (termsAt ? 'not recorded (before 8 Dec 2026)' : ''),
      ...marketingCells(meta.marketing_opt_in, meta.marketing_channels, choiceAt),
      reference: order.id,
    },
  ]
}

export interface LeadSource {
  id: string
  email?: string | null
  first_name?: string | null
  last_name?: string | null
  source?: string | null
  created_at?: string | null
  marketing_opt_in?: boolean | null
  marketing_channels?: string[] | null
  marketing_choice_at?: string | null
  marketing_form_version?: string | null
}

const LEAD_SOURCE_LABELS: Record<string, string> = {
  contact: 'Contact form',
  'lead-magnet': 'Free download',
  lead_magnet: 'Free download',
  newsletter: 'Newsletter sign-up',
  masterclass: 'Masterclass sign-up',
  community: 'Community sign-up',
  assessments: 'Assessments notify',
}

/** An enquiry or sign-up form. Rows from before the opt-in (no choice time) are not consent records. */
export function leadRows(lead: LeadSource): RegisterRow[] {
  const at = validTime(lead.marketing_choice_at)
  if (!at) return []
  const email = clean(lead.email).toLowerCase()
  const src = clean(lead.source)
  return [
    {
      ...BLANK,
      at,
      client: nameOf(lead.first_name, lead.last_name, email),
      email,
      event: 'Consent recorded',
      source: LEAD_SOURCE_LABELS[src] ?? (src ? `Form: ${src}` : 'Website form'),
      formVersion: clean(lead.marketing_form_version),
      ...marketingCells(lead.marketing_opt_in, lead.marketing_channels, at),
      reference: `leads/${lead.id}`,
    },
  ]
}

export interface QuizSource {
  id: string
  email?: string | null
  first_name?: string | null
  last_name?: string | null
  quiz_slug?: string | null
  consented_at?: string | null
  consent_form_version?: string | null
  marketing_opt_in?: boolean | null
  marketing_channels?: string[] | null
  marketing_choice_at?: string | null
  marketing_form_version?: string | null
}

/** A diagnostic: the required consent to process the answers, and the marketing choice. Never the answers. */
export function quizRows(row: QuizSource, quizTitle: (slug: string) => string): RegisterRow[] {
  const consentAt = validTime(row.consented_at)
  const choiceAt = validTime(row.marketing_choice_at)
  if (!consentAt && !choiceAt) return []
  const email = clean(row.email).toLowerCase()
  const slug = clean(row.quiz_slug)
  return [
    {
      ...BLANK,
      at: consentAt || choiceAt,
      client: nameOf(row.first_name, row.last_name, email),
      email,
      event: 'Consent recorded',
      source: `Diagnostic: ${slug ? quizTitle(slug) : 'quiz'}`,
      formVersion: clean(row.marketing_form_version),
      processingConsent: consentAt ? 'Yes' : '',
      processingConsentVersion: clean(row.consent_form_version),
      ...marketingCells(row.marketing_opt_in, row.marketing_channels, choiceAt),
      reference: `quiz_subscribers/${row.id}`,
    },
  ]
}

export interface IntakeSource {
  id: string
  customer_email?: string | null
  first_name?: string | null
  last_name?: string | null
  service_name?: string | null
  order_display_id?: number | null
  form_version?: string | null
  completed_at?: string | null
  /** answers->acknowledged only, never the answers themselves. */
  acknowledged?: unknown
  marketing_opt_in?: boolean | null
  marketing_channels?: string[] | null
  marketing_choice_at?: string | null
  marketing_form_version?: string | null
}

/**
 * A completed intake form: its disclaimer tick and the marketing choice. The
 * tick is not a consent to process health information, so it has its own
 * columns and never fills "Consent to process" (RI-F-POPIA-09 review, 8 Dec).
 */
export function intakeRows(row: IntakeSource): RegisterRow[] {
  const at = validTime(row.completed_at)
  if (!at) return []
  const email = clean(row.customer_email).toLowerCase()
  const service = clean(row.service_name) || 'session'
  return [
    {
      ...BLANK,
      at,
      client: nameOf(row.first_name, row.last_name, email),
      email,
      event: 'Consent recorded',
      source: `Intake form: ${service}${row.order_display_id ? `, order #${row.order_display_id}` : ''}`,
      formVersion: clean(row.marketing_form_version),
      disclaimerAcknowledged: row.acknowledged === true || row.acknowledged === 'true' ? 'Yes' : '',
      disclaimerVersion: clean(row.form_version),
      ...marketingCells(row.marketing_opt_in, row.marketing_channels, row.marketing_choice_at),
      reference: `intake_submissions/${row.id}`,
    },
  ]
}

export interface SignUpSource {
  id: string
  email?: string | null
  created_at?: string | null
  user_metadata?: Record<string, unknown> | null
}

/** A member portal sign-up: the marketing choice stored in the login's metadata. */
export function signUpRows(user: SignUpSource): RegisterRow[] {
  const meta = user.user_metadata ?? {}
  const at = validTime(meta.marketing_choice_at)
  if (!at) return []
  const email = clean(user.email).toLowerCase()
  return [
    {
      ...BLANK,
      at,
      client: clean(meta.full_name) || email,
      email,
      event: 'Consent recorded',
      source: 'Member portal sign-up',
      formVersion: clean(meta.marketing_form_version),
      ...marketingCells(meta.marketing_opt_in, meta.marketing_channels, at),
      reference: `auth.users/${user.id}`,
    },
  ]
}

export interface UnsubscribeSource {
  email: string
  source?: string | null
  created_at?: string | null
}

/** A click on the unsubscribe link in a marketing mail (or a staff-logged email opt-out, source "staff"). */
export function unsubscribeRows(row: UnsubscribeSource): RegisterRow[] {
  const at = validTime(row.created_at)
  if (!at || clean(row.source) === 'staff') return [] // staff opt-outs appear once, from consent_withdrawals
  const email = clean(row.email).toLowerCase()
  return [
    {
      ...BLANK,
      at,
      client: email,
      email,
      event: 'Unsubscribed (email link)',
      source: clean(row.source) && clean(row.source) !== 'link' ? `Unsubscribe link (${clean(row.source)})` : 'Unsubscribe link',
      marketingOptIn: 'No',
      channels: 'Email',
      actionedAt: at,
      reference: `email_unsubscribes/${email}`,
    },
  ]
}

export const RECEIVED_VIA_LABELS = {
  email: 'Email',
  phone: 'Phone',
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  in_person: 'In person',
  post: 'Post',
  other: 'Other',
} as const
export type ReceivedVia = keyof typeof RECEIVED_VIA_LABELS

export interface WithdrawalSource {
  id: string
  email: string
  client_name?: string | null
  kind: 'withdrawal' | 'marketing_opt_out'
  channels?: string[] | null
  received_at: string
  received_via: string
  notes?: string | null
  actioned_at?: string | null
  logged_by_email?: string | null
}

/** A withdrawal or opt-out logged by staff. */
export function withdrawalRows(row: WithdrawalSource): RegisterRow[] {
  const at = validTime(row.received_at)
  if (!at) return []
  const email = clean(row.email).toLowerCase()
  const isWithdrawal = row.kind === 'withdrawal'
  const via = RECEIVED_VIA_LABELS[row.received_via as ReceivedVia] ?? clean(row.received_via)
  return [
    {
      ...BLANK,
      at,
      client: clean(row.client_name) || email,
      email,
      event: isWithdrawal ? 'Withdrawal of consent' : 'Marketing opt-out',
      source: `Logged by staff${clean(row.logged_by_email) ? ` (${clean(row.logged_by_email)})` : ''}`,
      processingConsent: '',
      marketingOptIn: 'No',
      channels: isWithdrawal ? 'All' : channelText(row.channels ?? []),
      receivedVia: via,
      actionedAt: validTime(row.actioned_at),
      notes: clean(row.notes),
      reference: `consent_withdrawals/${row.id}`,
    },
  ]
}

// ---------------------------------------------------------------------------
// The register
// ---------------------------------------------------------------------------

/** Newest first; a search keeps rows whose client or email contains it (any case). */
export function buildRegister(rows: RegisterRow[], search = ''): RegisterRow[] {
  const q = search.trim().toLowerCase()
  const kept = q ? rows.filter((r) => r.email.includes(q) || r.client.toLowerCase().includes(q)) : rows
  return [...kept].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
}

const SAST = new Intl.DateTimeFormat('en-ZA', {
  timeZone: 'Africa/Johannesburg',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** "2026-12-08 14:05" in Johannesburg time; '' for no time. Sortable in a spreadsheet. */
export function sastStamp(iso: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = Object.fromEntries(SAST.formatToParts(date).map((p) => [p.type, p.value]))
  const hour = parts.hour === '24' ? '00' : parts.hour
  return `${parts.year}-${parts.month}-${parts.day} ${hour}:${parts.minute}`
}

export const REGISTER_COLUMNS: ReadonlyArray<{ header: string; cell: (r: RegisterRow) => string }> = [
  { header: 'Date and time (SAST)', cell: (r) => sastStamp(r.at) },
  { header: 'Client', cell: (r) => r.client },
  { header: 'Email', cell: (r) => r.email },
  { header: 'Event', cell: (r) => r.event },
  { header: 'Where', cell: (r) => r.source },
  { header: 'Form version', cell: (r) => r.formVersion },
  { header: 'Terms accepted', cell: (r) => r.termsAccepted },
  { header: 'Terms version', cell: (r) => r.termsVersion },
  { header: 'Consent to process', cell: (r) => r.processingConsent },
  { header: 'Consent wording version', cell: (r) => r.processingConsentVersion },
  { header: 'Intake disclaimer acknowledged', cell: (r) => r.disclaimerAcknowledged },
  { header: 'Intake form version', cell: (r) => r.disclaimerVersion },
  { header: 'Marketing opt-in', cell: (r) => r.marketingOptIn },
  { header: 'Channels', cell: (r) => r.channels },
  { header: 'Received via', cell: (r) => r.receivedVia },
  { header: 'Actioned (SAST)', cell: (r) => sastStamp(r.actionedAt) },
  { header: 'Notes', cell: (r) => r.notes },
  { header: 'Reference', cell: (r) => r.reference },
]

/**
 * One CSV cell: quoted when needed, and a leading = + - @ (or tab/CR) gets a
 * quote mark first, so a name typed into a form can never run as a formula
 * when the file opens in Excel.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** The spreadsheet: UTF-8 with a byte-order mark and CRLF lines, so Excel opens it with accents intact. */
export function registerCsv(rows: RegisterRow[]): string {
  const lines = [REGISTER_COLUMNS.map((c) => csvCell(c.header)).join(',')]
  for (const row of rows) lines.push(REGISTER_COLUMNS.map((c) => csvCell(c.cell(row))).join(','))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
