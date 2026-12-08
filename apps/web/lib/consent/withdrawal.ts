import { z } from 'zod'
import { MARKETING_CHANNELS } from './marketing'
import { RECEIVED_VIA_LABELS, type ReceivedVia } from './register'

/** The staff form on /staff/consent that logs a withdrawal or a marketing opt-out. */
const VIA = Object.keys(RECEIVED_VIA_LABELS) as [ReceivedVia, ...ReceivedVia[]]
const DAY_MS = 24 * 60 * 60 * 1000

export const withdrawalFormSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    client_name: z.string().trim().max(200).default(''),
    kind: z.enum(['withdrawal', 'marketing_opt_out']),
    channels: z.array(z.enum(MARKETING_CHANNELS)).default([]),
    received_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    received_via: z.enum(VIA),
    notes: z.string().trim().max(2000).default(''),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'marketing_opt_out' && v.channels.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['channels'], message: 'channels' })
    }
  })

/** The day it was received, as midday Johannesburg time; null when not a real date, in the future or over two years ago. */
export function receivedAt(day: string, now: Date): string | null {
  const at = new Date(`${day}T12:00:00+02:00`)
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day) return null
  if (day > sastDay(now)) return null
  if (at.getTime() < now.getTime() - 731 * DAY_MS) return null
  return at.toISOString()
}

/** Today's date in Johannesburg, "YYYY-MM-DD". */
export function sastDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(now)
}

/**
 * The end of the day a logged withdrawal is due to be actioned: 5 working days after it
 * was received (the team's procedure), counting Monday to Friday in
 * Johannesburg. Public holidays are not counted out, so the date is on the
 * safe side by a day at most around a holiday.
 */
export function actionDueBy(receivedIso: string): Date {
  const day = new Date(receivedIso)
  let left = 5
  while (left > 0) {
    day.setUTCDate(day.getUTCDate() + 1)
    const weekday = new Date(day.getTime() + 2 * 60 * 60 * 1000).getUTCDay()
    if (weekday !== 0 && weekday !== 6) left--
  }
  // The whole of that day: 23:59:59 Johannesburg time.
  return new Date(`${sastDay(day)}T23:59:59+02:00`)
}
