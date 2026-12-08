import { NextResponse } from 'next/server'
import { safeDbError } from '@/lib/consent/register-sources'
import { receivedAt, withdrawalFormSchema } from '@/lib/consent/withdrawal'
import { siteUrl } from '@/lib/email/site-url'
import { logError } from '@/lib/log'
import { getServiceRoleClient } from '@/lib/quiz/subscriber'
import { currentStaffAccess } from '@/lib/staff/current'
import { sameOrigin } from '@/lib/staff/same-origin'

/**
 * POST /api/staff/consent-withdrawals (form post from /staff/consent): the
 * team logs a withdrawal of consent or a marketing opt-out that reached them
 * by mail, phone, WhatsApp and so on, with the date it was received. Staff
 * role only, this site's Origin only. A withdrawal, or an opt-out that covers
 * email, also stops marketing mail at once (email_unsubscribes); WhatsApp and
 * SMS lists are kept by hand, so the row stays open until marked actioned.
 */
function back(done: string): NextResponse {
  return NextResponse.redirect(`${siteUrl()}/staff/consent?done=${done}`, 303)
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const access = await currentStaffAccess()
  if (access.status !== 'allowed') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: 'Invalid form' }, { status: 400 })
  }
  const parsed = withdrawalFormSchema.safeParse({
    email: form.get('email'),
    client_name: form.get('client_name') ?? '',
    kind: form.get('kind'),
    channels: form.getAll('channels'),
    received_on: form.get('received_on'),
    received_via: form.get('received_via'),
    notes: form.get('notes') ?? '',
  })
  if (!parsed.success) return back('invalid')
  const v = parsed.data
  const at = receivedAt(v.received_on, new Date())
  if (!at) return back('invalid-date')

  const supabase = getServiceRoleClient()
  if (!supabase) return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })

  try {
    const { error } = await supabase.from('consent_withdrawals').insert({
      email: v.email,
      client_name: v.client_name || null,
      kind: v.kind,
      channels: v.kind === 'withdrawal' ? [] : v.channels,
      received_at: at,
      received_via: v.received_via,
      notes: v.notes || null,
      logged_by_id: access.viewer.id,
      logged_by_email: access.viewer.email,
    })
    if (error) {
      logError(`[staff/consent] withdrawal insert failed: ${safeDbError(error)}`)
      return back('error')
    }

    if (v.kind === 'withdrawal' || v.channels.includes('email')) {
      // Keep an earlier unsubscribe-link row as it is (its date and source are the record).
      const { error: suppressError } = await supabase
        .from('email_unsubscribes')
        .upsert({ email: v.email, source: 'staff' }, { onConflict: 'email', ignoreDuplicates: true })
      if (suppressError) {
        logError(`[staff/consent] email suppression failed after logging: ${safeDbError(suppressError)}`)
        return back('logged-email-failed')
      }
    }
    return back('logged')
  } catch (err) {
    logError(`[staff/consent] withdrawal error: ${err instanceof Error ? err.message : 'unknown'}`)
    return back('error')
  }
}
