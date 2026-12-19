'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { ShoppingBag, ChevronRight, Lock, Tag, X } from 'lucide-react'
import { useCart, formatPrice } from '@/lib/cart'
import { variantLabel, isPreorder } from '@/lib/shop/lineItem'
import { PHONE_PATTERN, phoneError, sanitisePhone } from '@/lib/forms/validation'
import { readMemberContact } from '@/lib/checkout/memberContact'
import { paymentGatewayFor } from '@/lib/checkout/gateway'
import {
  EMPTY_BUSINESS,
  businessMetadata,
  normaliseBusiness,
  validateBusiness,
  type BusinessDetails,
  type BusinessErrors,
} from '@/lib/checkout/business'
import { MarketingOptIn } from '@/components/forms/MarketingOptIn'
import { marketingCartMetadata, marketingChoiceError, NO_MARKETING, type MarketingChoice } from '@/lib/consent/marketing'
import { CheckoutTermsDetails } from './CheckoutTermsDetails'

type Step = 1 | 2 | 3

export const TERMS_REQUIRED_MESSAGE = 'Please accept the Terms and Conditions to continue.'

interface ContactForm {
  firstName: string
  lastName: string
  email: string
  phone: string
  country: 'ZA' | 'INTL'
}

interface FormErrors {
  firstName?: string
  lastName?: string
  email?: string
  phone?: string
  country?: string
}

function validateContact(form: ContactForm): FormErrors {
  const errors: FormErrors = {}
  const phone = phoneError(form.phone)
  if (phone) errors.phone = phone
  if (!form.firstName.trim()) errors.firstName = 'First name is required'
  if (!form.lastName.trim()) errors.lastName = 'Last name is required'
  if (!form.email.trim()) {
    errors.email = 'Email is required'
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
    errors.email = 'Please enter a valid email address'
  }
  if (!['ZA', 'INTL'].includes(form.country)) {
    errors.country = 'Please select a billing country'
  }
  return errors
}

