import type { Access, CollectionConfig, Validate } from 'payload'

/**
 * Staff training videos (21 Dec 2026). One record per video; the website's
 * /staff/training page lists the published ones by section and order, so a
 * new or replaced video needs no code change: upload it to the Bunny Stream
 * library (with its captions), then paste the video ID here. Replacing a
 * video is pasting the new ID into the same record.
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

export const validateBunnyVideoId: Validate<string | null | undefined> = (value) => {
  if (typeof value !== 'string' || value.trim() === '') return 'Paste the video ID from Bunny Stream.'
  return BUNNY_ID_RE.test(value.trim())
    ? true
    : 'That is not a Bunny video ID. It looks like 1a2b3c4d-1a2b-1a2b-1a2b-1a2b3c4d5e6f (Bunny Stream, the video, Video ID).'
}

const role = (req: { user?: unknown }): unknown => (req.user as { role?: unknown } | null | undefined)?.role

// The same roles as TRAINING_ROLES in apps/web/lib/staff/payload-session.ts.
const watcher: Access = ({ req }) => role(req) === 'staff' || role(req) === 'admin'
const adminOnly: Access = ({ req }) => role(req) === 'admin'

export const TrainingVideos: CollectionConfig = {
  slug: 'training-videos',
  labels: { singular: 'Training video', plural: 'Training videos' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'section', 'sortOrder', 'published', 'updatedAt'],
    description:
      'The videos on the staff training page (/staff/training). Upload the video and its captions to Bunny Stream first, then paste its video ID here. To replace a video, paste the new ID into the same record; the page shows it straight away.',
  },
  defaultSort: 'sortOrder',
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
      admin: { description: 'As staff see it, e.g. "1.1 Sign in and find your way".' },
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
      name: 'bunnyVideoId',
      type: 'text',
      required: true,
      label: 'Bunny video ID',
      validate: validateBunnyVideoId,
      admin: { description: 'Bunny Stream, open the video, copy "Video ID".' },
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
    read: watcher,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
}
