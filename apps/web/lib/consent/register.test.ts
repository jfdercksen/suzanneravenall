import { describe, expect, it } from 'vitest'
import {
  buildRegister,
  csvCell,
  intakeRows,
  leadRows,
  orderRows,
  quizRows,
  registerCsv,
  REGISTER_COLUMNS,
  sastStamp,
  signUpRows,
  unsubscribeRows,
  withdrawalRows,
} from './register'

const title = (slug: string) => (slug === 'stress' ? 'Stress Pattern' : slug)

describe('orderRows', () => {
  it('records the Terms tick with its version and the marketing choice', () => {
    const [row] = orderRows({
      id: 'order_1',
      display_id: 1042,
      email: 'Thandi@Example.com',
      metadata: {
        terms_accepted_at: '2026-12-08T10:00:00.000Z',
        terms_version: 'terms-2026-11-25+session-rules',
        marketing_opt_in: 'true',
        marketing_channels: 'email,whatsapp',
        marketing_choice_at: '2026-12-08T10:00:00.000Z',
        marketing_form_version: 'marketing-opt-in-v1-2026-11-18',
      },
      billing_address: { first_name: 'Thandi', last_name: 'Mokoena' },
    })
    expect(row).toMatchObject({
      client: 'Thandi Mokoena',
      email: 'thandi@example.com',
      event: 'Consent recorded',
      source: 'Checkout, order #1042',
      termsAccepted: 'Yes',
      termsVersion: 'terms-2026-11-25+session-rules',
      marketingOptIn: 'Yes',
      channels: 'Email, WhatsApp',
      formVersion: 'marketing-opt-in-v1-2026-11-18',
      reference: 'order_1',
    })
  })

  it('marks the Terms version as not recorded on orders from before it was stored', () => {
    const [row] = orderRows({ id: 'o', email: 'a@b.co', metadata: { terms_accepted_at: '2026-11-30T10:00:00Z' } })
    expect(row?.termsVersion).toBe('not recorded (before 8 Dec 2026)')
    expect(row?.marketingOptIn).toBe('')
  })

  it('records a No when the buyer declined marketing', () => {
    const [row] = orderRows({ id: 'o', email: 'a@b.co', metadata: { marketing_opt_in: 'false', marketing_channels: '', marketing_choice_at: '2026-12-01T08:00:00Z' } })
    expect(row).toMatchObject({ marketingOptIn: 'No', channels: '', termsAccepted: '' })
  })

  it('skips an order with no consent recorded', () => {
    expect(orderRows({ id: 'o', email: 'a@b.co', metadata: {} })).toEqual([])
    expect(orderRows({ id: 'o', email: 'a@b.co', metadata: null })).toEqual([])
  })

  it('falls back to the customer name and then the email', () => {
    const meta = { terms_accepted_at: '2026-12-01T08:00:00Z' }
    expect(orderRows({ id: 'o', email: 'a@b.co', metadata: meta, customer: { first_name: 'Ann' } })[0]?.client).toBe('Ann')
    expect(orderRows({ id: 'o', email: 'a@b.co', metadata: meta })[0]?.client).toBe('a@b.co')
  })
})

describe('form, diagnostic, intake and sign-up rows', () => {
  it('labels a contact-form lead and skips leads from before the opt-in', () => {
    const base = { id: 'l1', email: 'x@y.co', first_name: 'X', source: 'contact' }
    expect(leadRows({ ...base, marketing_choice_at: '2026-12-01T08:00:00Z', marketing_opt_in: false, marketing_channels: [] })[0]).toMatchObject({
      source: 'Contact form',
      marketingOptIn: 'No',
      reference: 'leads/l1',
    })
    expect(leadRows(base)).toEqual([])
  })

  it('records the diagnostic consent and its wording version, never the answers', () => {
    const [row] = quizRows(
      { id: 'q1', email: 'x@y.co', quiz_slug: 'stress', consented_at: '2026-12-02T08:00:00Z', consent_form_version: 'quiz-consent-v1', marketing_choice_at: '2026-12-02T08:00:00Z', marketing_opt_in: true, marketing_channels: ['sms'] },
      title,
    )
    expect(row).toMatchObject({ source: 'Diagnostic: Stress Pattern', processingConsent: 'Yes', processingConsentVersion: 'quiz-consent-v1', marketingOptIn: 'Yes', channels: 'SMS' })
    expect(JSON.stringify(row)).not.toContain('answers')
  })

  it('records an intake form tick as a disclaimer, never as consent to process', () => {
    const [row] = intakeRows({ id: 'i1', customer_email: 'x@y.co', service_name: 'Private session', order_display_id: 7, form_version: 'intake-v3', completed_at: '2026-12-03T08:00:00Z', acknowledged: true })
    expect(row).toMatchObject({ source: 'Intake form: Private session, order #7', processingConsent: '', processingConsentVersion: '', disclaimerAcknowledged: 'Yes', disclaimerVersion: 'intake-v3', marketingOptIn: '' })
    expect(intakeRows({ id: 'i2', customer_email: 'x@y.co', completed_at: null })).toEqual([])
  })

  it('records a portal sign-up choice from the login metadata', () => {
    const [row] = signUpRows({ id: 'u1', email: 'x@y.co', user_metadata: { full_name: 'Xola Y', marketing_opt_in: true, marketing_channels: ['email'], marketing_choice_at: '2026-12-04T08:00:00Z' } })
    expect(row).toMatchObject({ client: 'Xola Y', source: 'Member portal sign-up', marketingOptIn: 'Yes', channels: 'Email' })
    expect(signUpRows({ id: 'u2', email: 'x@y.co', user_metadata: {} })).toEqual([])
  })
})

