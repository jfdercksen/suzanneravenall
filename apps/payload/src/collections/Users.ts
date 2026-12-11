import type { Access, CollectionConfig, FieldAccess } from 'payload'
import { RESET_SUBJECT, resetEmailHtml, resetLink } from '../lib/resetEmail'

const isAdmin = (role: unknown): boolean => role === 'admin'

/**
 * Admins edit every user; anyone else only their own record, so a team member
 * can change their own password (11 Dec 2026, staff logins for Shayna and
 * Carla). The role field stays admin-only, so nobody raises their own access.
 */
const adminOrSelf: Access = ({ req }) => {
  if (!req.user) return false
  if (isAdmin(req.user.role)) return true
  return { id: { equals: req.user.id } }
}

const adminOnlyField: FieldAccess = ({ req }) => isAdmin(req.user?.role)

export const Users: CollectionConfig = {
  slug: 'users',
  admin: {
    useAsTitle: 'email',
  },
  auth: {
    forgotPassword: {
      // Our own link: Payload's drops the /cms prefix (see lib/resetEmail.ts).
      generateEmailHTML: (args) => {
        const token = args?.token ?? ''
        const link = resetLink(process.env.PAYLOAD_URL, token)
        const name = (args?.user as { name?: string } | undefined)?.name
        if (!link) {
          // Never throw here: an error only for known addresses would tell a
          // stranger who has a login. Log it and send a mail without a link.
          console.error('[cms reset] PAYLOAD_URL is not a usable address; reset mail sent without a link')
          return resetEmailHtml(null, name)
        }
        return resetEmailHtml(link, name)
      },
      generateEmailSubject: () => RESET_SUBJECT,
    },
  },
  fields: [
    {
      // Payload merges this into its own email field (validation, unique,
      // lowercasing stay). Only an admin changes an address: otherwise a stolen
      // staff session could move the reset mail to another inbox.
      name: 'email',
      type: 'email',
      required: true,
      unique: true,
      access: {
        update: adminOnlyField,
      },
    },
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'role',
      type: 'select',
      options: [
        { label: 'Admin', value: 'admin' },
        { label: 'Editor', value: 'editor' },
        // The only role that may read quiz and intake answers on the website's
        // /staff/submissions pages (POPIA, KI125). Admins and editors cannot.
        { label: 'Staff (reads quiz and intake answers)', value: 'staff' },
      ],
      defaultValue: 'editor',
      required: true,
      access: {
        update: adminOnlyField,
      },
    },
  ],
  access: {
    // Nothing relates to users, so non-admins need only their own record.
    read: adminOrSelf,
    create: ({ req }) => isAdmin(req.user?.role),
    update: adminOrSelf,
    delete: ({ req }) => isAdmin(req.user?.role),
  },
}
