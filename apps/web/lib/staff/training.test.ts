import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchTrainingVideos, groupTrainingVideos, toTrainingVideo, type TrainingVideo } from './training'

const GUID_A = '1a2b3c4d-1a2b-1a2b-1a2b-1a2b3c4d5e6f'
const GUID_B = '2b3c4d5e-2b3c-2b3c-2b3c-2b3c4d5e6f70'
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.c2lnbmF0dXJl'

function doc(overrides: Record<string, unknown> = {}) {
  return {
    id: 3,
    title: '1.1 Sign in and find your way',
    section: 'getting-started',
    sortOrder: 10,
    published: true,
    bunnyVideoId: GUID_A,
    summary: 'Where the login is and what each menu holds.',
    script: 'Narration text',
    updatedAt: '2026-12-21T08:00:00.000Z',
    ...overrides,
  }
}

function video(overrides: Partial<TrainingVideo> = {}): TrainingVideo {
  return {
    id: '1',
    title: 'A',
    section: 'shop',
    sortOrder: 10,
    summary: null,
    bunnyVideoId: GUID_A,
    updatedAt: null,
    ...overrides,
  }
}

describe('toTrainingVideo', () => {
  it('reads a CMS record, leaving the script out', () => {
    expect(toTrainingVideo(doc())).toEqual({
      id: '3',
      title: '1.1 Sign in and find your way',
      section: 'getting-started',
      sortOrder: 10,
      summary: 'Where the login is and what each menu holds.',
      bunnyVideoId: GUID_A,
      updatedAt: '2026-12-21T08:00:00.000Z',
    })
  })

  it('drops an unpublished record, one without a title, and one whose video ID is not a GUID', () => {
    expect(toTrainingVideo(doc({ published: false }))).toBeNull()
    expect(toTrainingVideo(doc({ title: '  ' }))).toBeNull()
    expect(toTrainingVideo(doc({ bunnyVideoId: '../../etc' }))).toBeNull()
    expect(toTrainingVideo(null)).toBeNull()
  })

  it('files an unknown section under Getting started and reads a numeric string sort order', () => {
    const v = toTrainingVideo(doc({ section: 'payroll', sortOrder: '25' }))
    expect(v?.section).toBe('getting-started')
    expect(v?.sortOrder).toBe(25)
  })
})

describe('groupTrainingVideos', () => {
  const sign = (id: string) => `signed:${id}`

  it('keeps the fixed section order, sorts by order then title, and leaves empty sections out', () => {
    const groups = groupTrainingVideos(
      [
        video({ id: '1', section: 'content', title: 'Blog', sortOrder: 10 }),
        video({ id: '2', section: 'shop', title: 'Refunds', sortOrder: 20 }),
        video({ id: '3', section: 'shop', title: 'Orders', sortOrder: 10 }),
        video({ id: '4', section: 'shop', title: 'Coupons', sortOrder: 10 }),
      ],
      sign,
    )
    expect(groups.map((g) => g.section)).toEqual(['shop', 'content'])
    expect(groups[0]!.label).toBe('The shop')
    expect(groups[0]!.videos.map((v) => v.title)).toEqual(['Coupons', 'Orders', 'Refunds'])
  })

  it('gives every video its own signed embed link', () => {
    const [group] = groupTrainingVideos([video({ bunnyVideoId: GUID_B })], sign)
    expect(group!.videos[0]!.embedUrl).toBe(`signed:${GUID_B}`)
  })

  it('returns nothing for no videos', () => {
    expect(groupTrainingVideos([], sign)).toEqual([])
  })
})

describe('fetchTrainingVideos', () => {
  beforeEach(() => vi.stubEnv('PAYLOAD_INTERNAL_URL', 'http://payload:3001/cms'))
  afterEach(() => vi.unstubAllEnvs())

  it('asks the CMS with the viewer token and returns the usable published videos', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ docs: [doc(), doc({ id: 4, published: false }), doc({ id: 5, bunnyVideoId: 'x' })] })))
    const videos = await fetchTrainingVideos(TOKEN, fetchImpl)
    expect(videos.map((v) => v.id)).toEqual(['3'])
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(String(url)).toMatch(/^http:\/\/payload:3001\/cms\/api\/training-videos\?/)
    expect((init as RequestInit).headers).toMatchObject({ Authorization: `JWT ${TOKEN}` })
    expect((init as RequestInit).cache).toBe('no-store')
  })

  it('throws when the CMS refuses or fails, so the page says it cannot show the list', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}', { status: 403 }))
    await expect(fetchTrainingVideos(TOKEN, fetchImpl)).rejects.toThrow(/HTTP 403/)
  })
})
