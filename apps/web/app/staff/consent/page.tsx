import type { Metadata } from 'next'
import { StaffGate } from '@/components/staff/StaffGate'
import { StaffHeader } from '@/components/staff/StaffHeader'
import { StaffSection } from '@/components/staff/StaffSection'
import { MARKETING_CHANNEL_LABELS, MARKETING_CHANNELS } from '@/lib/consent/marketing'
import { buildRegister, RECEIVED_VIA_LABELS, sastStamp, type RegisterRow } from '@/lib/consent/register'
import { loadRegister, type RegisterLoad, type WithdrawalRecord } from '@/lib/consent/register-sources'
import { actionDueBy } from '@/lib/consent/withdrawal'
import { logError } from '@/lib/log'
import { getServiceRoleClient } from '@/lib/quiz/subscriber'
import { currentStaffAccess } from '@/lib/staff/current'

/**
 * /staff/consent: the POPIA Consent Register (go-live gate G10, 8 Dec 2026).
 * One spreadsheet of every recorded consent, marketing choice, opt-out and
 * withdrawal (orders and every form), the latest rows on screen, and the form
 * the team uses to log a withdrawal or opt-out that reached them another way,
 * with its received and actioned dates (their procedure: within 5 working
 * days). Staff role only, the same CMS login as the other staff pages.
 * ?q= carries a name or email, so plain anchors and GET forms only (full
 * loads), and the path is in the analytics sanitiser and kept out of Clarity.
 */
export const metadata: Metadata = {
  title: 'Consent Register',
  robots: { index: false, follow: false },
  // same-origin, not no-referrer: the form posts need this site's Origin (KI138).
  referrer: 'same-origin',
}

export const dynamic = 'force-dynamic'

const SHOWN = 200

const DONE: Record<string, string> = {
  logged: 'Logged. It shows under "Open withdrawals and opt-outs" until marked actioned.',
  'logged-email-failed': 'Logged, but marketing email could not be stopped automatically. Tell Johan, and remove the address from the mailing list by hand.',
  actioned: 'Marked as actioned.',
  'already-actioned': 'That one was already marked as actioned.',
  invalid: 'Not logged: check the email address, and for a marketing opt-out tick at least one channel.',
  'invalid-date': 'Not logged: the date received must be a real date, not in the future and within the last two years.',
  error: 'Not saved: something went wrong. Please try again.',
}

const SOURCE_LABEL: Record<string, string> = {
  orders: 'orders',
  forms: 'website forms',
  diagnostics: 'diagnostics',
  intake: 'intake forms',
  'sign-ups': 'portal sign-ups',
  unsubscribes: 'unsubscribes',
  withdrawals: 'logged withdrawals',
}

const FIELD = 'w-full border border-brand-border bg-white px-3 py-2 text-brand-ink'
const BUTTON = 'inline-block bg-brand-accent-600 px-5 py-2.5 text-sm font-medium text-white transition-all duration-300 hover:bg-brand-accent-700'

function todaySast(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(new Date())
}

interface PageProps {
  searchParams: Promise<{ q?: string | string[]; done?: string | string[] }>
}

