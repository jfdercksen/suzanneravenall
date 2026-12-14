import { describe, expect, it } from 'vitest'
import { BlogPosts } from './BlogPosts'

type Fn = (args: never) => unknown
const req = (role: string | null) => ({ req: { user: role ? { id: 1, role } : null } }) as never
const access = BlogPosts.access as Record<'create' | 'read' | 'update' | 'delete', Fn>

describe('BlogPosts access (Staff edit the blog, 14 Dec 2026)', () => {
  it('lets Admin and Staff create and update posts', () => {
    for (const role of ['admin', 'staff']) {
      expect(access.create(req(role))).toBe(true)
      expect(access.update(req(role))).toBe(true)
    }
  })

  it('keeps delete admin-only', () => {
    expect(access.delete(req('admin'))).toBe(true)
    expect(access.delete(req('staff'))).toBe(false)
    expect(access.delete(req('editor'))).toBe(false)
  })

  it('refuses Editors and visitors who are not signed in', () => {
    expect(access.create(req('editor'))).toBe(false)
    expect(access.update(req(null))).toBe(false)
    expect(access.create(req(null))).toBe(false)
  })

  it('shows visitors only published posts', () => {
    expect(access.read(req(null))).toEqual({ isPublished: { equals: true } })
    expect(access.read(req('staff'))).toBe(true)
  })
})

describe('Published At', () => {
  const field = BlogPosts.fields.find((f) => 'name' in f && f.name === 'publishedAt') as {
    hooks: { beforeChange: Array<(a: { value: unknown; siblingData: Record<string, unknown> }) => unknown> }
  }
  const hook = field.hooks.beforeChange[0]!

  it('is filled in on the first publish when left empty', () => {
    const value = hook({ value: undefined, siblingData: { isPublished: true } })
    expect(typeof value).toBe('string')
    expect(Number.isNaN(Date.parse(value as string))).toBe(false)
  })

  it('keeps a date the author chose, and stays empty on a draft', () => {
    expect(hook({ value: '2026-12-01T08:00:00.000Z', siblingData: { isPublished: true } })).toBe('2026-12-01T08:00:00.000Z')
    expect(hook({ value: undefined, siblingData: { isPublished: false } })).toBeUndefined()
  })
})
