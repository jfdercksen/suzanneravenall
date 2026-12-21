import { isBunnyVideoId, signBunnyEmbedUrl } from '@/lib/bunny/get-signed-url'
import { payloadBaseUrl } from '@/lib/intake/forms'

/**
 * The staff training videos (21 Dec 2026), from the CMS collection
 * "training-videos". The list is read with the viewer's own CMS token (the
 * collection is not public).
 *
 * Where a video plays from (Johan, 21 Dec: our own server): a file in the CMS
 * collection "training-video-files", played straight from
 * /cms/api/training-video-files/file/<name>. Payload checks the browser's own
 * CMS login cookie before it sends a byte, so a signed-out visitor or a member
 * gets nothing. A record with only a Bunny video ID plays through a signed
 * Bunny embed that expires after four hours.
 */

// Keep in step with TRAINING_SECTIONS in apps/payload/src/collections/TrainingVideos.ts.
export const TRAINING_SECTIONS = [
  { value: 'getting-started', label: 'Getting started' },
  { value: 'shop', label: 'The shop' },
  { value: 'bookings', label: 'Bookings' },
  { value: 'content', label: 'The content system' },
] as const

export type TrainingSection = (typeof TRAINING_SECTIONS)[number]['value']

/** The browser path of a training file; same site, so the CMS login cookie goes with it. */
export const TRAINING_FILE_PATH = '/cms/api/training-video-files/file/'

export type TrainingSource =
  | { kind: 'file'; videoPath: string; captionsPath: string | null }
  | { kind: 'bunny'; bunnyVideoId: string }

export interface TrainingVideo {
  id: string
  title: string
  section: TrainingSection
  sortOrder: number
  summary: string | null
  source: TrainingSource
  updatedAt: string | null
}

export type PlayableSource =
  | { kind: 'file'; videoPath: string; captionsPath: string | null }
  | { kind: 'bunny'; embedUrl: string }

export interface TrainingGroup {
  section: TrainingSection
  label: string
  videos: Array<Omit<TrainingVideo, 'source'> & { source: PlayableSource }>
}

const SECTION_VALUES = TRAINING_SECTIONS.map((s) => s.value) as readonly string[]

// Payload keeps spaces, brackets and other characters in upload names
// ("Shop - sign in (v2).mp4"), and encodeURIComponent makes any of them safe in
// the path. Refuse only what could leave the file folder: a slash, a
// backslash, "..", a control character, or a name that starts with a dot.
// eslint-disable-next-line no-control-regex
const SAFE_FILENAME_RE = /^[^./\\\x00-\x1f\x7f][^/\\\x00-\x1f\x7f]{0,254}$/

function str(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** The browser path of a populated upload, or null when it is missing, the wrong kind or an odd name. */
function filePath(raw: unknown, kind: 'video' | 'captions'): string | null {
  if (!raw || typeof raw !== 'object') return null
  const file = raw as Record<string, unknown>
  const filename = str(file.filename)
  const mimeType = str(file.mimeType) ?? ''
  if (!filename || !SAFE_FILENAME_RE.test(filename) || filename.includes('..')) return null
  if (kind === 'video' && mimeType !== 'video/mp4') return null
  if (kind === 'captions' && !/\.vtt$/i.test(filename)) return null
  return `${TRAINING_FILE_PATH}${encodeURIComponent(filename)}`
}

/** One CMS record (read with depth=1) as a video, or null when it is unpublished or has nothing to play. */
export function toTrainingVideo(raw: unknown): TrainingVideo | null {
  if (!raw || typeof raw !== 'object') return null
  const doc = raw as Record<string, unknown>
  if (doc.published === false) return null
  const id = typeof doc.id === 'number' || typeof doc.id === 'string' ? String(doc.id) : ''
  const title = str(doc.title)
  if (!id || !title) return null

  const videoPath = filePath(doc.videoFile, 'video')
  const bunnyVideoId = str(doc.bunnyVideoId)
  let source: TrainingSource
  if (videoPath) source = { kind: 'file', videoPath, captionsPath: filePath(doc.captionsFile, 'captions') }
  else if (bunnyVideoId && isBunnyVideoId(bunnyVideoId)) source = { kind: 'bunny', bunnyVideoId }
  else return null

  const section = typeof doc.section === 'string' && SECTION_VALUES.includes(doc.section) ? (doc.section as TrainingSection) : 'getting-started'
  const sortOrder = typeof doc.sortOrder === 'number' && Number.isFinite(doc.sortOrder) ? doc.sortOrder : Number(doc.sortOrder)
  return {
    id,
    title,
    section,
    sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
    summary: str(doc.summary),
    source,
    updatedAt: str(doc.updatedAt),
  }
}

/** Published videos, read with the viewer's CMS token. Throws when the CMS cannot be read. */
export async function fetchTrainingVideos(token: string, fetchImpl: typeof fetch = fetch): Promise<TrainingVideo[]> {
  const res = await fetchImpl(
    `${payloadBaseUrl()}/api/training-videos?limit=200&depth=1&sort=sortOrder&where[published][not_equals]=false`,
    {
      headers: { Authorization: `JWT ${token}`, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    },
  )
  if (!res.ok) throw new Error(`Payload training-videos answered HTTP ${res.status}`)
  const body = (await res.json()) as { docs?: unknown[] }
  return (body.docs ?? []).map(toTrainingVideo).filter((v): v is TrainingVideo => v !== null)
}

/** Sections in their fixed order, videos by sort order then title, empty sections left out. */
export function groupTrainingVideos(
  videos: TrainingVideo[],
  sign: (videoId: string) => string = (id) => signBunnyEmbedUrl(id),
): TrainingGroup[] {
  return TRAINING_SECTIONS.map(({ value, label }) => ({
    section: value,
    label,
    videos: videos
      .filter((v) => v.section === value)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title))
      .map((v) => {
        const source: PlayableSource =
          v.source.kind === 'file' ? v.source : { kind: 'bunny', embedUrl: sign(v.source.bunnyVideoId) }
        return { ...v, source }
      }),
  })).filter((g) => g.videos.length > 0)
}
