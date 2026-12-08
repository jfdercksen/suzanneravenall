import { NextResponse } from 'next/server'
import { z } from 'zod'
import { buildRegister, registerCsv } from '@/lib/consent/register'
import { loadRegister, safeDbError } from '@/lib/consent/register-sources'
import { logError } from '@/lib/log'
import { getServiceRoleClient } from '@/lib/quiz/subscriber'
import { currentStaffAccess } from '@/lib/staff/current'

/**
 * GET /api/staff/consent-register?q=<name or email>: the POPIA Consent
 * Register as one spreadsheet (CSV that opens in Excel). Staff role only.
 * Each download is logged in consent_register_downloads BEFORE the file is
 * sent; if that log cannot be written, nothing is sent. A register with a
 * source that failed to load is refused too, never sent incomplete.
 */
export const dynamic = 'force-dynamic'

const querySchema = z.object({ q: z.string().max(200).default('') })

function sastDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(now)
}

export async function GET(request: Request) {
  const access = await currentStaffAccess()
  if (access.status !== 'allowed') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = querySchema.safeParse({ q: new URL(request.url).searchParams.get('q') ?? '' })
  if (!parsed.success) return NextResponse.json({ error: 'Invalid search' }, { status: 422 })
  const search = parsed.data.q.trim()

  const supabase = getServiceRoleClient()
  if (!supabase) return NextResponse.json({ error: 'Server configuration error' }, { status: 500 })

  try {
    const { rows, failed } = await loadRegister(supabase)
    if (failed.length > 0) {
      logError('[staff/consent] register incomplete, download refused', undefined, { failed: failed.join(',') })
      return NextResponse.json({ error: `The register could not be read in full (${failed.join(', ')}). Try again shortly.` }, { status: 503 })
    }
    const register = buildRegister(rows, search)

    const { error } = await supabase.from('consent_register_downloads').insert({
      viewer_id: access.viewer.id,
      viewer_email: access.viewer.email,
      viewer_role: access.viewer.role,
      // Whether it was filtered, not the name or email searched: this log is append-only.
      search: search ? '(filtered)' : '',
      row_count: register.length,
    })
    if (error) {
      logError(`[staff/consent] download log failed, download refused: ${safeDbError(error)}`)
      return NextResponse.json({ error: 'The download could not be logged, so it was not sent.' }, { status: 503 })
    }

    const name = `consent-register-${sastDate(new Date())}${search ? '-filtered' : ''}.csv`
    return new NextResponse(registerCsv(register), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
      },
    })
  } catch (err) {
    logError(`[staff/consent] download error: ${err instanceof Error ? err.message : 'unknown'}`)
    return NextResponse.json({ error: 'The register could not be built.' }, { status: 500 })
  }
}
