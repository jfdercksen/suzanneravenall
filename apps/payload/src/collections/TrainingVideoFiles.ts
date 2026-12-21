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
  },
  fields: [],
  access: {
    read: canWatchTraining,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
}
