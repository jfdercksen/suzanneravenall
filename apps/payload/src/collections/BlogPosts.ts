import type { CollectionConfig, Access } from 'payload'

const roleOf = (user: unknown): string | undefined => (user as { role?: string } | null)?.role

const isAdmin: Access = ({ req: { user } }) => roleOf(user) === 'admin'

/**
 * Admins and the Staff role write blog posts (Johan, 14 Dec 2026: Shayna and
 * Carla edit the blog themselves). Deleting stays admin-only.
 */
const isAdminOrStaff: Access = ({ req: { user } }) => {
  const role = roleOf(user)
  return role === 'admin' || role === 'staff'
}

export const BlogPosts: CollectionConfig = {
  slug: 'blog-posts',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'author', 'isPublished', 'publishedAt'],
  },
  fields: [
    // ── Core content ────────────────────────────────────────────────────────
    {
      name: 'title',
      type: 'text',
      label: 'Title',
      required: true,
    },
    {
      name: 'slug',
      type: 'text',
      label: 'Slug',
      required: true,
      unique: true,
      admin: {
        description: 'URL-safe identifier — auto-generated from title, editable.',
      },
      hooks: {
        beforeValidate: [
          ({ data, value }) => {
            // Auto-generate slug from title if not manually set
            if (!value && data?.title) {
              return (data.title as string)
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '')
            }
            return value
          },
        ],
      },
    },
    {
      name: 'content',
      type: 'richText',
      label: 'Content',
    },
    {
      name: 'featuredImage',
      type: 'upload',
      relationTo: 'media',
      label: 'Featured Image',
    },
    {
      name: 'author',
      type: 'text',
      label: 'Author',
    },
    {
      name: 'publishedAt',
      type: 'date',
      label: 'Published At',
      admin: {
        date: {
          pickerAppearance: 'dayAndTime',
        },
        description: 'Leave empty to use the moment you first tick Published.',
      },
      hooks: {
        // The blog sorts by this date; a post published without one would
        // land out of order, so the first publish fills it in.
        beforeChange: [
          ({ value, siblingData }) => {
            if (!value && siblingData?.isPublished === true) return new Date().toISOString()
            return value
          },
        ],
      },
    },
    {
      name: 'isPublished',
      type: 'checkbox',
      label: 'Published',
      defaultValue: false,
    },
    // ── SEO ─────────────────────────────────────────────────────────────────
    {
      name: 'seoTitle',
      type: 'text',
      label: 'SEO Title',
      admin: {
        description: 'Overrides the page title in search results. 50–60 characters recommended.',
      },
    },
    {
      name: 'seoDescription',
      type: 'textarea',
      label: 'SEO Description',
      admin: {
        description: 'Meta description shown in search results. 150–160 characters recommended.',
      },
    },
    // ── Taxonomy ─────────────────────────────────────────────────────────────
    {
      name: 'tags',
      type: 'array',
      label: 'Tags',
      fields: [
        {
          name: 'tag',
          type: 'text',
          required: true,
        },
      ],
    },
  ],
  access: {
    // Public can read published posts; authenticated users see all
    read: ({ req: { user } }) => {
      if (user) return true
      return {
        isPublished: {
          equals: true,
        },
      }
    },
    create: isAdminOrStaff,
    update: isAdminOrStaff,
    delete: isAdmin,
  },
}
