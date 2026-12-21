import path from 'path'
import { fileURLToPath } from 'url'
import { buildConfig } from 'payload'
import sharp from 'sharp'
import {
  lexicalEditor,
  HeadingFeature,
  BoldFeature,
  ItalicFeature,
  UnderlineFeature,
  StrikethroughFeature,
  InlineCodeFeature,
  LinkFeature,
  BlockquoteFeature,
  OrderedListFeature,
  UnorderedListFeature,
  ChecklistFeature,
  AlignFeature,
  IndentFeature,
  HorizontalRuleFeature,
  ParagraphFeature,
  UploadFeature,
} from '@payloadcms/richtext-lexical'
import { postgresAdapter } from '@payloadcms/db-postgres'

import { Users } from './src/collections/Users'
import { BlogPosts } from './src/collections/BlogPosts'
import { Programs } from './src/collections/Programs'
import { Testimonials } from './src/collections/Testimonials'
import { Pages } from './src/collections/Pages'
import { Media } from './src/collections/Media'
import { IntakeForms } from './src/collections/IntakeForms'
import { TrainingVideos } from './src/collections/TrainingVideos'
import { TrainingVideoFiles } from './src/collections/TrainingVideoFiles'
import { seedIntakeForms } from './src/seed/seedIntakeForms'
import { cmsOrigins } from './src/lib/cmsOrigins'
import { brevoEmailAdapter } from './src/lib/brevoEmail'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  serverURL: process.env.PAYLOAD_URL ?? '',

  // Bare origins, never the /cms path: a browser Origin has no path, so the
  // path form made Payload refuse the login cookie on every request (KI135).
  cors: cmsOrigins(process.env),
  csrf: cmsOrigins(process.env),

  admin: {
    user: 'users',
    theme: 'light',
    meta: {
      titleSuffix: '— Suzanne Ravenall CMS',
    },
  },

  collections: [Users, BlogPosts, Programs, Testimonials, Pages, Media, IntakeForms, TrainingVideos, TrainingVideoFiles],

  // Seeds the client's intake forms into an empty collection (never overwrites
  // the team's edits). Never throws: a missing table only logs.
  onInit: async (payload) => {
    await seedIntakeForms(payload)
  },

  editor: lexicalEditor({
    features: [
      ParagraphFeature(),
      HeadingFeature({ enabledHeadingSizes: ['h2', 'h3', 'h4'] }),
      BoldFeature(),
      ItalicFeature(),
      UnderlineFeature(),
      StrikethroughFeature(),
      InlineCodeFeature(),
      LinkFeature({}),
      BlockquoteFeature(),
      OrderedListFeature(),
      UnorderedListFeature(),
      ChecklistFeature(),
      AlignFeature(),
      IndentFeature(),
      HorizontalRuleFeature(),
      UploadFeature({ collections: { media: { fields: [{ name: 'alt', type: 'text' }] } } }),
      // CodeHighlightFeature (Monaco editor) intentionally excluded —
      // causes context initialisation crash in Payload 3.83.0 / Next.js 15.
    ],
  }),

  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL,
    },
    schemaName: 'payload',
  }),

  sharp,

  // "Forgot password" and any other CMS mail go through Brevo (11 Dec 2026).
  email: brevoEmailAdapter(),

  secret: process.env.PAYLOAD_SECRET ?? '',

  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },

  // Serve uploads from the /uploads path. 45 MB: staff training videos run
  // 3 to 10 MB today; nginx allows 50 MB (client_max_body_size).
  upload: {
    limits: {
      fileSize: 45_000_000,
    },
    // Without this a bigger file is cut off at the limit and saved as a broken
    // upload with a 201; refuse it with 413 instead.
    abortOnLimit: true,
    responseOnLimit: 'File too large: the limit is 45 MB.',
  },
})