export default async function StaffConsentRegister({ searchParams }: PageProps) {
  const access = await currentStaffAccess()
  if (access.status !== 'allowed') {
    return (
      <StaffSection>
        <StaffHeader title="Consent Register" />
        <StaffGate access={access} />
      </StaffSection>
    )
  }

  const params = await searchParams
  const q = (typeof params.q === 'string' ? params.q : '').trim().slice(0, 200)
  const done = typeof params.done === 'string' ? DONE[params.done] : undefined

  const supabase = getServiceRoleClient()
  let load: RegisterLoad | null = null
  let withdrawals: WithdrawalRecord[] | null = null
  if (supabase) {
    try {
      load = await loadRegister(supabase)
      withdrawals = load.withdrawals
    } catch (error) {
      logError(`[staff/consent] page load failed: ${error instanceof Error ? error.message : 'unknown'}`)
    }
  }

  const rows: RegisterRow[] = load ? buildRegister(load.rows, q) : []
  const open = (withdrawals ?? []).filter((w) => !w.actioned_at).sort((a, b) => a.received_at.localeCompare(b.received_at))
  const now = Date.now()
  const downloadHref = `/api/staff/consent-register${q ? `?q=${encodeURIComponent(q)}` : ''}`

  return (
    <StaffSection>
      <StaffHeader title="Consent Register" viewer={access.viewer} />

      {done && <p className="mb-8 border border-brand-border bg-white px-4 py-3 text-brand-ink">{done}</p>}

      {load === null ? (
        <p className="mb-8 text-brand-ink">The register cannot be shown right now.</p>
      ) : load.failed.length > 0 ? (
        <p className="mb-8 border border-red-600 bg-red-50 px-4 py-3 text-red-700">
          Incomplete: {load.failed.map((s) => SOURCE_LABEL[s] ?? s).join(', ')} could not be read, so the download is off until they can. Try again in a few
          minutes.
        </p>
      ) : null}

      <div className="mb-12 flex flex-col gap-4 sm:flex-row sm:items-end">
        <form method="get" action="/staff/consent" className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex-1 text-sm text-brand-ink">
            <span className="mb-1 block font-medium">Find a client (name or email)</span>
            <input type="search" name="q" defaultValue={q} maxLength={200} className={FIELD} />
          </label>
          <button type="submit" className={BUTTON}>
            Search
          </button>
        </form>
        {load && load.failed.length === 0 && (
          // eslint-disable-next-line @next/next/no-html-link-for-pages -- a file download, and a full load keeps ?q= out of client-side analytics
          <a href={downloadHref} className={BUTTON}>
            Download spreadsheet{q ? ' (this search)' : ''}
          </a>
        )}
      </div>

      <h2 className="mb-4 text-2xl font-medium tracking-tight text-brand-ink">Open withdrawals and opt-outs</h2>
      {withdrawals === null ? (
        <p className="mb-12 text-brand-ink">Cannot be shown right now.</p>
      ) : open.length === 0 ? (
        <p className="mb-12 text-brand-ink">None open.</p>
      ) : (
        <ul className="mb-12 divide-y divide-brand-border border-y border-brand-border">
          {open.map((w) => {
            const due = actionDueBy(w.received_at)
            const overdue = due.getTime() < now
            return (
              <li key={w.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="block font-medium text-brand-ink">
                    {w.client_name ? `${w.client_name} (${w.email})` : w.email}
                  </span>
                  <span className="block text-sm text-brand-muted">
                    {w.kind === 'withdrawal'
                      ? 'Withdrawal of consent (all processing and marketing)'
                      : `Marketing opt-out: ${(w.channels ?? []).map((c) => MARKETING_CHANNEL_LABELS[c as keyof typeof MARKETING_CHANNEL_LABELS] ?? c).join(', ')}`}
                    {' · '}received {sastStamp(w.received_at).slice(0, 10)} by {RECEIVED_VIA_LABELS[w.received_via as keyof typeof RECEIVED_VIA_LABELS] ?? w.received_via}
                  </span>
                  <span className={`block text-sm ${overdue ? 'font-medium text-red-700' : 'text-brand-muted'}`}>
                    {overdue ? 'Overdue: was due' : 'Due by'} {sastStamp(due.toISOString()).slice(0, 10)}
                  </span>
                </div>
                <form method="post" action={`/api/staff/consent-withdrawals/${w.id}/actioned`}>
                  <button type="submit" className={BUTTON}>
                    Mark actioned
                  </button>
                </form>
              </li>
            )
          })}
        </ul>
      )}

      <h2 className="mb-4 text-2xl font-medium tracking-tight text-brand-ink">Log a withdrawal or opt-out</h2>
      <p className="mb-4 text-sm text-brand-muted">
        For requests that reached the team by email, phone, WhatsApp, SMS or in person. Logging a withdrawal, or an opt-out that includes email, stops
        marketing email at once. WhatsApp and SMS lists are updated by hand; mark it actioned when everything is done.
      </p>
      <form method="post" action="/api/staff/consent-withdrawals" className="mb-16 grid gap-4 border border-brand-border bg-white p-6 sm:grid-cols-2">
        <label className="text-sm text-brand-ink">
          <span className="mb-1 block font-medium">Client email</span>
          <input type="email" name="email" required maxLength={320} className={FIELD} />
        </label>
        <label className="text-sm text-brand-ink">
          <span className="mb-1 block font-medium">Client name (optional)</span>
          <input type="text" name="client_name" maxLength={200} className={FIELD} />
        </label>
        <fieldset className="text-sm text-brand-ink">
          <legend className="mb-1 font-medium">What they asked for</legend>
          <label className="mb-1 flex items-center gap-2">
            <input type="radio" name="kind" value="marketing_opt_out" required defaultChecked /> Stop marketing (tick the channels)
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="kind" value="withdrawal" /> Withdraw consent altogether
          </label>
        </fieldset>
        <fieldset className="text-sm text-brand-ink">
          <legend className="mb-1 font-medium">Marketing channels (for an opt-out)</legend>
          {MARKETING_CHANNELS.map((c) => (
            <label key={c} className="mb-1 flex items-center gap-2">
              <input type="checkbox" name="channels" value={c} /> {MARKETING_CHANNEL_LABELS[c]}
            </label>
          ))}
        </fieldset>
        <label className="text-sm text-brand-ink">
          <span className="mb-1 block font-medium">Date received</span>
          <input type="date" name="received_on" required defaultValue={todaySast()} max={todaySast()} className={FIELD} />
        </label>
        <label className="text-sm text-brand-ink">
          <span className="mb-1 block font-medium">Received by</span>
          <select name="received_via" required defaultValue="email" className={FIELD}>
            {Object.entries(RECEIVED_VIA_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-brand-ink sm:col-span-2">
          <span className="mb-1 block font-medium">Notes (optional, no health information)</span>
          <textarea name="notes" maxLength={2000} rows={3} className={FIELD} />
        </label>
        <div className="sm:col-span-2">
          <button type="submit" className={BUTTON}>
            Log it
          </button>
        </div>
      </form>

      <h2 className="mb-2 text-2xl font-medium tracking-tight text-brand-ink">{q ? `Records for "${q}"` : 'Latest records'}</h2>
      <p className="mb-4 text-sm text-brand-muted">
        {rows.length === 0
          ? 'No records.'
          : rows.length > SHOWN
            ? `${rows.length} records; the newest ${SHOWN} are shown. The spreadsheet has them all, with every column.`
            : `${rows.length} record(s). The spreadsheet has every column.`}
      </p>
      {rows.length > 0 && (
        <div className="overflow-x-auto border border-brand-border bg-white">
          <table className="w-full text-left text-sm text-brand-ink">
            <thead className="border-b border-brand-border bg-brand-sand">
              <tr>
                <th className="px-3 py-2 font-medium">When (SAST)</th>
                <th className="px-3 py-2 font-medium">Client</th>
                <th className="px-3 py-2 font-medium">Event</th>
                <th className="px-3 py-2 font-medium">Where</th>
                <th className="px-3 py-2 font-medium">Terms</th>
                <th className="px-3 py-2 font-medium">Marketing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-border">
              {rows.slice(0, SHOWN).map((r) => (
                <tr key={`${r.reference}-${r.at}-${r.event}`}>
                  <td className="whitespace-nowrap px-3 py-2">{sastStamp(r.at)}</td>
                  <td className="px-3 py-2">
                    <span className="block">{r.client}</span>
                    {r.client !== r.email && <span className="block text-brand-muted">{r.email}</span>}
                  </td>
                  <td className="px-3 py-2">{r.event}</td>
                  <td className="px-3 py-2">{r.source}</td>
                  <td className="px-3 py-2">{r.termsAccepted ? `Yes (${r.termsVersion})` : ''}</td>
                  <td className="px-3 py-2">
                    {r.marketingOptIn === 'Yes' ? `Yes: ${r.channels}` : r.marketingOptIn === 'No' ? `No${r.channels && r.channels !== 'All' ? ` (${r.channels})` : ''}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </StaffSection>
  )
}
