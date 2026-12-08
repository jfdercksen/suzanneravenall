import type { SupabaseClient } from '@supabase/supabase-js'
import { quizBySlug } from '@/app/explore/quizzes'
import { logError } from '@/lib/log'
import { medusaAdminFetch } from '@/lib/medusa/admin-client'
import {
  intakeRows,
  leadRows,
  orderRows,
  quizRows,
  signUpRows,
  unsubscribeRows,
  withdrawalRows,
  type IntakeSource,
  type LeadSource,
  type OrderSource,
  type QuizSource,
  type RegisterRow,
  type SignUpSource,
  type UnsubscribeSource,
  type WithdrawalSource,
} from './register'

/**
 * Reads every source of the Consent Register (lib/consent/register.ts) on the
 * server. Only the consent fields are selected: never a quiz answer and, from
 * an intake form, only its acknowledgement tick.
 *
 * Complete or not at all: every source is read to the total its server
 * reports, and a source that fails, or reads fewer rows than that total, is
 * named in `failed`, so the page says the register is incomplete and the
 * download refuses (a partial spreadsheet handed over as "the register" would
 * be worse than none).
 */

const PAGE = 1000
const ORDER_PAGE = 100
// A ceiling so a runaway loop can never hang the page; reaching it is a failure, not an end.
const MAX_ROWS = 50_000

export type RegisterSource = 'orders' | 'forms' | 'diagnostics' | 'intake' | 'sign-ups' | 'unsubscribes' | 'withdrawals'

export interface RegisterLoad {
  rows: RegisterRow[]
  withdrawals: WithdrawalRecord[] | null
  failed: RegisterSource[]
}

/** A database error as code and message only: its details can quote the row (names, emails, notes). */
export function safeDbError(error: { code?: string; message?: string } | null | undefined): string {
  return error ? `${error.code ?? 'error'}: ${error.message ?? ''}`.slice(0, 200) : 'unknown'
}

type Query = ReturnType<ReturnType<SupabaseClient['from']>['select']>

async function allRows<T>(supabase: SupabaseClient, table: string, columns: string, orderKey: string, filter?: (q: Query) => Query): Promise<T[]> {
  const out: T[] = []
  let total: number | null = null
  for (let from = 0; total === null || from < total; from += PAGE) {
    if (from >= MAX_ROWS) throw new Error(`${table}: over ${MAX_ROWS} rows`)
    let query = supabase
      .from(table)
      .select(columns, { count: 'exact' })
      .order('created_at', { ascending: true })
      .order(orderKey, { ascending: true })
      .range(from, from + PAGE - 1)
    if (filter) query = filter(query)
    const { data, error, count } = await query
    if (error) throw new Error(`${table}: ${safeDbError(error)}`)
    if (typeof count !== 'number') throw new Error(`${table}: no row count`)
    total = count
    const page = (data ?? []) as T[]
    out.push(...page)
    if (page.length === 0) break
  }
  if (out.length < (total ?? 0)) throw new Error(`${table}: read ${out.length} of ${total}`)
  return out
}

export async function loadOrders(): Promise<OrderSource[]> {
  const fields = 'id,display_id,email,created_at,metadata,billing_address.first_name,billing_address.last_name,customer.first_name,customer.last_name'
  const byId = new Map<string, OrderSource>()
  let total: number | null = null
  for (let offset = 0; total === null || offset < total; offset += ORDER_PAGE) {
    if (offset >= MAX_ROWS) throw new Error(`orders: over ${MAX_ROWS}`)
    const res = await medusaAdminFetch(`/orders?limit=${ORDER_PAGE}&offset=${offset}&order=created_at&fields=${encodeURIComponent(fields)}`)
    if (!res || !res.ok) throw new Error(`orders: ${res ? res.status : 'no admin client'}`)
    const body = (await res.json()) as { orders?: OrderSource[]; count?: number }
    if (typeof body.count !== 'number') throw new Error('orders: no count')
    total = body.count
    const page = body.orders ?? []
    // Orders sharing a created_at can repeat across pages; keep each once.
    for (const o of page) byId.set(o.id, o)
    if (page.length === 0) break
  }
  if (byId.size < (total ?? 0)) throw new Error(`orders: read ${byId.size} of ${total}`)
  return [...byId.values()]
}

