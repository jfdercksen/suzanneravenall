import { NextResponse } from 'next/server'
import { siteUrl } from '@/lib/email/site-url'
import { safeDbError } from '@/lib/consent/register-sources'
import { logError } from '@/lib/log'
import { getServiceRoleClient } from '@/lib/quiz/subscriber'
import { currentStaffAccess } from '@/lib/staff/current'
import { sameOrigin } from '@/lib/staff/same-origin'

/**
 * POST /api/staff/consent-withdrawals/<id>/actioned (form post from
 * /staff/consent): the team confirms a logged withdrawal or opt-out has been
 * carried out everywhere (their procedure: within 5 working days). Sets the
 * actioned date once; the table's trigger refuses any second change.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function back(done: string): NextResponse {
  return NextResponse.redirect(`${siteUrl()}/staff/consent?done=${done}`, 303)
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const access = await currentStaffAccess()
  if (access.status !== 'allowed') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = getServiceRoleClient()
  if (!supabase) return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })

  try {
    const { data, error } = await supabase
      .from('consent_withdrawals')
      .update({ actioned_at: new Date().toISOString(), actioned_by_email: access.viewer.email })
      .eq('id', id)
      .is('actioned_at', null)
      .select('id')
    if (error) {
      logError(`[staff/consent] actioned update failed: ${safeDbError(error)}`, undefined, { id })
      return back('error')
    }
    return back((data ?? []).length > 0 ? 'actioned' : 'already-actioned')
  } catch (err) {
    logError(`[staff/consent] actioned error: ${err instanceof Error ? err.message : 'unknown'}`, undefined, { id })
    return back('error')
  }
}
