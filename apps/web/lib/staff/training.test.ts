import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchTrainingVideos, groupTrainingVideos, toTrainingVideo, TRAINING_FILE_PATH, type TrainingVideo } from './training'

const GUID_A = '1a2b3c4d-1a2b-1a2b-1a2b-1a2b3c4d5e6f'
const GUID_B = '2b3c4d5e-2b3c-2b3c-2b3c-2b3c4d5e6f70'
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.c2lnbmF0dXJl'

const mp4 = (filename = 'the-shop-customers.mp4') => ({ id: 11, filename, mimeType: 'video/mp4', url: `/cms/api/training-video-files/file/${filename}` })
const vtt = (filename = 'the-shop-customers.vtt') => ({ id: 12, filename, mimeType: 'text/vtt' })

function doc(overrides: Record<string, unknown> = {}) {
  return {
    id: 3,
    title: 'The shop: customers',
    section: 'shop',
    sortOrder: 30,
    published: true,
    videoFile: mp4(),
    captionsFile: vtt(),
    bunnyVideoId: null,
    summary: 'How to find a client and see what they bought.',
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
    source: { kind: 'file', videoPath: `${TRAINING_FILE_PATH}a.mp4`, captionsPath: null },
    updatedAt: null,
    ...overrides,
  }
}

describe('toTrainingVideo', () => {
  it('reads a record with a video file and captions, leaving the script out', () => {
    expect(toTrainingVideo(doc())).toEqual({
      id: '3',
      title: 'The shop: customers',
      section: 'shop',
      sortOrder: 30,
      summary: 'How to find a client and see what they bought.',
      source: {
        kind: 'file',
        videoPath: '/cms/api/training-video-files/file/the-shop-customers.mp4',
        captionsPath: '/cms/api/training-video-files/file/the-shop-customers.vtt',
      },
      updatedAt: '2026-12-21T08:00:00.000Z',
    })
  })

  it('plays a file without captions when none is chosen', () => {
    const v = toTrainingVideo(doc({ captionsFile: null }))
    expect(v?.source).toEqual({ kind: 'file', videoPath: '/cms/api/training-video-files/file/the-shop-customers.mp4', captionsPath: null })
  })

  it('prefers the file over a Bunny ID, and falls back to Bunny when there is no file', () => {
    expect(toTrainingVideo(doc({ bunnyVideoId: GUID_A }))?.source.kind).toBe('file')
    expect(toTrainingVideo(doc({ videoFile: null, bunnyVideoId: GUID_A }))?.source).toEqual({ kind: 'bunny', bunnyVideoId: GUID_A })
  })

  it('refuses a file that is not an mp4, a name that could leave the folder, or a captions file that is not .vtt', () => {
    expect(toTrainingVideo(doc({ videoFile: { filename: 'x.mov', mimeType: 'video/quicktime' } }))).toBeNull()
    expect(toTrainingVideo(doc({ videoFile: mp4('../etc/passwd') }))).toBeNull()
    expect(toTrainingVideo(doc({ videoFile: mp4('a/b.mp4') }))).toBeNull()
    expect(toTrainingVideo(doc({ videoFile: mp4('a\\b.mp4') }))).toBeNull()
    expect(toTrainingVideo(doc({ videoFile: mp4('.hidden.mp4') }))).toBeNull()
    expect(toTrainingVideo(doc({ captionsFile: vtt('subs.srt') }))?.source).toMatchObject({ captionsPath: null })
  })

  it('keeps a name with spaces or brackets, encoded in the path', () => {
    expect(toTrainingVideo(doc({ videoFile: mp4('Shop - sign in (v2).mp4') }))?.source).toMatchObject({
      videoPath: '/cms/api/training-video-files/file/Shop%20-%20sign%20in%20(v2).mp4',
    })
  })

  it('drops an unpublished record, one without a title, and one with nothing to play', () => {
    expect(toTrainingVideo(doc({ published: false }))).toBeNull()
    expect(toTrainingVideo(doc({ title: '  ' }))).toBeNull()
    expect(toTrainingVideo(doc({ videoFile: null, bunnyVideoId: '../../etc' }))).toBeNull()
    expect(toTrainingVideo(doc({ videoFile: 11 }))).toBeNull()
    expect(toTrainingVideo(null)).toBeNull()
  })

  it('files an unknown section under Getting started and reads a numeric string sort order', () => {
    const v = toTrainingVideo(doc({ section: 'payroll', sortOrder: '25' }))
    expect(v?.section).toBe('getting-started')
    expect(v?.sortOrder).toBe(25)
  })
})

describe('groupTrainingVideos', () => {
  const sign = vi.fn((id: string) => `signed:${id}`)

  it('keeps the fixed section order, sorts by order then title, and leaves empty sections out', () => {
    const groups = groupTrainingVideos(
      [
        video({ id: '1', section: 'bookings', title: 'Bookings', sortOrder: 10 }),
        video({ id: '2', section: 'shop', title: 'Products', sortOrder: 40 }),
        video({ id: '3', section: 'shop', title: 'Orders', sortOrder: 20 }),
        video({ id: '4', section: 'shop', title: 'Customers', sortOrder: 30 }),
        video({ id: '5', section: 'shop', title: 'Sign in', sortOrder: 10 }),
      ],
      sign,
    )
    expect(groups.map((g) => g.section)).toEqual(['shop', 'bookings'])
    expect(groups[0]!.label).toBe('The shop')
    expect(groups[0]!.videos.map((v) => v.title)).toEqual(['Sign in', 'Orders', 'Customers', 'Products'])
  })

  it('passes file videos through unsigned and signs only Bunny ones', () => {
    sign.mockClear()
    const [group] = groupTrainingVideos(
      [video({ id: '1', sortOrder: 1 }), video({ id: '2', sortOrder: 2, source: { kind: 'bunny', bunnyVideoId: GUID_B } })],
      sign,
    )
    expect(group!.videos[0]!.source).toEqual({ kind: 'file', videoPath: `${TRAINING_FILE_PATH}a.mp4`, captionsPath: null })
    expect(group!.videos[1]!.source).toEqual({ kind: 'bunny', embedUrl: `signed:${GUID_B}` })
    expect(sign).toHaveBeenCalledTimes(1)
  })

  it('returns nothing for no videos', () => {
    expect(groupTrainingVideos([], sign)).toEqual([])
  })
})

describe('fetchTrainingVideos', () => {
  beforeEach(() => vi.stubEnv('PAYLOAD_INTERNAL_URL', 'http://payload:3001/cms'))
  afterEach(() => vi.unstubAllEnvs())

  it('asks the CMS with the viewer token, with the files populated, and returns the playable published videos', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ docs: [doc(), doc({ id: 4, published: false }), doc({ id: 5, videoFile: null })] })))
    const videos = await fetchTrainingVideos(TOKEN, fetchImpl)
    expect(videos.map((v) => v.id)).toEqual(['3'])
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(String(url)).toMatch(/^http:\/\/payload:3001\/cms\/api\/training-videos\?.*depth=1/)
    expect((init as RequestInit).headers).toMatchObject({ Authorization: `JWT ${TOKEN}` })
    expect((init as RequestInit).cache).toBe('no-store')
  })

  it('throws when the CMS refuses or fails, so the page says it cannot show the list', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}', { status: 403 }))
    await expect(fetchTrainingVideos(TOKEN, fetchImpl)).rejects.toThrow(/HTTP 403/)
  })
})
