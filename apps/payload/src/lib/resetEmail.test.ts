import { createRequire } from 'module'
import { dirname, join } from 'path'
import { pathToFileURL } from 'url'
import { describe, expect, it } from 'vitest'
import { resetEmailHtml, resetLink } from './resetEmail'

const require = createRequire(import.meta.url)
const payloadDist = dirname(require.resolve('payload'))
type Format = (args: { adminRoute: string; path: string; serverURL: string }) => string
const { formatAdminURL } = (await import(pathToFileURL(join(payloadDist, 'utilities', 'formatAdminURL.js')).href)) as { formatAdminURL: Format }

describe('resetLink', () => {
  it('WHY: Payload 3.83 builds its own link from the origin only, so /cms is lost and the link lands on Medusa', () => {
    expect(formatAdminURL({ adminRoute: '/admin', path: '/reset/abc', serverURL: 'http://169.239.180.49/cms' })).toBe('http://169.239.180.49/admin/reset/abc')
  })

  it('keeps the /cms prefix on the review box and in production', () => {
    expect(resetLink('http://169.239.180.49/cms', 'abc')).toBe('http://169.239.180.49/cms/admin/reset/abc')
    expect(resetLink('https://suzanneravenall.com/cms/', 'abc')).toBe('https://suzanneravenall.com/cms/admin/reset/abc')
  })

  it('refuses a missing or unusable address or token', () => {
    expect(resetLink(undefined, 'abc')).toBeNull()
    expect(resetLink('not a url', 'abc')).toBeNull()
    expect(resetLink('javascript:alert(1)', 'abc')).toBeNull()
    expect(resetLink('https://suzanneravenall.com/cms', '')).toBeNull()
  })
})

describe('resetEmailHtml', () => {
  it('greets by name, carries the link twice and never an em dash', () => {
    const html = resetEmailHtml('https://suzanneravenall.com/cms/admin/reset/abc', 'Shayna')
    expect(html).toContain('Hello Shayna,')
    expect(html.match(/cms\/admin\/reset\/abc/g)).toHaveLength(2)
    expect(html).not.toContain('—')
  })

  it('without a link it sends no broken button, only a note to ask the administrator', () => {
    const html = resetEmailHtml(null, 'Carla')
    expect(html).toContain('ask the site administrator')
    expect(html).not.toContain('href')
  })

  it('escapes the name so a user record cannot inject markup', () => {
    expect(resetEmailHtml('https://x.co/cms/admin/reset/a', '<b>x</b>')).toContain('Hello &lt;b&gt;x&lt;/b&gt;,')
  })
})
