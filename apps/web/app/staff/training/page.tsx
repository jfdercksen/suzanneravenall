import type { Metadata } from 'next'
import { StaffGate } from '@/components/staff/StaffGate'
import { StaffHeader } from '@/components/staff/StaffHeader'
import { StaffSection } from '@/components/staff/StaffSection'
import { logError } from '@/lib/log'
import { currentPayloadToken, currentStaffAccess } from '@/lib/staff/current'
import { TRAINING_ROLES } from '@/lib/staff/payload-session'
import { fetchTrainingVideos, groupTrainingVideos, type TrainingGroup } from '@/lib/staff/training'

/**
 * /staff/training (21 Dec 2026): the team's training videos, by section, in
 * the order set in the CMS (Training videos). Staff and admins, the same CMS
 * login as the other staff pages. Videos play from our own server through
 * the CMS, which checks the viewer's CMS login before sending any of the file
 * (a record with only a Bunny ID plays through a 4-hour signed Bunny link).
 * No client data on this page.
 */
export const metadata: Metadata = {
  title: 'Staff training',
  robots: { index: false, follow: false },
  referrer: 'same-origin',
}

export const dynamic = 'force-dynamic'

function updatedLabel(iso: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short', year: 'numeric' }).format(date)
}

export default async function StaffTraining() {
  const access = await currentStaffAccess(TRAINING_ROLES)
  if (access.status !== 'allowed') {
    return (
      <StaffSection>
        <StaffHeader title="Staff training" />
        <StaffGate access={access} forbiddenReason="does not have the Staff or Admin role, so it cannot open the training videos." />
      </StaffSection>
    )
  }

  let groups: TrainingGroup[] | null = null
  const token = await currentPayloadToken()
  if (token) {
    try {
      groups = groupTrainingVideos(await fetchTrainingVideos(token))
    } catch (error) {
      logError(`[staff/training] list failed: ${error instanceof Error ? error.message : 'unknown'}`)
    }
  }

  return (
    <StaffSection>
      <StaffHeader title="Staff training" viewer={access.viewer} note="Short videos on running the website. Watch them in order the first time." />

      {groups === null ? (
        <p className="text-brand-ink">The training videos cannot be shown right now. Please try again in a few minutes.</p>
      ) : groups.length === 0 ? (
        <p className="text-brand-ink">No training videos have been published yet.</p>
      ) : (
        <>
          <nav aria-label="Sections" className="mb-12 flex flex-wrap gap-3">
            {groups.map((group) => (
              <a
                key={group.section}
                href={`#${group.section}`}
                className="border border-brand-border bg-white px-4 py-2 text-sm font-medium text-brand-ink transition-all duration-300 hover:bg-brand-sand"
              >
                {group.label}
              </a>
            ))}
          </nav>

          {groups.map((group) => (
            <section key={group.section} id={group.section} aria-labelledby={`${group.section}-heading`} className="mb-16 scroll-mt-24">
              <h2 id={`${group.section}-heading`} className="mb-6 text-2xl font-medium tracking-tight text-brand-ink">
                {group.label}
              </h2>
              <ol className="grid gap-10 lg:grid-cols-2">
                {group.videos.map((video) => {
                  const updated = updatedLabel(video.updatedAt)
                  return (
                    <li key={video.id} className="border border-brand-border bg-white">
                      <div className="relative w-full aspect-video bg-brand-primary-900">
                        {video.source.kind === 'file' ? (
                          // Same-site file: the browser sends the CMS login cookie, and Payload
                          // checks it before sending any of the video.
                          <video
                            controls
                            preload="metadata"
                            playsInline
                            controlsList="nodownload"
                            aria-label={video.title}
                            className="absolute inset-0 h-full w-full"
                          >
                            <source src={video.source.videoPath} type="video/mp4" />
                            {video.source.captionsPath && (
                              <track kind="captions" src={video.source.captionsPath} srcLang="en" label="English" />
                            )}
                          </video>
                        ) : (
                          <iframe
                            src={video.source.embedUrl}
                            title={video.title}
                            loading="lazy"
                            allow="accelerometer; gyroscope; encrypted-media; picture-in-picture; fullscreen"
                            allowFullScreen
                            referrerPolicy="strict-origin-when-cross-origin"
                            className="absolute inset-0 h-full w-full border-0"
                          />
                        )}
                      </div>
                      <div className="p-5">
                        <h3 className="mb-2 text-lg font-medium text-brand-ink">{video.title}</h3>
                        {video.summary && <p className="mb-2 text-sm leading-relaxed text-brand-ink">{video.summary}</p>}
                        {updated && <p className="text-xs text-brand-muted">Updated {updated}</p>}
                      </div>
                    </li>
                  )
                })}
              </ol>
            </section>
          ))}
        </>
      )}
    </StaffSection>
  )
}
