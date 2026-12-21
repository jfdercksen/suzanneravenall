import { isBunnyVideoId, signBunnyEmbedUrl } from '@/lib/bunny/get-signed-url'
import { payloadBaseUrl } from '@/lib/intake/forms'

/**
 * The staff training videos (21 Dec 2026), from the CMS collection
 * "training-videos". The list is read with the viewer's own CMS token (the
 * collection is not public), and each video gets a signed Bunny embed URL
 * that expires after four hours.
 */

// Keep in step with TRAINING_SECTIONS in apps/payload/src/collections/TrainingVideos.ts.
export const TRAINING_SECTIONS = [
  { value: 'getting-started', label: 'Getting started' },
  { value: 'shop', label: 'The shop' },
  { value: 'bookings', label: 'Bookings' },
  { value: 'content', label: 'The content system' },
] as const

export type TrainingSection = (typeof TRAINING_SECTIONS)[number]['value']

export interface TrainingVideo {
  id: string
  title: string
  section: TrainingSection
  sortOrder: number
  summary: string | null
  bunnyVideoId: string
  updatedAt: string | null
}

export interface TrainingGroup {
  section: TrainingSection
  label: string
  videos: Array<TrainingVideo & { embedUrl: string }>
}

const SECTION_VALUES = TRAINING_SECTIONS.map((s) => s.value) as readonly string[]

function str(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** One CMS record as a video, or null when it is unpublished or unusable. */
export function toTrainingVideo(raw: unknown): TrainingVideo | null {
  if (!raw || typeof raw !== 'object') return null
  const doc = raw as Record<string, unknown>
  if (doc.published === false) return null
  const id = typeof doc.id === 'number' || typeof doc.id === 'string' ? String(doc.id) : ''
  const title = str(doc.title)
  const bunnyVideoId = str(doc.bunnyVideoId)
  if (!id || !title || !bunnyVideoId || !isBunnyVideoId(bunnyVideoId)) return null
  const section = typeof doc.section === 'string' && SECTION_VALUES.includes(doc.section) ? (doc.section as TrainingSection) : 'getting-started'
  const sortOrder = typeof doc.sortOrder === 'number' && Number.isFinite(doc.sortOrder) ? doc.sortOrder : Number(doc.sortOrder)
  return {
    id,
    title,
    section,
    sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
    summary: str(doc.summary),
    bunnyVideoId,
    updatedAt: str(doc.updatedAt),
  }
}

/** Published videos, read with the viewer's CMS token. Throws when the CMS cannot be read. */
export async function fetchTrainingVideos(token: string, fetchImpl: typeof fetch = fetch): Promise<TrainingVideo[]> {
  const res = await fetchImpl(
    `${payloadBaseUrl()}/api/training-videos?limit=200&depth=0&sort=sortOrder&where[published][not_equals]=false`,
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
      .map((v) => ({ ...v, embedUrl: sign(v.bunnyVideoId) })),
  })).filter((g) => g.videos.length > 0)
}
