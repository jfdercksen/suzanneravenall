import { describe, expect, it } from 'vitest'
import { ALLOWED_FILE, TrainingVideoFiles, trainingFileHeaders } from './TrainingVideoFiles'
import { TrainingVideos, validateBunnyVideoId } from './TrainingVideos'

type Fn = (args: never) => unknown
const req = (role: string | null) => ({ req: { user: role ? { id: 1, role } : null } }) as never
const validate = validateBunnyVideoId as (value: unknown, options?: unknown) => true | string
const GUID = '1a2b3c4d-1a2b-1a2b-1a2b-1a2b3c4d5e6f'

describe.each([
  ['TrainingVideos', TrainingVideos],
  ['TrainingVideoFiles', TrainingVideoFiles],
])('%s access (staff training page, 21 Dec 2026)', (_name, collection) => {
  const access = collection.access as Record<'create' | 'read' | 'update' | 'delete', Fn>

  it('lets Staff and Admin read', () => {
    for (const role of ['admin', 'staff']) expect(access.read(req(role))).toBe(true)
  })

  it('refuses Editors, members and visitors who are not signed in', () => {
    expect(access.read(req('editor'))).toBe(false)
    expect(access.read(req(null))).toBe(false)
  })

  it('lets only Admins add, change or remove', () => {
    for (const op of ['create', 'update', 'delete'] as const) {
      expect(access[op](req('admin'))).toBe(true)
      expect(access[op](req('staff'))).toBe(false)
      expect(access[op](req('editor'))).toBe(false)
      expect(access[op](req(null))).toBe(false)
    }
  })
})

describe('TrainingVideoFiles storage', () => {
  it('keeps the files outside public/, so they are never served as open static files', () => {
    const upload = TrainingVideoFiles.upload as { staticDir: string; mimeTypes: string[] }
    expect(upload.staticDir).toBe('./training-files')
    expect(upload.staticDir).not.toMatch(/public/)
    expect(upload.mimeTypes).toContain('video/mp4')
    expect(upload.mimeTypes).toContain('text/vtt')
  })

  it('keeps every file response out of shared caches', () => {
    const h = trainingFileHeaders({ headers: new Headers({ 'Content-Type': 'video/mp4' }) })
    expect(h.get('Cache-Control')).toBe('private, no-store')
    expect(h.get('Vary')).toBe('Cookie')
    expect(h.get('Content-Type')).toBe('video/mp4')
  })

  it('serves captions as text/vtt, which Payload reports as text/plain', () => {
    const h = trainingFileHeaders({ headers: new Headers({ 'Content-Type': 'text/plain' }) })
    expect(h.get('Content-Type')).toBe('text/vtt; charset=utf-8')
  })

  it('accepts only .mp4 and .vtt names', () => {
    expect(ALLOWED_FILE.test('a.mp4')).toBe(true)
    expect(ALLOWED_FILE.test('a.VTT')).toBe(true)
    expect(ALLOWED_FILE.test('notes.sh')).toBe(false)
    expect(ALLOWED_FILE.test('x.xhtml')).toBe(false)
  })
})

describe('validateBunnyVideoId (optional when a video file is chosen)', () => {
  it('accepts an empty Bunny ID when a video file is chosen', () => {
    expect(validate('', { siblingData: { videoFile: 7 } })).toBe(true)
    expect(validate(null, { siblingData: { videoFile: { id: 7 } } })).toBe(true)
  })

  it('asks for a file or an ID when both are missing', () => {
    expect(validate('', { siblingData: {} })).toMatch(/Choose a video file, or paste a Bunny video ID/)
    expect(validate(undefined)).toMatch(/Choose a video file/)
  })

  it('accepts a Bunny Stream video ID (a GUID), with surrounding spaces', () => {
    expect(validate(GUID, { siblingData: {} })).toBe(true)
    expect(validate(`  ${GUID.toUpperCase()} `, { siblingData: {} })).toBe(true)
  })

  it('refuses a URL or anything else typed as a Bunny ID', () => {
    expect(validate(`https://iframe.mediadelivery.net/embed/123/${GUID}`, { siblingData: {} })).toMatch(/not a Bunny video ID/)
    expect(validate('not-an-id', { siblingData: { videoFile: 7 } })).toMatch(/not a Bunny video ID/)
  })
})