describe('opt-outs and withdrawals', () => {
  it('records an unsubscribe-link click, and leaves staff rows to the withdrawal log', () => {
    expect(unsubscribeRows({ email: 'X@y.co', source: 'link', created_at: '2026-12-05T08:00:00Z' })[0]).toMatchObject({
      event: 'Unsubscribed (email link)',
      email: 'x@y.co',
      marketingOptIn: 'No',
      channels: 'Email',
      actionedAt: '2026-12-05T08:00:00Z',
    })
    expect(unsubscribeRows({ email: 'x@y.co', source: 'staff', created_at: '2026-12-05T08:00:00Z' })).toEqual([])
  })

  it('records a logged withdrawal and an opt-out with how they arrived and when actioned', () => {
    const w = withdrawalRows({ id: 'w1', email: 'x@y.co', kind: 'withdrawal', received_at: '2026-12-05T10:00:00Z', received_via: 'phone', actioned_at: '2026-12-06T10:00:00Z', logged_by_email: 'shayna@x.co' })[0]
    expect(w).toMatchObject({ event: 'Withdrawal of consent', channels: 'All', receivedVia: 'Phone', actionedAt: '2026-12-06T10:00:00Z', source: 'Logged by staff (shayna@x.co)' })
    const o = withdrawalRows({ id: 'w2', email: 'x@y.co', kind: 'marketing_opt_out', channels: ['whatsapp', 'sms'], received_at: '2026-12-05T10:00:00Z', received_via: 'whatsapp' })[0]
    expect(o).toMatchObject({ event: 'Marketing opt-out', channels: 'WhatsApp, SMS', receivedVia: 'WhatsApp', actionedAt: '' })
  })
})

describe('buildRegister', () => {
  const rows = [
    ...orderRows({ id: 'o1', email: 'ann@x.co', metadata: { terms_accepted_at: '2026-12-01T08:00:00Z' }, billing_address: { first_name: 'Ann', last_name: 'Lee' } }),
    ...unsubscribeRows({ email: 'bob@y.co', created_at: '2026-12-03T08:00:00Z' }),
    ...leadRows({ id: 'l', email: 'ann@x.co', first_name: 'Ann', marketing_choice_at: '2026-12-02T08:00:00Z' }),
  ]

  it('puts the newest first', () => {
    expect(buildRegister(rows).map((r) => r.at)).toEqual(['2026-12-03T08:00:00Z', '2026-12-02T08:00:00Z', '2026-12-01T08:00:00Z'])
  })

  it('finds a client by name or email, any case', () => {
    expect(buildRegister(rows, 'ANN').length).toBe(2)
    expect(buildRegister(rows, 'lee').length).toBe(1)
    expect(buildRegister(rows, '  bob@Y.co ').length).toBe(1)
    expect(buildRegister(rows, 'nobody').length).toBe(0)
  })
})

describe('the spreadsheet', () => {
  it('shows times in Johannesburg time', () => {
    expect(sastStamp('2026-12-08T22:30:00Z')).toBe('2026-12-09 00:30')
    expect(sastStamp('')).toBe('')
    expect(sastStamp('nonsense')).toBe('')
  })

  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('Email, SMS')).toBe('"Email, SMS"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
  })

  it('never lets a typed name run as a formula', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('+27 82')).toBe("'+27 82")
    expect(csvCell('-1')).toBe("'-1")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
  })

  it('opens in Excel with a byte-order mark, CRLF lines and every column', () => {
    const csv = registerCsv(orderRows({ id: 'o1', display_id: 5, email: 'ann@x.co', metadata: { terms_accepted_at: '2026-12-01T08:00:00Z', terms_version: 'terms-2026-11-25' } }))
    expect(csv.startsWith('﻿Date and time (SAST),Client,Email,Event,Where,Form version,Terms accepted,Terms version')).toBe(true)
    const lines = csv.slice(1).split('\r\n')
    expect(lines).toHaveLength(3) // header, one row, trailing empty
    expect(lines[0]?.split(',')).toHaveLength(REGISTER_COLUMNS.length)
    expect(lines[1]).toBe('2026-12-01 10:00,ann@x.co,ann@x.co,Consent recorded,"Checkout, order #5",,Yes,terms-2026-11-25,,,,,,,,,,o1')
  })
})
