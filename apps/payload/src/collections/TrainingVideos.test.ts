import { describe, expect, it } from 'vitest'
import { TrainingVideos, validateBunnyVideoId } from './TrainingVideos'

type Fn = (args: never) => unknown
const req = (role: string | null) => ({ req: { user: role ? { id: 1, role } : null } }) as never
const access = TrainingVideos.access as Record<'create' | 'read' | 'update' | 'delete', Fn>
const validate = validateBunnyVideoId as (value: unknown) => true | string

describe('TrainingVideos access (staff training page, 21 Dec 2026)', () => {
  it('lets Staff and Admin read the list', () => {
    for (const role of ['admin', 'staff']) expect(access.read(req(role))).toBe(true)
  })

  it('keeps the list away from Editors and visitors who are not signed in', () => {
    expect(access.read(req('editor'))).toBe(false)
    expect(access.read(req(null))).toBe(false)
  })

  it('lets only Admins add, change or remove videos', () => {
    for (const op of ['create', 'update', 'delete'] as const) {
      expect(access[op](req('admin'))).toBe(true)
      expect(access[op](req('staff'))).toBe(false)
      expect(access[op](req('editor'))).toBe(false)
      expect(access[op](req(null))).toBe(false)
    }
  })
})

describe('validateBunnyVideoId', () => {
  it('accepts a Bunny Stream video ID (a GUID), with surrounding spaces', () => {
    expect(validate('1a2b3c4d-1a2b-1a2b-1a2b-1a2b3c4d5e6f')).toBe(true)
    expect(validate('  1A2B3C4D-1A2B-1A2B-1A2B-1A2B3C4D5E6F ')).toBe(true)
  })

  it('refuses an empty value, a URL or anything else', () => {
    expect(validate('')).toMatch(/Paste the video ID/)
    expect(validate(null)).toMatch(/Paste the video ID/)
    expect(validate('https://iframe.mediadelivery.net/embed/123/1a2b3c4d-1a2b-1a2b-1a2b-1a2b3c4d5e6f')).toMatch(/not a Bunny video ID/)
    expect(validate('not-an-id')).toMatch(/not a Bunny video ID/)
  })
})
