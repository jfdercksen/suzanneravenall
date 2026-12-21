import type { Access, CollectionConfig } from 'payload'

/**
 * The staff training video files and their captions (21 Dec 2026, Johan: host
 * them on our own server). Kept in ./training-files, OUTSIDE public/, so Next
 * never serves them as open static files: the only way to a file is Payload's
 * /cms/api/training-video-files/file/<name>, which checks the read access
 * below against the visitor's CMS login first. Staff and Admin may watch;
 * only Admins upload, replace or delete.
 *
 * A Training video record points at one video file and, optionally, one
 * captions file (.vtt) from here.
 */

const role = (req: { user?: unknown }): unknown => (req.user as { role?: unknown } | null | undefined)?.role

// The same roles as TRAINING_ROLES in apps/web/lib/staff/payload-session.ts.
export const canWatchTraining: Access = ({ req }) => role(req) === 'staff' || role(req) === 'admin'
const adminOnly: Access = ({ req }) => role(req) === 'admin'

/**
 * Headers on every file response. The read check above runs inside Payload,
 * so a shared cache (Cloudflare, a company proxy) that kept a copy would hand
 * the video to anyone: private, no-store keeps every copy out of shared caches.
 * Payload reports a .vtt as text/plain (it has no vtt entry), and some browsers
 * refuse captions that are not text/vtt; this collection holds only mp4 and
 * vtt, so text/plain here is always captions.
 */
export function trainingFileHeaders({ headers }: { headers: Headers }): Headers {
  headers.set('Cache-Control', 'private, no-store')
  headers.set('Vary', 'Cookie')
  headers.set('X-Content-Type-Options', 'nosniff')
  if ((headers.get('Content-Type') || '').startsWith('text/plain')) headers.set('Content-Type', 'text/vtt; charset=utf-8')
  return headers
}

/** Only .mp4 and .vtt names; anything else is refused before it is stored. */
export const ALLOWED_FILE = /\.(mp4|vtt)$/i

export const TrainingVideoFiles: CollectionConfig = {
  slug: 'training-video-files',
  labels: { singular: 'Training video file', plural: 'Training video files' },
  admin: {
    useAsTitle: 'filename',
    description:
      'Video files (.mp4) and captions (.vtt) for the staff training page. Only signed-in Staff and Admins can open them. Upload here, then choose the file on the Training video record.',
  },
  upload: {
    staticDir: './training-files',
    // .vtt is plain text, which some browsers and file checks report as text/plain.
    mimeTypes: ['video/mp4', 'text/vtt', 'text/plain'],
    focalPoint: false,
    crop: false,
    modifyResponseHeaders: trainingFileHeaders,
  },
  hooks: {
    beforeOperation: [
      ({ operation, req, args }) => {
        if (operation !== 'create' && operation !== 'update') return args
        const name = req.file?.name
        if (name && !ALLOWED_FILE.test(name)) throw new Error('Only .mp4 videos and .vtt captions can be uploaded here.')
        return args
      },
    ],
  },
  fields: [],
  access: {
    read: canWatchTraining,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
}