function StepIndicator({ step }: { step: Step }) {
  const steps = [
    { n: 1, label: 'Contact' },
    { n: 2, label: 'Payment' },
    { n: 3, label: 'Processing' },
  ]

  return (
    <div className="flex items-center justify-center gap-0 mb-10">
      {steps.map(({ n, label }, i) => {
        const isDone = step > n
        const isCurrent = step === n

        return (
          <div key={n} className="flex items-center">
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-medium transition-all duration-300 ${
                  isDone
                    ? 'bg-brand-primary-900 text-white'
                    : isCurrent
                      ? 'bg-brand-accent-600 text-white'
                      : 'bg-brand-border text-brand-primary-500'
                }`}
              >
                {isDone ? '✓' : n}
              </div>
              <span
                className={`text-xs font-medium transition-colors duration-300 ${
                  isCurrent ? 'text-brand-ink' : 'text-brand-muted'
                }`}
              >
                {label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div
                className={`h-px w-16 sm:w-24 mx-2 mb-5 transition-colors duration-300 ${
                  step > n ? 'bg-brand-primary-900' : 'bg-brand-primary-300'
                }`}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

function OrderSideBar() {
  const { cart } = useCart()
  if (!cart || cart.items.length === 0) return null

  const voucherCode = cart.promotions.find((p) => p.code)?.code ?? null

  return (
    <div className="bg-white rounded-2xl border border-brand-border p-6">
      <h3 className="text-sm font-medium text-brand-ink mb-4">Order Summary</h3>
      <ul className="space-y-3 mb-4">
        {cart.items.map((item) => (
          <li key={item.id} className="flex gap-3 items-start">
            <div className="w-10 h-10 rounded-lg overflow-hidden bg-brand-sand flex-shrink-0">
              {item.thumbnail ? (
                <Image
                  src={item.thumbnail}
                  alt={item.title}
                  width={40}
                  height={40}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-brand-primary/10">
                  <ShoppingBag className="w-4 h-4 text-brand-primary/40" />
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-brand-ink leading-snug">{item.title}</p>
              {variantLabel(item) !== null && (
                <p className="text-xs text-brand-muted">{variantLabel(item)}</p>
              )}
              {isPreorder(item.product_handle) && (
                <p className="text-xs text-brand-muted">Pre-order: ships when the book is released</p>
              )}
              <p className="text-xs text-brand-muted">Qty: {item.quantity}</p>
            </div>
            <p className="text-xs font-semibold text-brand-ink tabular-nums flex-shrink-0">
              {formatPrice(item.subtotal, cart.currency_code)}
            </p>
          </li>
        ))}
      </ul>
      <div className="border-t border-brand-border pt-4 space-y-2 text-sm">
        <div className="flex justify-between text-brand-muted">
          <span>Subtotal</span>
          <span className="tabular-nums">{formatPrice(cart.subtotal, cart.currency_code)}</span>
        </div>
        {cart.discount_total > 0 && (
          <div className="flex justify-between text-brand-muted">
            <span>Voucher{voucherCode ? ` (${voucherCode})` : ''}</span>
            <span className="tabular-nums">-{formatPrice(cart.discount_total, cart.currency_code)}</span>
          </div>
        )}
        {cart.tax_total > 0 && (
          <div className="flex justify-between text-brand-muted">
            <span>Tax</span>
            <span className="tabular-nums">{formatPrice(cart.tax_total, cart.currency_code)}</span>
          </div>
        )}
        <div className="flex justify-between font-semibold text-brand-ink pt-1">
          <span>Total</span>
          <span className="tabular-nums">{formatPrice(cart.total, cart.currency_code)}</span>
        </div>
      </div>
    </div>
  )
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return <p className="mt-1 text-xs text-red-600">{message}</p>
}

function InputField({
  label,
  id,
  type = 'text',
  value,
  onChange,
  error,
  required,
  autoComplete,
  onBlur,
  describedBy,
}: {
  label: string
  id: string
  type?: string
  value: string
  onChange: (v: string) => void
  error?: string
  required?: boolean
  autoComplete?: string
  onBlur?: () => void
  /** id of a hint paragraph outside the field, read out with it */
  describedBy?: string
}) {
  const isTel = type === 'tel'
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-brand-ink mb-1.5">
        {label}
        {required && <span className="text-red-600 ml-1">*</span>}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        // Phone: letters are stripped as typed (site check M5).
        onChange={(e) => onChange(isTel ? sanitisePhone(e.target.value) : e.target.value)}
        onBlur={onBlur}
        inputMode={isTel ? 'tel' : undefined}
        pattern={isTel ? PHONE_PATTERN : undefined}
        autoComplete={autoComplete}
        aria-invalid={!!error}
        aria-describedby={[error ? `${id}-error` : '', describedBy ?? ''].filter(Boolean).join(' ') || undefined}
        className={`w-full px-4 py-3 rounded-xl border text-brand-ink placeholder-brand-muted text-sm transition-colors duration-200 outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent ${
          error ? 'border-red-600 bg-red-50' : 'border-brand-primary-300 bg-white hover:border-brand-primary-400'
        }`}
      />
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

// Hidden PayFast form that auto-submits on mount
function PayFastRedirectForm({
  params,
  endpoint,
}: {
  params: Record<string, string>
  endpoint: string
}) {
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      formRef.current?.submit()
    }, 1200)
    return () => clearTimeout(timer)
  }, [])

  return (
    <form ref={formRef} method="POST" action={endpoint} className="hidden" aria-hidden="true">
      {Object.entries(params).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
    </form>
  )
}

// PayPal redirect: uses window.location since PayPal uses GET approval URL
function PayPalRedirect({ approvalUrl }: { approvalUrl: string }) {
  useEffect(() => {
    const timer = setTimeout(() => {
      window.location.href = approvalUrl
    }, 1200)
    return () => clearTimeout(timer)
  }, [approvalUrl])

  return null
}

interface CheckoutContentProps {
  /** The Terms version the tick is for (lib/consent/terms.ts), stored with it. */
  termsVersion?: string
}

export default function CheckoutContent({ termsVersion = '' }: CheckoutContentProps = {}) {
  const router = useRouter()
  const { cart, isLoading, setContact: saveContact, applyPromoCode, removePromoCode, clearCart } = useCart()

  /** The route's own message (written for the buyer); notes a stale cart. */
  async function refusalMessage(res: Response, fallback: string): Promise<string> {
    const body = (await res.json().catch(() => ({}))) as { error?: string; staleCart?: boolean }
    if (body.staleCart) setStaleCart(true)
    return body.error ?? fallback
  }

  const [step, setStep] = useState<Step>(1)
  const [contact, setContact] = useState<ContactForm>({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    country: 'ZA',
  })
  const [errors, setErrors] = useState<FormErrors>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [payFastData, setPayFastData] = useState<{
    params: Record<string, string>
    endpoint: string
  } | null>(null)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  // The cart was started while prices were in cents (Dec 2026 switch): it can
  // never be paid, so the buyer is offered a fresh one.
  const [staleCart, setStaleCart] = useState(false)
  const [payPalApprovalUrl, setPayPalApprovalUrl] = useState<string | null>(null)
  // Business checkout (optional): off by default so the personal checkout is unchanged.
  const [isBusiness, setIsBusiness] = useState(false)
  const [business, setBusiness] = useState<BusinessDetails>(EMPTY_BUSINESS)
  const [businessErrors, setBusinessErrors] = useState<BusinessErrors>({})
  // Every order needs the Terms accepted before payment (Suzanne, 24 Oct).
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [termsError, setTermsError] = useState<string | null>(null)
  const [marketing, setMarketing] = useState<MarketingChoice>(NO_MARKETING)
  const [marketingError, setMarketingError] = useState<string | undefined>()
  const [voucherInput, setVoucherInput] = useState('')
  const [voucherBusy, setVoucherBusy] = useState(false)
  const [voucherError, setVoucherError] = useState<string | null>(null)

  const appliedVoucher = cart?.promotions.find((p) => p.code)?.code ?? null
  // A cart the voucher has taken to zero skips the gateway entirely. Number()
  // because Medusa's money fields are not always plain numbers on the wire.
  const isFreeOrder = Boolean(cart && appliedVoucher && Number(cart.total) === 0)
  // The gateway follows the cart currency, not the billing country (D021):
  // PayFast settles only in rand and PayPal cannot take rand at all.
  const gateway = paymentGatewayFor(cart?.currency_code)
  // A dollar cart is almost always an international buyer: start the billing
  // country there. The buyer can still change it.
  useEffect(() => {
    if (gateway === 'paypal') setContact((prev) => (prev.country === 'ZA' ? { ...prev, country: 'INTL' } : prev))
  }, [gateway])

  // Nothing to check out (no cart at all, or an empty one): back to /cart once
  // the cart has loaded. A null cart counts too, for a fresh visitor.
  const hasItems = Boolean(cart && cart.items.length > 0)
  useEffect(() => {
    if (!isLoading && !hasItems) {
      router.replace('/cart')
    }
  }, [isLoading, hasItems, router])

  // A signed-in member starts with their account details filled in (KI077).
  // Only empty fields are filled, so nothing typed before it arrives is lost.
  useEffect(() => {
    let active = true
    readMemberContact().then((member) => {
      if (!active || !member) return
      setContact((prev) => ({
        ...prev,
        firstName: prev.firstName || member.firstName,
        lastName: prev.lastName || member.lastName,
        email: prev.email || member.email,
        phone: prev.phone || member.phone,
      }))
    })
    return () => {
      active = false
    }
  }, [])

  function updateContact(field: keyof ContactForm, value: string) {
    setContact((prev) => ({ ...prev, [field]: value }))
    if (errors[field as keyof FormErrors]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }))
    }
  }

  function updateBusiness(field: keyof BusinessDetails, value: string) {
    setBusiness((prev) => ({ ...prev, [field]: value }))
    if (businessErrors[field]) {
      setBusinessErrors((prev) => ({ ...prev, [field]: undefined }))
    }
  }

  function blurBusinessField(field: keyof BusinessErrors) {
    setBusinessErrors((prev) => ({ ...prev, [field]: validateBusiness(business, contact.country)[field] }))
  }

  // Site check M5: check a field as soon as it loses focus, not only on submit.
  function blurField(field: keyof FormErrors) {
    setErrors((prev) => ({ ...prev, [field]: validateContact(contact)[field] }))
  }

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault()
    const validation = validateContact(contact)
    const businessValidation = isBusiness ? validateBusiness(business, contact.country) : {}
    const termsMissing = termsAccepted ? null : TERMS_REQUIRED_MESSAGE
    setTermsError(termsMissing)
    const marketingInvalid = marketingChoiceError(marketing)
    setMarketingError(marketingInvalid)
    if (
      Object.keys(validation).length > 0 ||
      Object.keys(businessValidation).length > 0 ||
      termsMissing ||
      marketingInvalid
    ) {
      setErrors(validation)
      setBusinessErrors(businessValidation)
      return
    }
    const businessDetails = isBusiness ? normaliseBusiness(business) : null
    setIsSubmitting(true)
    // Names go on the billing address: a guest customer has none, and Thinkific,
    // Vtiger and the invoice read them from there.
    const saved = await saveContact({
      email: contact.email,
      firstName: contact.firstName.trim(),
      lastName: contact.lastName.trim(),
      // The ZAR region holds only ZA; a USD cart's region has no ZA in it, so
      // only a rand cart records the country on its billing address.
      countryCode: contact.country === 'ZA' && gateway === 'payfast' ? 'za' : undefined,
      // Always written, empty for a personal checkout, so details typed and
      // then switched off never reach the order.
      company: businessDetails?.companyName ?? '',
      // When the buyer ticked the Terms box; it reaches the order with the cart.
      // The POPIA marketing choice too (unticked by default), with its time and wording version.
      metadata: {
        ...businessMetadata(businessDetails),
        terms_accepted_at: new Date().toISOString(),
        terms_version: termsVersion,
        ...marketingCartMetadata(marketing, new Date()),
      },
    })
    setIsSubmitting(false)
    if (!saved) {
      setErrors({ email: 'We could not save your email address. Please check your connection and try again.' })
      return
    }
    setStep(2)
  }

  async function handlePayWithPayFast() {
    if (!cart) return
    setIsSubmitting(true)
    setPaymentError(null)
    setStaleCart(false)

    try {
      const firstItem = cart.items[0]
      const itemName =
        cart.items.length === 1 && firstItem
          ? firstItem.title
          : `Dr. Suzanne Ravenall Programme${cart.items.length > 1 ? 's' : ''}`

      const res = await fetch('/api/checkout/payfast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemName,
          firstName: contact.firstName,
          lastName: contact.lastName,
          email: contact.email,
          cartId: cart.id,
        }),
      })

      if (!res.ok) {
        throw new Error(await refusalMessage(res, 'Unable to initialise payment. Please try again.'))
      }

      const data = (await res.json()) as {
        params: Record<string, string>
        endpoint: string
      }
      setPayFastData(data)
      setStep(3)
    } catch (err) {
      setPaymentError(
        err instanceof Error ? err.message : 'Unable to initialise payment. Please try again.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handlePayWithPayPal() {
    if (!cart) return
    setIsSubmitting(true)
    setPaymentError(null)
    setStaleCart(false)

    try {
      const firstItem = cart.items[0]
      const itemName =
        cart.items.length === 1 && firstItem
          ? firstItem.title
          : `Dr. Suzanne Ravenall Programme${cart.items.length > 1 ? 's' : ''}`

      const res = await fetch('/api/checkout/paypal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemName,
          cartId: cart.id,
        }),
      })

      if (!res.ok) {
        // The route's own message is written for the buyer ("Add your email
        // address first"); KI085 hid it behind a generic line.
        throw new Error(await refusalMessage(res, 'Unable to initialise PayPal payment. Please try again.'))
      }

      const data = (await res.json()) as { orderId: string; approvalUrl: string }
      setPayPalApprovalUrl(data.approvalUrl)
      setStep(3)
    } catch (err) {
      setPaymentError(
        err instanceof Error ? err.message : 'Unable to initialise PayPal payment. Please try again.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleApplyVoucher(e: React.FormEvent) {
    e.preventDefault()
    const code = voucherInput.trim()
    if (!code) return
    setVoucherBusy(true)
    setVoucherError(null)
    try {
      await applyPromoCode(code)
      setVoucherInput('')
    } catch (err) {
      setVoucherError(err instanceof Error ? err.message : 'That voucher code is not valid')
    } finally {
      setVoucherBusy(false)
    }
  }

  async function handleRemoveVoucher() {
    if (!appliedVoucher) return
    setVoucherBusy(true)
    setVoucherError(null)
    try {
      await removePromoCode(appliedVoucher)
    } catch (err) {
      setVoucherError(err instanceof Error ? err.message : 'Could not remove the voucher')
    } finally {
      setVoucherBusy(false)
    }
  }

  async function handlePlaceFreeOrder() {
    if (!cart) return
    setIsSubmitting(true)
    setPaymentError(null)
    setStaleCart(false)
    try {
      const res = await fetch('/api/checkout/free', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cartId: cart.id }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        alreadyPlaced?: boolean
        staleCart?: boolean
        order?: { id: string; display_id: number }
      }
      if (data.staleCart) setStaleCart(true)
      if (res.status === 409 && data.alreadyPlaced) {
        // A retry after a dropped response: the first attempt did place it.
        router.push(`/checkout/confirmation?free=1&cartId=${encodeURIComponent(cart.id)}`)
        return
      }
      if (!res.ok || !data.order) {
        throw new Error(data.error ?? 'Could not place the order. Please try again.')
      }
      // The confirmation page clears the cart once it mounts.
      // cartId lets the page confirm the order with Medusa rather than trust the URL.
      router.push(
        `/checkout/confirmation?free=1&order=${encodeURIComponent(String(data.order.display_id))}&cartId=${encodeURIComponent(cart.id)}`
      )
    } catch (err) {
      setPaymentError(err instanceof Error ? err.message : 'Could not place the order. Please try again.')
      setIsSubmitting(false)
    }
  }

  if (!hasItems) {
    // Loading the cart, or about to redirect to /cart: no form for an empty order.
    return (
      <div className="min-h-screen bg-brand-sand py-12 lg:py-20">
        <p className="text-center text-sm text-brand-muted" role="status">
          {isLoading ? 'Loading your cart...' : 'Your cart is empty. Taking you to your cart...'}
        </p>
      </div>
    )
  }

  const slideProps = {
    initial: { opacity: 0, x: 20 },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: -20 },
    transition: { duration: 0.3 },
  }

  return (
    <div className="min-h-screen bg-brand-sand py-12 lg:py-20">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Back to cart */}
        {step < 3 && (
          <div className="mb-6">
            <Link
              href="/cart"
              className="text-sm text-brand-muted hover:text-brand-ink transition-colors duration-200 inline-flex items-center gap-1"
            >
              ← Back to cart
            </Link>
          </div>
        )}

        <StepIndicator step={step} />

        <div className="lg:grid lg:grid-cols-5 lg:gap-10">
          {/* Main form area: 3 cols */}
          <div className="lg:col-span-3">
            <div className="bg-white rounded-2xl shadow-sm border border-brand-border p-6 lg:p-8">
              <AnimatePresence mode="wait">
                {/* Step 1: Contact Details */}
                {step === 1 && (
                  <motion.div key="step1" {...slideProps}>
                    <h2 className="text-xl font-medium text-brand-ink mb-6">
                      Contact Details
                    </h2>
                    <form onSubmit={handleContactSubmit} noValidate className="space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                        <InputField
                          label="First name"
                          id="firstName"
                          value={contact.firstName}
                          onChange={(v) => updateContact('firstName', v)}
                          onBlur={() => blurField('firstName')}
                          error={errors.firstName}
                          required
                          autoComplete="given-name"
                        />
                        <InputField
                          label="Last name"
                          id="lastName"
                          value={contact.lastName}
                          onChange={(v) => updateContact('lastName', v)}
                          onBlur={() => blurField('lastName')}
                          error={errors.lastName}
                          required
                          autoComplete="family-name"
                        />
                      </div>
                      <InputField
                        label="Email address"
                        id="email"
                        type="email"
                        value={contact.email}
                        onChange={(v) => updateContact('email', v)}
                        onBlur={() => blurField('email')}
                        error={errors.email}
                        required
                        autoComplete="email"
                        describedBy="email-consent"
                      />
                      {/* POPIA notice at the point of capture (KI057): the address saved
                          here also receives the cart reminders. */}
                      <p id="email-consent" className="-mt-3 text-xs leading-relaxed text-brand-muted">
                        We send your order confirmation to this address. If you leave before
                        paying, we may email you up to three reminders about the items in this
                        cart. Every reminder has an unsubscribe link. See our{' '}
                        <Link href="/legal/privacy" className="underline hover:text-brand-ink">
                          Privacy Notice
                        </Link>
                        .
                      </p>
                      <InputField
                        label="Phone number"
                        id="phone"
                        type="tel"
                        value={contact.phone}
                        onChange={(v) => updateContact('phone', v)}
                        onBlur={() => blurField('phone')}
                        error={errors.phone}
                        autoComplete="tel"
                      />

                      {/* Billing country: recorded for the invoice. The payment
                          provider follows the cart currency, not this field. */}
                      <div>
                        <label
                          htmlFor="country"
                          className="block text-sm font-medium text-brand-ink mb-1.5"
                        >
                          Billing country
                        </label>
                        <select
                          id="country"
                          value={contact.country}
                          onChange={(e) =>
                            updateContact('country', e.target.value as 'ZA' | 'INTL')
                          }
                          className="w-full px-4 py-3 rounded-xl border border-brand-primary-300 bg-white text-brand-ink text-sm focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent transition-colors duration-200"
                        >
                          <option value="ZA">South Africa</option>
                          <option value="INTL">Outside South Africa (International)</option>
                        </select>
                      </div>

                      {/* Business checkout (Shayna, 22 Oct): company details for the invoice. */}
                      <div className="rounded-xl border border-brand-border p-4">
                        <label className="flex items-center gap-3 text-sm font-medium text-brand-ink cursor-pointer">
                          <input
                            id="isBusiness"
                            type="checkbox"
                            checked={isBusiness}
                            onChange={(e) => {
                              setIsBusiness(e.target.checked)
                              if (!e.target.checked) setBusinessErrors({})
                            }}
                            aria-controls="business-fields"
                            aria-expanded={isBusiness}
                            className="w-4 h-4 accent-brand-accent-600"
                          />
                          Buying for a business?
                        </label>
                        <p className="mt-1 ml-7 text-xs text-brand-muted">
                          Add your company details and they appear on your invoice.
                        </p>
                        {isBusiness && (
                          <div id="business-fields" className="mt-4 space-y-5">
                            <InputField
                              label="Company name"
                              id="companyName"
                              value={business.companyName}
                              onChange={(v) => updateBusiness('companyName', v)}
                              onBlur={() => blurBusinessField('companyName')}
                              error={businessErrors.companyName}
                              required
                              autoComplete="organization"
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                              <InputField
                                label="VAT number"
                                id="vatNumber"
                                value={business.vatNumber}
                                onChange={(v) => updateBusiness('vatNumber', v)}
                                onBlur={() => blurBusinessField('vatNumber')}
                                error={businessErrors.vatNumber}
                                autoComplete="off"
                              />
                              <InputField
                                label="Company registration number"
                                id="registrationNumber"
                                value={business.registrationNumber}
                                onChange={(v) => updateBusiness('registrationNumber', v)}
                                onBlur={() => blurBusinessField('registrationNumber')}
                                error={businessErrors.registrationNumber}
                                autoComplete="off"
                              />
                            </div>
                            <div>
                              <label htmlFor="companyAddress" className="block text-sm font-medium text-brand-ink mb-1.5">
                                Company billing address
                              </label>
                              <textarea
                                id="companyAddress"
                                rows={3}
                                value={business.address}
                                onChange={(e) => updateBusiness('address', e.target.value)}
                                onBlur={() => blurBusinessField('address')}
                                autoComplete="street-address"
                                aria-invalid={!!businessErrors.address}
                                aria-describedby={businessErrors.address ? 'companyAddress-error' : 'companyAddress-hint'}
                                className={`w-full px-4 py-3 rounded-xl border text-brand-ink placeholder-brand-muted text-sm transition-colors duration-200 outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent ${
                                  businessErrors.address ? 'border-red-600 bg-red-50' : 'border-brand-primary-300 bg-white hover:border-brand-primary-400'
                                }`}
                              />
                              {businessErrors.address ? (
                                <p id="companyAddress-error" className="mt-1 text-xs text-red-600" role="alert">
                                  {businessErrors.address}
                                </p>
                              ) : (
                                <p id="companyAddress-hint" className="mt-1 text-xs text-brand-muted">
                                  Optional. Leave blank to use your billing country above.
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="flex items-start gap-3 text-sm text-brand-ink cursor-pointer">
                          <input
                            id="acceptTerms"
                            type="checkbox"
                            checked={termsAccepted}
                            onChange={(e) => {
                              setTermsAccepted(e.target.checked)
                              if (e.target.checked) setTermsError(null)
                            }}
                            required
                            aria-invalid={!!termsError}
                            aria-describedby={termsError ? 'acceptTerms-error' : undefined}
                            className="mt-0.5 w-4 h-4 accent-brand-accent-600"
                          />
                          <span>
                            I have read and accept the{' '}
                            <Link
                              href="/legal/terms"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium underline underline-offset-4 hover:text-brand-primary"
                            >
                              Terms and Conditions
                            </Link>
                          </span>
                        </label>
                        <CheckoutTermsDetails />
                        {termsError && (
                          <p id="acceptTerms-error" className="mt-1 ml-7 text-xs text-red-600" role="alert">
                            {termsError}
                          </p>
                        )}
                      </div>

                      {/* The Privacy Notice is linked under the email field above. */}
                      <MarketingOptIn
                        idPrefix="checkout"
                        value={marketing}
                        onChange={(next) => {
                          setMarketing(next)
                          if (marketingError) setMarketingError(marketingChoiceError(next))
                        }}
                        error={marketingError}
                        showPrivacyLink={false}
                        disabled={isSubmitting}
                      />

                      <div className="pt-2">
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="w-full py-4 px-6 rounded-button text-base font-medium bg-brand-accent-600 hover:bg-brand-accent-700 disabled:opacity-60 disabled:cursor-wait text-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg flex items-center justify-center gap-2"
                        >
                          {isSubmitting ? 'Saving...' : 'Continue to Payment'}
                          {!isSubmitting && <ChevronRight className="w-4 h-4" />}
                        </button>
                      </div>
                    </form>
                  </motion.div>
                )}

                {/* Step 2: Payment */}
                {step === 2 && (
                  <motion.div key="step2" {...slideProps}>
                    <h2 className="text-xl font-medium text-brand-ink mb-2">
                      Payment
                    </h2>
                    <p className="text-sm text-brand-muted mb-6">
                      {isFreeOrder
                        ? 'Your voucher covers the full amount. There is nothing to pay.'
                        : gateway === 'payfast'
                          ? 'You will be securely redirected to PayFast to complete your payment. Apple Pay is available on Apple devices.'
                          : 'You will be securely redirected to PayPal to complete your payment.'}
                    </p>

                    {/* Billing summary */}
                    <div className="bg-brand-sand rounded-xl p-4 mb-6 space-y-1 text-sm">
                      <p className="text-brand-ink">
                        <span className="font-medium">Name:</span>{' '}
                        {contact.firstName} {contact.lastName}
                      </p>
                      <p className="text-brand-ink">
                        <span className="font-medium">Email:</span> {contact.email}
                      </p>
                      <p className="text-brand-ink">
                        <span className="font-medium">Billing country:</span>{' '}
                        {contact.country === 'ZA' ? 'South Africa' : 'International'}
                      </p>
                      {isBusiness && business.companyName.trim() && (
                        <p className="text-brand-ink">
                          <span className="font-medium">Company:</span> {business.companyName.trim()}
                          {business.vatNumber.trim() ? ` (VAT ${normaliseBusiness(business).vatNumber})` : ''}
                        </p>
                      )}
                      <button
                        onClick={() => setStep(1)}
                        className="text-brand-accent text-xs underline underline-offset-4 hover:text-brand-primary transition-colors duration-200 mt-1"
                      >
                        Edit
                      </button>
                    </div>

                    {/* Voucher code */}
                    <div className="mb-6">
                      {appliedVoucher ? (
                        <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-border bg-brand-sand px-4 py-3 text-sm">
                          <span className="inline-flex items-center gap-2 text-brand-ink">
                            <Tag className="w-4 h-4" aria-hidden="true" />
                            Voucher <span className="font-mono font-medium">{appliedVoucher}</span> applied
                          </span>
                          <button
                            type="button"
                            onClick={handleRemoveVoucher}
                            disabled={voucherBusy || isSubmitting}
                            aria-label={`Remove voucher ${appliedVoucher}`}
                            className="inline-flex items-center gap-1 text-xs text-brand-muted hover:text-brand-ink underline underline-offset-4 disabled:opacity-60 transition-colors duration-200"
                          >
                            <X className="w-3 h-3" aria-hidden="true" />
                            Remove
                          </button>
                        </div>
                      ) : (
                        <form onSubmit={handleApplyVoucher} noValidate className="flex gap-2">
                          <div className="flex-1">
                            <label htmlFor="voucher" className="sr-only">
                              Voucher code
                            </label>
                            <input
                              id="voucher"
                              type="text"
                              value={voucherInput}
                              onChange={(e) => {
                                setVoucherInput(e.target.value)
                                if (voucherError) setVoucherError(null)
                              }}
                              placeholder="Voucher code"
                              autoComplete="off"
                              autoCapitalize="characters"
                              aria-invalid={!!voucherError}
                              aria-describedby={voucherError ? 'voucher-error' : undefined}
                              className={`w-full px-4 py-3 rounded-xl border text-brand-ink placeholder-brand-muted text-sm uppercase transition-colors duration-200 outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent ${
                                voucherError ? 'border-red-600 bg-red-50' : 'border-brand-primary-300 bg-white hover:border-brand-primary-400'
                              }`}
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={voucherBusy || isSubmitting || !voucherInput.trim()}
                            className="px-5 py-3 rounded-xl text-sm font-medium border border-brand-primary-300 text-brand-ink hover:bg-brand-sand disabled:opacity-60 disabled:cursor-not-allowed transition-all duration-300"
                          >
                            {voucherBusy ? 'Applying...' : 'Apply'}
                          </button>
                        </form>
                      )}
                      {voucherError && (
                        <p id="voucher-error" className="mt-1 text-xs text-red-600" role="alert">
                          {voucherError}
                        </p>
                      )}
                    </div>

                    {paymentError && (
                      <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700" role="alert">
                        {paymentError}
                        {staleCart && cart && (
                          <button
                            type="button"
                            onClick={() => clearCart(cart.id)}
                            className="block mt-2 font-medium text-red-700 underline underline-offset-2 transition-all duration-300 hover:text-red-900"
                          >
                            Empty my cart and start again
                          </button>
                        )}
                      </div>
                    )}

                    {isFreeOrder ? (
                      <>
                        <button
                          onClick={handlePlaceFreeOrder}
                          disabled={isSubmitting || voucherBusy}
                          className="w-full py-4 px-6 rounded-button text-base font-medium bg-brand-accent-600 hover:bg-brand-accent-700 disabled:opacity-60 disabled:cursor-wait text-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg flex items-center justify-center gap-2"
                        >
                          <Lock className="w-4 h-4" aria-hidden="true" />
                          {isSubmitting ? 'Placing your order...' : 'Place order'}
                        </button>
                        <p className="text-xs text-brand-muted text-center mt-4">
                          Secure checkout · No payment needed · Your confirmation will arrive by email
                        </p>
                      </>
                    ) : gateway === 'payfast' ? (
                      <>
                        <button
                          onClick={handlePayWithPayFast}
                          disabled={isSubmitting}
                          className="w-full py-4 px-6 rounded-button text-base font-medium bg-brand-accent-600 hover:bg-brand-accent-700 disabled:opacity-60 disabled:cursor-wait text-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg flex items-center justify-center gap-2"
                        >
                          <Lock className="w-4 h-4" aria-hidden="true" />
                          {isSubmitting ? 'Preparing payment...' : 'Pay with PayFast'}
                        </button>
                        <p className="text-xs text-brand-muted text-center mt-4">
                          Secure checkout · Secured by PayFast · South Africa&apos;s leading payment gateway
                        </p>
                      </>
                    ) : (
                      <>
                        {/* PayPal's own blue was the last colour on the site;
                            Johan asked for it black on 16 Sep, so it now uses
                            the same accent fill as the PayFast button. */}
                        <button
                          onClick={handlePayWithPayPal}
                          disabled={isSubmitting}
                          className="w-full py-4 px-6 rounded-button text-base font-medium bg-brand-accent-600 hover:bg-brand-accent-700 disabled:opacity-60 disabled:cursor-wait text-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg flex items-center justify-center gap-2"
                        >
                          <Lock className="w-4 h-4" aria-hidden="true" />
                          {isSubmitting ? 'Preparing payment...' : 'Pay with PayPal'}
                        </button>
                        <p className="text-xs text-brand-muted text-center mt-4">
                          Secure checkout · Secured by PayPal · Accepted worldwide
                        </p>
                      </>
                    )}
                  </motion.div>
                )}

                {/* Step 3: Redirecting */}
                {step === 3 && (
                  <motion.div key="step3" {...slideProps} className="text-center py-8">
                    <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-brand-accent/10 mb-2">
                      <Lock className="w-6 h-6 text-brand-accent" aria-hidden="true" />
                    </div>
                    <p className="text-xs uppercase tracking-widest text-brand-muted mb-6">Secure checkout</p>
                    <h2 className="text-xl font-medium text-brand-ink mb-2">
                      {payPalApprovalUrl ? 'Redirecting to PayPal' : 'Redirecting to PayFast'}
                    </h2>
                    <p className="text-sm text-brand-muted mb-6">
                      Please wait, you are being securely redirected to complete your payment.
                    </p>
                    <div className="flex justify-center gap-1.5">
                      {[0, 1, 2].map((i) => (
                        <motion.div
                          key={i}
                          className="w-2 h-2 rounded-full bg-brand-accent"
                          animate={{ opacity: [0.3, 1, 0.3] }}
                          transition={{ repeat: Infinity, duration: 1.2, delay: i * 0.4 }}
                        />
                      ))}
                    </div>

                    {payFastData && (
                      <PayFastRedirectForm
                        params={payFastData.params}
                        endpoint={payFastData.endpoint}
                      />
                    )}

                    {payPalApprovalUrl && (
                      <PayPalRedirect approvalUrl={payPalApprovalUrl} />
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Order summary: 2 cols */}
          <div className="mt-8 lg:mt-0 lg:col-span-2">
            <OrderSideBar />
          </div>
        </div>
      </div>
    </div>
  )
}