async function loadSignUps(supabase: SupabaseClient): Promise<SignUpSource[]> {
  const byId = new Map<string, SignUpSource>()
  const perPage = 1000
  for (let page = 1; ; page++) {
    if ((page - 1) * perPage >= MAX_ROWS) throw new Error(`auth users: over ${MAX_ROWS}`)
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(`auth users: ${safeDbError({ code: error.code, message: error.message })}`)
    const users = data?.users ?? []
    for (const u of users) byId.set(u.id, { id: u.id, email: u.email ?? null, created_at: u.created_at, user_metadata: u.user_metadata ?? null })
    if (users.length < perPage) break
  }
  return [...byId.values()]
}

function quizTitle(slug: string): string {
  return quizBySlug(slug)?.title ?? slug
}

const MARKETING = 'marketing_opt_in,marketing_channels,marketing_choice_at,marketing_form_version'

/** Every source, read in parallel; a source that fails is named in `failed` and contributes no rows. */
export async function loadRegister(supabase: SupabaseClient): Promise<RegisterLoad> {
  const failed: RegisterSource[] = []
  const rows: RegisterRow[] = []
  let withdrawals: WithdrawalRecord[] | null = null

  const tasks: Array<[RegisterSource, () => Promise<RegisterRow[]>]> = [
    ['orders', async () => (await loadOrders()).flatMap(orderRows)],
    ['forms', async () => (await allRows<LeadSource>(supabase, 'leads', `id,email,first_name,last_name,source,created_at,${MARKETING}`, 'id')).flatMap(leadRows)],
    [
      'diagnostics',
      async () =>
        (await allRows<QuizSource>(supabase, 'quiz_subscribers', `id,email,first_name,last_name,quiz_slug,consented_at,consent_form_version,${MARKETING}`, 'id')).flatMap((r) =>
          quizRows(r, quizTitle),
        ),
    ],
    [
      'intake',
      async () =>
        (
          await allRows<IntakeSource>(
            supabase,
            'intake_submissions',
            `id,customer_email,first_name,last_name,service_name,order_display_id,form_version,completed_at,acknowledged:answers->acknowledged,${MARKETING}`,
            'id',
            (q) => q.eq('status', 'completed'),
          )
        ).flatMap(intakeRows),
    ],
    ['sign-ups', async () => (await loadSignUps(supabase)).flatMap(signUpRows)],
    ['unsubscribes', async () => (await allRows<UnsubscribeSource>(supabase, 'email_unsubscribes', 'email,source,created_at', 'email')).flatMap(unsubscribeRows)],
    [
      'withdrawals',
      async () => {
        withdrawals = await loadWithdrawals(supabase)
        return withdrawals.flatMap(withdrawalRows)
      },
    ],
  ]

  const results = await Promise.allSettled(tasks.map(([, run]) => run()))
  results.forEach((result, i) => {
    const source = tasks[i]![0]
    if (result.status === 'fulfilled') {
      rows.push(...result.value)
      return
    }
    failed.push(source)
    const reason = result.reason instanceof Error ? result.reason.message : 'unknown'
    logError(`[consent/register] ${source} could not be read: ${reason}`)
  })
  return { rows, withdrawals, failed }
}

export const WITHDRAWAL_COLUMNS = 'id,email,client_name,kind,channels,received_at,received_via,notes,actioned_at,actioned_by_email,logged_by_email,created_at'

export interface WithdrawalRecord extends WithdrawalSource {
  actioned_by_email?: string | null
  created_at: string
}

export async function loadWithdrawals(supabase: SupabaseClient): Promise<WithdrawalRecord[]> {
  return allRows<WithdrawalRecord>(supabase, 'consent_withdrawals', WITHDRAWAL_COLUMNS, 'id')
}
