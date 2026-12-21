import type { CollectionConfig, Validate } from 'payload'
import { canWatchTraining } from './TrainingVideoFiles'

/**
 * Staff training videos (21 Dec 2026). One record per video; the website's
 * /staff/training page lists the published ones by section and order, so a
 * new or replaced video needs no code change.
 *
 * Where the video lives (Johan, 21 Dec: our own server): upload the .mp4 and
 * its .vtt captions under Training video files and choose them here. A Bunny
 * Stream video ID still works instead of a file, for later; the file wins
 * when both are set. Replacing a video is choosing a new file.
 *
 * Read needs a Staff or Admin login: the website asks for the list with the
 * viewer's own CMS token, so the scripts are never public. Admins manage the
 * list (AiDa makes the videos); Staff only watch.
 */

// Keep in step with TRAINING_SECTIONS in apps/web/lib/staff/training.ts (a
// section missing there files its videos under "Getting started").
export const TRAINING_SECTIONS = [
  { label: 'Getting started', value: 'getting-started' },
  { label: 'The shop', value: 'shop' },
  { label: 'Bookings', value: 'bookings' },
  { label: 'The content system', value: 'content' },
] as const

// Bunny Stream video IDs are GUIDs.
const BUNNY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const hasValue = (value: unknown): boolean =>
  value !== null && value !== undefined && !(typeof value === 'string' && value.trim() === '')

/** Optional Bunny ID; required only when no video file is chosen. */
export const validateBunnyVideoId: Validate<string | null | undefined> = (value, options) => {
  const siblingData = (options as { siblingData?: Record<string, unknown> } | undefined)?.siblingData ?? {}
  if (typeof value !== 'string' || value.trim() === '') {
    return hasValue(siblingData.videoFile) ? true : 'Choose a video file, or paste a Bunny video ID.'
  }
  return BUNNY_ID_RE.test(value.trim())
    ? true
    : 'That is not a Bunny video ID. It looks like 1a2b3c4d-1a2b-1a2b-1a2b-1a2b3c4d5e6f (Bunny Stream, the video, Video ID).'
}

const role = (req: { user?: unknown }): unknown => (req.user as { role?: unknown } | null | undefined)?.role
const adminOnly = ({ req }: { req: { user?: unknown } }): boolean => role(req) === 'admin'

export const TrainingVideos: CollectionConfig = {
  slug: 'training-videos',
  labels: { singular: 'Training video', plural: 'Training videos' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'section', 'sortOrder', 'published', 'updatedAt'],
    description:
      'The videos on the staff training page (/staff/training). Upload the .mp4 and its .vtt captions under Training video files, then choose them here. To replace a video, choose the new file on the same record; the page shows it straight away.',
  },
  defaultSort: 'sortOrder',
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
      admin: { description: 'As staff see it, e.g. "The shop: sign in and find your way".' },
    },
    {
      type: 'row',
      fields: [
        { name: 'section', type: 'select', required: true, defaultValue: 'getting-started', options: [...TRAINING_SECTIONS] },
        {
          name: 'sortOrder',
          type: 'number',
          required: true,
          defaultValue: 10,
          admin: { description: 'Lower numbers come first within the section.' },
        },
        {
          name: 'published',
          type: 'checkbox',
          defaultValue: true,
          admin: { description: 'Off: hidden from the training page.' },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'videoFile',
          type: 'upload',
          relationTo: 'training-video-files',
          label: 'Video file (.mp4)',
          filterOptions: { mimeType: { equals: 'video/mp4' } },
        },
        {
          name: 'captionsFile',
          type: 'upload',
          relationTo: 'training-video-files',
          label: 'Captions (.vtt, optional)',
          filterOptions: { mimeType: { not_equals: 'video/mp4' } },
        },
      ],
    },
    {
      name: 'bunnyVideoId',
      type: 'text',
      label: 'Bunny video ID (only without a video file)',
      validate: validateBunnyVideoId,
      admin: { description: 'Leave empty when a video file is chosen above.' },
    },
    {
      name: 'summary',
      type: 'textarea',
      admin: { description: 'One or two sentences under the title: what the video shows.' },
    },
    {
      name: 'script',
      type: 'textarea',
      admin: {
        description: 'The narration script. Not shown on the page; kept for searching and for the staff help bot later.',
      },
    },
  ],
  access: {
    read: canWatchTraining,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
}
