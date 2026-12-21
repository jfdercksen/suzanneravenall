/**
 * load-training-videos.ts: puts staff training videos on /staff/training
 * (21 Dec 2026). Reads /import/manifest.json and the files it names, uploads
 * each .mp4 (and its .vtt captions) to "Training video files" and creates the
 * "Training video" record pointing at them.
 *
 * DRY RUN BY DEFAULT: it checks every file and prints what it would do,
 * writing nothing. DRY_RUN=false writes. A title already on the list is
 * skipped, never changed (replace a video in the CMS instead), so a second
 * run adds nothing.
 *
 * Run on the box from infra/, with the folder mounted read-only at /import
 * (rebuild the tools image first if this script changed):
 *   docker compose --profile tools run --rm -v /tmp/training-import:/import:ro \
 *     [-e DRY_RUN=false] payload-tools npx payload run src/scripts/load-training-videos.ts
 *
 * manifest.json: [{ "title", "section", "sortOrder", "summary"?, "video", "captions"?, "script"? }]
 * where video, captions and script are file names inside /import (script is a
 * text file whose contents go in the record's script field).
 */

import fs from 'fs'
import path from 'path'
import { createScriptResult, installScriptResult } from './lib/scriptResult'

export {}

const IMPORT_DIR = process.env.IMPORT_DIR || '/import'
const DRY_RUN = process.env.DRY_RUN !== 'false'
const SECTIONS = ['getting-started', 'shop', 'bookings', 'content']
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/

interface Entry {
  title: string
  section: string
  sortOrder: number
  summary?: string
  video: string
  captions?: string
  script?: string
}

const result = createScriptResult('Not loaded: no result was reported. Check CMS, Training videos before trying again')
installScriptResult(result, 'Not loaded:')

function fileIn(name: string, ext: RegExp): string {
  if (!SAFE_NAME.test(name) || name.includes('..') || !ext.test(name)) throw new Error(`bad file name in manifest: ${name}`)
  const full = path.join(IMPORT_DIR, name)
  if (!fs.existsSync(full)) throw new Error(`missing file: ${name}`)
  // A link could point at any file in the container (its environment holds the secrets).
  if (!fs.lstatSync(full).isFile()) throw new Error(`not a plain file: ${name}`)
  return full
}

/**
 * The file handed to Payload with its type stated. With filePath alone Payload
 * cannot tell a .vtt's type (plain text has no signature), stores no mimeType
 * and refuses the record, after the video was already stored.
 */
function upload(full: string, mimetype: string): { data: Buffer; mimetype: string; name: string; size: number } {
  const data = fs.readFileSync(full)
  return { data, mimetype, name: path.basename(full), size: data.length }
}

function readManifest(): Entry[] {
  const raw = JSON.parse(fs.readFileSync(path.join(IMPORT_DIR, 'manifest.json'), 'utf8')) as unknown
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('manifest.json must be a non-empty list')
  return raw.map((item, i) => {
    const e = item as Partial<Entry>
    if (!e.title || typeof e.title !== 'string') throw new Error(`entry ${i + 1}: no title`)
    if (!e.section || !SECTIONS.includes(e.section)) throw new Error(`entry ${i + 1}: section must be one of ${SECTIONS.join(', ')}`)
    if (typeof e.sortOrder !== 'number' || !Number.isFinite(e.sortOrder)) throw new Error(`entry ${i + 1}: sortOrder must be a number`)
    if (!e.video || typeof e.video !== 'string') throw new Error(`entry ${i + 1}: no video`)
    return e as Entry
  })
}

try {
  result.step(`${DRY_RUN ? 'TRIAL RUN (writes nothing)' : 'LOADING'} from ${IMPORT_DIR}`)
  const entries = readManifest()
  for (const e of entries) {
    fileIn(e.video, /\.mp4$/i)
    if (e.captions) fileIn(e.captions, /\.vtt$/i)
    if (e.script) fileIn(e.script, /\.(md|txt)$/i)
  }
  result.step(`Manifest: ${entries.length} video(s), all files present`)

  result.step('Connecting to the CMS database...')
  const { getPayload } = await import('payload')
  const { default: config } = await import('../../payload.config')
  const payload = await getPayload({ config })

  let added = 0
  let skipped = 0
  for (const e of entries) {
    const existing = await payload.find({ collection: 'training-videos', where: { title: { equals: e.title } }, limit: 1, overrideAccess: true })
    if (existing.docs.length > 0) {
      skipped++
      result.step(`  SKIP (already on the list): ${e.title}`)
      continue
    }
    const sizeMb = (fs.statSync(fileIn(e.video, /\.mp4$/i)).size / 1_000_000).toFixed(1)
    const line = `${e.section} #${e.sortOrder} | ${e.title} | ${e.video} (${sizeMb} MB)${e.captions ? ` + ${e.captions}` : ', no captions'}`
    if (DRY_RUN) {
      result.step(`  WOULD ADD: ${line}`)
      continue
    }
    // Captions first, then the video, then the record; if a later step fails
    // the files stored so far are removed, so a rerun starts clean.
    const stored: (number | string)[] = []
    try {
      const captions = e.captions
        ? await payload.create({ collection: 'training-video-files', data: {}, file: upload(fileIn(e.captions, /\.vtt$/i), 'text/vtt'), overrideAccess: true })
        : null
      if (captions) stored.push(captions.id)
      const video = await payload.create({ collection: 'training-video-files', data: {}, file: upload(fileIn(e.video, /\.mp4$/i), 'video/mp4'), overrideAccess: true })
      stored.push(video.id)
      await payload.create({
        collection: 'training-videos',
        data: {
          title: e.title,
          section: e.section as 'getting-started' | 'shop' | 'bookings' | 'content',
          sortOrder: e.sortOrder,
          published: true,
          videoFile: video.id,
          captionsFile: captions?.id,
          summary: e.summary,
          script: e.script ? fs.readFileSync(fileIn(e.script, /\.(md|txt)$/i), 'utf8') : undefined,
        },
        overrideAccess: true,
      })
    } catch (err) {
      for (const id of stored) {
        await payload.delete({ collection: 'training-video-files', id, overrideAccess: true }).catch(() => undefined)
      }
      throw new Error(`${e.title}: ${err instanceof Error ? err.message : 'unknown error'} (files from this entry removed)`)
    }
    added++
    result.step(`  ADDED: ${line}`)
  }
  result.ok(
    DRY_RUN
      ? `Trial run done: ${entries.length - skipped} would be added, ${skipped} already there. Run again with DRY_RUN=false to load.`
      : `Loaded: ${added} added, ${skipped} already there. Open /staff/training to check.`,
  )
} catch (error: unknown) {
  result.fail(`Not loaded: ${error instanceof Error ? error.message : 'unknown error'}`)
}
process.exit(result.code())
