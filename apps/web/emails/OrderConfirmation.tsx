import {
  Body,
  Button,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from '@react-email/components'
import type { OrderEmailData, OrderProductType } from '../lib/email/types'
import { companyPhysicalAddress, companyVatNumber } from '../lib/email/company'
import { formatAmount } from '../lib/email/utils'
import { siteUrl } from '../lib/email/site-url'
import { THINKIFIC_COURSES_URL } from '../lib/email/templates/CourseAccess'
import { DOWNLOAD_LINK_TTL_LABEL } from '../lib/downloads/storage'
import { IN_PERSON_ARRANGED_LINE } from '../lib/booking/in-person-copy'

const NAVY = '#012B43'
const BLUE = '#1719F4'
const LIGHT_GRAY = '#F5F7FA'
const MEDIUM_GRAY = '#64748B'
const DARK_TEXT = '#334155'

interface OrderConfirmationProps extends OrderEmailData {
  /** Fallback download link (expires after 7 days); null when the PDF is attached. */
  invoiceUrl: string | null
  /** File name of the attached invoice PDF, or null when nothing is attached. */
  invoiceAttachmentName?: string | null
}

/** The portal block's words (H-13), shared with the plain-text part. */
export function portalInviteCopy(kind: 'signup' | 'login'): { heading: string; body: string; button: string } {
  return kind === 'login'
    ? {
        heading: 'Your member portal',
        body: 'Log in with this email address to see your sessions, book the next one and find your resources in one place.',
        button: 'Log in to your portal',
      }
    : {
        heading: 'Set up your portal account',
        body: 'Create your free account with this email address to see your sessions, book the next one and find your resources in one place.',
        button: 'Set up your portal account',
      }
}

/** Under the booking button: one link books every session of the order (J-07). */
export const BOOKING_LINK_REUSE_LINE = 'Keep this link: it stays open until every session you paid for is booked.'

interface NextStep {
  step: string
  text: string
}

export function getNextSteps(productType: OrderProductType | undefined, teamArranges = false): NextStep[] {
  switch (productType) {
    case 'session':
      return [
        teamArranges
          ? { step: '01', text: 'Our team will contact you to agree the date and time of your session.' }
          : { step: '01', text: 'Your booking link is above. Schedule your session at your convenience.' },
        { step: '02', text: 'Prepare any questions, topics, or intentions you want to explore.' },
        { step: '03', text: 'Join your session. Suzanne will guide the rest.' },
      ]
    case 'self-paced':
      return [
        // Course access is in Thinkific, as on the current site; the Thinkific
        // welcome and "course access is ready" mails follow this one.
        { step: '01', text: 'Watch for your course access email from Ravenall Institute: it has your login for the course platform.' },
        { step: '02', text: `Sign in at ${THINKIFIC_COURSES_URL} and work through the materials at your own pace.` },
        { step: '03', text: 'Reach out to sravenall@suzanneravenall.com any time you need guidance.' },
      ]
    case 'live':
      return [
        { step: '01', text: 'Watch your email for joining instructions and Zoom details.' },
        { step: '02', text: 'Joining instructions are sent 48 hours before your first session.' },
        { step: '03', text: 'Join the live session. Suzanne will be there to guide you through every step.' },
      ]
    case 'live-course':
      // A live programme seat that also enrols the course on Thinkific (as on the
      // current site, where live buyers log into the LMS for the programme materials).
      return [
        { step: '01', text: 'Watch for your course access email from Ravenall Institute: it has your login for the programme materials on the course platform.' },
        { step: '02', text: 'Joining instructions and Zoom details for the live sessions are sent 48 hours before your first session.' },
        { step: '03', text: 'Join the live session. Suzanne will be there to guide you through every step.' },
      ]
    case 'group':
      return [
        { step: '01', text: 'Your Zoom link will be emailed 24 hours before the session.' },
        { step: '02', text: 'Sessions are recorded. You will receive the recording link after.' },
        { step: '03', text: 'Reach out if you have any questions before the session.' },
      ]
    case 'download':
      // Audio and other files: the signed links are in the block above the
      // order summary, nothing else follows.
      return [
        { step: '01', text: `Your download links are above. Save the files to your device: the links work for ${DOWNLOAD_LINK_TTL_LABEL}.` },
        { step: '02', text: 'Listen whenever it suits you. You can return to the audio as often as you like.' },
        { step: '03', text: 'If a link has expired or a download fails, reply to this email and we will send a fresh link.' },
      ]
    case 'mentorship':
      // Nothing to book: the team keeps track of mentorship orders and emails
      // each practitioner closer to the time (Shayna, 7 Oct).
      return [
        { step: '01', text: 'Mentorship runs on the last Wednesday of every month at 4pm South African time.' },
        { step: '02', text: 'There is nothing to book. We will email you closer to the time to confirm your attendance and send the joining details.' },
        { step: '03', text: 'Reach out to sravenall@suzanneravenall.com with any questions before then.' },
      ]
    default:
      return [
        { step: '01', text: 'You will receive access details and confirmation within 24 hours.' },
        { step: '02', text: 'Check your email for further details and instructions.' },
        { step: '03', text: 'Reach out to sravenall@suzanneravenall.com with any questions.' },
      ]
  }
}

export default function OrderConfirmation({
  displayId,
  createdAt,
  currency,
  firstName,
  items,
  subtotal,
  discountTotal,
  taxTotal,
  total,
  invoiceUrl,
  invoiceAttachmentName = null,
  productType,
  calBookingUrl,
  inPersonArranged,
  downloads,
  business,
  portalInvite,
}: OrderConfirmationProps) {
  const greeting = `Dear ${firstName ?? 'valued customer'},`
  const formattedDate = new Date(createdAt).toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  const nextSteps = getNextSteps(productType, Boolean(inPersonArranged) && !calBookingUrl)

  // Ravenall Institute is not VAT registered by default (companyVatNumber()
  // returns null): show no VAT line and no tax-invoice wording. Setting
  // COMPANY_VAT_NUMBER switches this email back to tax-invoice language,
  // matching InvoiceDocument.tsx.
  const vatRegistered = companyVatNumber() !== null

  return (
    <Html lang="en">
      <Head />
      <Preview>Your transformation begins - Order #{displayId}</Preview>
      <Body style={{ backgroundColor: '#ffffff', fontFamily: "'Poppins', Arial, sans-serif", margin: 0, padding: 0 }}>
        <Container style={{ maxWidth: '600px', margin: '0 auto' }}>

          {/* Header */}
          <Section style={{ backgroundColor: NAVY, padding: '32px 40px 0' }}>
            <Text style={{ color: '#ffffff', fontSize: '20px', fontWeight: '700', margin: '0 0 4px' }}>
              Dr Suzanne Ravenall
            </Text>
            <Text style={{ color: '#94a3b8', fontSize: '13px', margin: '0 0 24px' }}>
              Ravenall Institute
            </Text>
            <Hr style={{ borderColor: BLUE, borderWidth: '2px', margin: '0 0 28px' }} />
            <Heading
              as="h1"
              style={{ color: '#ffffff', fontSize: '28px', fontWeight: '700', margin: '0 0 32px', lineHeight: '1.3' }}
            >
              Thank you for your order
            </Heading>
          </Section>

          {/* Greeting */}
          <Section style={{ padding: '40px 40px 0' }}>
            <Text style={{ color: DARK_TEXT, fontSize: '16px', lineHeight: '1.6', margin: '0 0 8px' }}>
              {greeting}
            </Text>
            <Text style={{ color: DARK_TEXT, fontSize: '16px', lineHeight: '1.6', margin: '0 0 32px' }}>
              You&apos;ve taken a powerful step towards transformation.{' '}
              We&apos;re honoured to be part of your journey.
            </Text>
          </Section>

          {/* Cal.com booking — only shown for private session purchases */}
          {calBookingUrl && (
            <Section style={{ backgroundColor: NAVY, padding: '32px 40px', marginBottom: '0' }}>
              <Text style={{ color: BLUE, fontSize: '11px', fontWeight: '700', letterSpacing: '0.15em', textTransform: 'uppercase', margin: '0 0 12px' }}>
                Book Your Session
              </Text>
              <Text style={{ color: '#ffffff', fontSize: '16px', fontWeight: '600', margin: '0 0 8px' }}>
                Your order is confirmed. Schedule now
              </Text>
              <Text style={{ color: '#94a3b8', fontSize: '14px', lineHeight: '1.6', margin: '0 0 24px' }}>
                Click below to choose a date and time that works for you.
                Sessions are typically available within 2–3 business days.
              </Text>
              <Section style={{ textAlign: 'center', marginBottom: '16px' }}>
                <Button
                  href={calBookingUrl}
                  style={{
                    backgroundColor: BLUE,
                    color: '#ffffff',
                    fontSize: '15px',
                    fontWeight: '700',
                    padding: '14px 36px',
                    borderRadius: '4px',
                    textDecoration: 'none',
                    display: 'inline-block',
                  }}
                >
                  Book Your Session Now →
                </Button>
              </Section>
              <Text style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', margin: '0 0 12px' }}>
                {BOOKING_LINK_REUSE_LINE}
              </Text>
              <Text style={{ color: '#64748b', fontSize: '12px', textAlign: 'center', margin: 0 }}>
                Or copy this link:{' '}
                <Link href={calBookingUrl} style={{ color: BLUE, textDecoration: 'none' }}>
                  {calBookingUrl}
                </Link>
              </Text>
            </Section>
          )}

          {/* In-person sessions: arranged by the team, never self-booked */}
          {inPersonArranged && (
            <Section style={{ backgroundColor: NAVY, padding: '32px 40px', marginBottom: '0' }}>
              <Text style={{ color: BLUE, fontSize: '11px', fontWeight: '700', letterSpacing: '0.15em', textTransform: 'uppercase', margin: '0 0 12px' }}>
                Your Face-to-Face Session
              </Text>
              <Text style={{ color: '#ffffff', fontSize: '14px', lineHeight: '1.6', margin: 0 }}>
                {IN_PERSON_ARRANGED_LINE}
              </Text>
            </Section>
          )}

          {/* Download links: files bought as a download (audio) */}
          {downloads && downloads.length > 0 && (
            <Section style={{ backgroundColor: NAVY, padding: '32px 40px', marginBottom: '0' }}>
              <Text style={{ color: BLUE, fontSize: '11px', fontWeight: '700', letterSpacing: '0.15em', textTransform: 'uppercase', margin: '0 0 12px' }}>
                Your Downloads
              </Text>
              <Text style={{ color: '#ffffff', fontSize: '16px', fontWeight: '600', margin: '0 0 8px' }}>
                Your files are ready
              </Text>
              <Text style={{ color: '#94a3b8', fontSize: '14px', lineHeight: '1.6', margin: '0 0 24px' }}>
                Click a file to download it and save it to your device. The links work for {DOWNLOAD_LINK_TTL_LABEL}.
              </Text>
              {downloads.map((file) => (
                <Section key={file.url} style={{ textAlign: 'center', marginBottom: '12px' }}>
                  <Button
                    href={file.url}
                    style={{
                      backgroundColor: BLUE,
                      color: '#ffffff',
                      fontSize: '15px',
                      fontWeight: '700',
                      padding: '14px 36px',
                      borderRadius: '4px',
                      textDecoration: 'none',
                      display: 'inline-block',
                    }}
                  >
                    Download: {file.title}
                  </Button>
                </Section>
              ))}
            </Section>
          )}

          {/* Member portal: signup with the order email, or login (H-13) */}
          {portalInvite && (
            <Section style={{ padding: '32px 40px 0' }} data-testid="portal-invite">
              <Section style={{ backgroundColor: LIGHT_GRAY, borderRadius: '4px', padding: '24px' }}>
                <Text style={{ color: NAVY, fontSize: '16px', fontWeight: '600', margin: '0 0 8px' }}>
                  {portalInviteCopy(portalInvite.kind).heading}
                </Text>
                <Text style={{ color: '#334155', fontSize: '14px', lineHeight: '1.6', margin: '0 0 16px' }}>
                  {portalInviteCopy(portalInvite.kind).body}
                </Text>
                <Button
                  href={portalInvite.url}
                  style={{
                    backgroundColor: NAVY,
                    color: '#ffffff',
                    fontSize: '14px',
                    fontWeight: '700',
                    padding: '12px 28px',
                    borderRadius: '4px',
                    textDecoration: 'none',
                    display: 'inline-block',
                  }}
                >
                  {portalInviteCopy(portalInvite.kind).button}
                </Button>
              </Section>
            </Section>
          )}

          {/* Order Summary */}
          <Section style={{ padding: '32px 40px 0' }}>
            <Text style={{ color: MEDIUM_GRAY, fontSize: '11px', fontWeight: '700', letterSpacing: '0.15em', textTransform: 'uppercase', margin: '0 0 16px' }}>
              Order Summary
            </Text>
            <Section style={{ backgroundColor: LIGHT_GRAY, borderRadius: '4px', padding: '24px', marginBottom: '32px' }}>
              <Row style={{ marginBottom: '12px' }}>
                <Column>
                  <Text style={{ color: MEDIUM_GRAY, fontSize: '12px', margin: 0 }}>Order Reference</Text>
                  <Text style={{ color: NAVY, fontSize: '15px', fontWeight: '700', margin: '2px 0 0' }}>
                    #{displayId}
                  </Text>
                </Column>
                <Column style={{ textAlign: 'right' }}>
                  <Text style={{ color: MEDIUM_GRAY, fontSize: '12px', margin: 0 }}>Date</Text>
                  <Text style={{ color: NAVY, fontSize: '14px', margin: '2px 0 0' }}>
                    {formattedDate}
                  </Text>
                </Column>
              </Row>

              {business ? (
                <Row style={{ marginBottom: '12px' }}>
                  <Column>
                    <Text style={{ color: MEDIUM_GRAY, fontSize: '12px', margin: 0 }}>Billed To</Text>
                    <Text style={{ color: NAVY, fontSize: '14px', fontWeight: '600', margin: '2px 0 0' }}>
                      {business.companyName}
                    </Text>
                    {business.vatNumber ? (
                      <Text style={{ color: DARK_TEXT, fontSize: '13px', margin: '2px 0 0' }}>
                        VAT No: {business.vatNumber}
                      </Text>
                    ) : null}
                  </Column>
                </Row>
              ) : null}

              <Hr style={{ borderColor: '#e2e8f0', margin: '16px 0' }} />

              {/* Column headers */}
              <Row style={{ marginBottom: '8px' }}>
                <Column style={{ width: '60%' }}>
                  <Text style={{ color: MEDIUM_GRAY, fontSize: '11px', fontWeight: '700', letterSpacing: '0.08em', textTransform: 'uppercase', margin: 0 }}>
                    Item
                  </Text>
                </Column>
                <Column style={{ width: '20%', textAlign: 'center' }}>
                  <Text style={{ color: MEDIUM_GRAY, fontSize: '11px', fontWeight: '700', letterSpacing: '0.08em', textTransform: 'uppercase', margin: 0 }}>
                    Qty
                  </Text>
                </Column>
                <Column style={{ width: '20%', textAlign: 'right' }}>
                  <Text style={{ color: MEDIUM_GRAY, fontSize: '11px', fontWeight: '700', letterSpacing: '0.08em', textTransform: 'uppercase', margin: 0 }}>
                    Price
                  </Text>
                </Column>
              </Row>

              {/* Line items */}
              {items.map((item) => (
                <Row key={item.id} style={{ marginBottom: '8px' }}>
                  <Column style={{ width: '60%', verticalAlign: 'top' }}>
                    <Text style={{ color: NAVY, fontSize: '14px', fontWeight: '600', margin: '0 0 2px' }}>
                      {item.title}
                    </Text>
                    {item.variantTitle ? (
                      <Text style={{ color: MEDIUM_GRAY, fontSize: '12px', margin: 0 }}>
                        {item.variantTitle}
                      </Text>
                    ) : null}
                  </Column>
                  <Column style={{ width: '20%', verticalAlign: 'top', textAlign: 'center' }}>
                    <Text style={{ color: DARK_TEXT, fontSize: '14px', margin: 0 }}>
                      {item.quantity}
                    </Text>
                  </Column>
                  <Column style={{ width: '20%', verticalAlign: 'top', textAlign: 'right' }}>
                    <Text style={{ color: DARK_TEXT, fontSize: '14px', margin: 0 }}>
                      {formatAmount(item.unitPrice, currency)}
                    </Text>
                  </Column>
                </Row>
              ))}

              <Hr style={{ borderColor: '#e2e8f0', margin: '16px 0 12px' }} />

              {/* Totals */}
              <Row style={{ marginBottom: '4px' }}>
                <Column>
                  <Text style={{ color: MEDIUM_GRAY, fontSize: '13px', margin: 0 }}>Subtotal</Text>
                </Column>
                <Column style={{ textAlign: 'right' }}>
                  <Text style={{ color: DARK_TEXT, fontSize: '13px', margin: 0 }}>
                    {formatAmount(subtotal, currency)}
                  </Text>
                </Column>
              </Row>
              {discountTotal && discountTotal > 0 ? (
                <Row style={{ marginBottom: '4px' }}>
                  <Column>
                    <Text style={{ color: MEDIUM_GRAY, fontSize: '13px', margin: 0 }}>Voucher / discount</Text>
                  </Column>
                  <Column style={{ textAlign: 'right' }}>
                    <Text style={{ color: DARK_TEXT, fontSize: '13px', margin: 0 }}>
                      -{formatAmount(discountTotal, currency)}
                    </Text>
                  </Column>
                </Row>
              ) : null}
              {vatRegistered ? (
                <Row style={{ marginBottom: '12px' }}>
                  <Column>
                    <Text style={{ color: MEDIUM_GRAY, fontSize: '13px', margin: 0 }}>VAT (15%)</Text>
                  </Column>
                  <Column style={{ textAlign: 'right' }}>
                    <Text style={{ color: DARK_TEXT, fontSize: '13px', margin: 0 }}>
                      {formatAmount(taxTotal, currency)}
                    </Text>
                  </Column>
                </Row>
              ) : null}
              <Row>
                <Column>
                  <Text style={{ color: NAVY, fontSize: '15px', fontWeight: '700', margin: 0 }}>Total</Text>
                </Column>
                <Column style={{ textAlign: 'right' }}>
                  <Text style={{ color: NAVY, fontSize: '15px', fontWeight: '700', margin: 0 }}>
                    {formatAmount(total, currency)}
                  </Text>
                </Column>
              </Row>
            </Section>
          </Section>

          {/* What Happens Next — dynamic per product type */}
          <Section style={{ backgroundColor: LIGHT_GRAY, padding: '32px 40px', marginBottom: '0' }}>
            <Text style={{ color: MEDIUM_GRAY, fontSize: '11px', fontWeight: '700', letterSpacing: '0.15em', textTransform: 'uppercase', margin: '0 0 20px' }}>
              What Happens Next
            </Text>
            {nextSteps.map(({ step, text }) => (
              <Row key={step} style={{ marginBottom: '16px' }}>
                <Column style={{ width: '48px', verticalAlign: 'top' }}>
                  <Text style={{ color: BLUE, fontSize: '18px', fontWeight: '700', margin: 0 }}>
                    {step}
                  </Text>
                </Column>
                <Column style={{ verticalAlign: 'top' }}>
                  <Text style={{ color: DARK_TEXT, fontSize: '14px', lineHeight: '1.6', margin: 0 }}>
                    {text}
                  </Text>
                </Column>
              </Row>
            ))}
          </Section>

          {/* Invoice Section */}
          <Section style={{ padding: '32px 40px', borderTop: `3px solid ${BLUE}` }}>
            <Text style={{ color: MEDIUM_GRAY, fontSize: '11px', fontWeight: '700', letterSpacing: '0.15em', textTransform: 'uppercase', margin: '0 0 12px' }}>
              {vatRegistered ? 'Your Tax Invoice' : 'Your Invoice'}
            </Text>
            {invoiceAttachmentName ? (
              <>
                <Text style={{ color: DARK_TEXT, fontSize: '14px', lineHeight: '1.6', margin: '0 0 8px' }}>
                  Your {vatRegistered ? 'tax invoice' : 'invoice'} is attached to this email as a PDF
                  ({invoiceAttachmentName}).
                </Text>
                <Text style={{ color: MEDIUM_GRAY, fontSize: '12px', lineHeight: '1.5', margin: 0 }}>
                  {vatRegistered
                    ? 'It is VAT compliant for South African tax purposes. Keep it for your records.'
                    : 'Keep it for your records.'}
                </Text>
              </>
            ) : invoiceUrl ? (
              <>
                <Text style={{ color: DARK_TEXT, fontSize: '14px', lineHeight: '1.6', margin: '0 0 20px' }}>
                  Your invoice is ready. Use the button below to download it.
                </Text>
                <Section style={{ textAlign: 'center', marginBottom: '20px' }}>
                  <Button
                    href={invoiceUrl}
                    style={{
                      backgroundColor: BLUE,
                      color: '#ffffff',
                      fontSize: '15px',
                      fontWeight: '700',
                      padding: '14px 36px',
                      borderRadius: '4px',
                      textDecoration: 'none',
                      display: 'inline-block',
                    }}
                  >
                    Download Invoice (PDF)
                  </Button>
                </Section>
                <Text style={{ color: MEDIUM_GRAY, fontSize: '12px', lineHeight: '1.5', margin: 0 }}>
                  This download link works for 7 days. Save a copy of the PDF for your records.
                  {vatRegistered ? ' This invoice is VAT compliant for South African tax purposes.' : ''}
                </Text>
              </>
            ) : (
              <Text style={{ color: DARK_TEXT, fontSize: '14px', lineHeight: '1.6', margin: 0 }}>
                If you need a copy of your invoice, reply to this email and we will send it to you.
              </Text>
            )}
          </Section>

          {/* Support Section. Public contact address: https://suzanneravenall.com/contact/ (Johan's decision 10, 6 Oct);
              support@ravenallinstitute.com is not a monitored public address. */}
          <Section style={{ padding: '32px 40px', borderTop: '1px solid #e2e8f0' }}>
            <Text style={{ color: NAVY, fontSize: '16px', fontWeight: '600', margin: '0 0 12px' }}>
              Questions? We&apos;re here to help.
            </Text>
            <Text style={{ color: DARK_TEXT, fontSize: '14px', lineHeight: '1.6', margin: '0 0 8px' }}>
              Email:{' '}
              <Link
                href="mailto:sravenall@suzanneravenall.com"
                style={{ color: BLUE, textDecoration: 'none' }}
              >
                sravenall@suzanneravenall.com
              </Link>
            </Text>
            <Text style={{ color: DARK_TEXT, fontSize: '14px', margin: 0 }}>
              <Link
                href={`${siteUrl()}/contact`}
                style={{ color: BLUE, textDecoration: 'none' }}
              >
                Contact us online →
              </Link>
            </Text>
          </Section>

          {/* Footer */}
          <Section style={{ backgroundColor: NAVY, padding: '28px 40px' }}>
            <Text style={{ color: '#ffffff', fontSize: '15px', fontWeight: '700', margin: '0 0 4px' }}>
              Dr Suzanne Ravenall
            </Text>
            <Text style={{ color: '#94a3b8', fontSize: '12px', margin: '0 0 4px' }}>
              Ravenall Institute
            </Text>
            <Text style={{ color: '#64748b', fontSize: '11px', margin: '0 0 12px' }}>
              {companyPhysicalAddress()}
            </Text>
            <Text style={{ color: '#475569', fontSize: '11px', margin: 0 }}>
              Powered by Ai Dynamic Advisory
            </Text>
          </Section>

        </Container>
      </Body>
    </Html>
  )
}
