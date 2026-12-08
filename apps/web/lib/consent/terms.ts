/**
 * The version of the Terms and Conditions a buyer accepted at checkout, stored
 * with the tick in the order metadata as terms_version (Consent Register,
 * Johan to Suzanne and Shayna, 8 Dec 2026).
 *
 * The version is the page's "Last updated" date, plus a marker when the
 * session rules section (4A, D024) is shown, because switching it on changes
 * the text the buyer agreed to. Change TERMS_LAST_UPDATED whenever the terms
 * text changes: the page shows it and every new tick then carries the new
 * version.
 */

export const TERMS_LAST_UPDATED = '25 November 2026'

/** "25 November 2026" -> "2026-11-25"; the input is a constant, so a bad value is a test failure, not a runtime case. */
export function isoDate(longDate: string): string {
  const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
  const m = /^(\d{1,2}) ([A-Za-z]+) (\d{4})$/.exec(longDate.trim())
  const month = m ? months.indexOf(m[2].toLowerCase()) + 1 : 0
  if (!m || month === 0) return longDate.trim()
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`
}

/** The stored version, e.g. "terms-2026-11-25" or "terms-2026-11-25+session-rules". */
export function termsVersion(sessionRulesShown: boolean): string {
  return `terms-${isoDate(TERMS_LAST_UPDATED)}${sessionRulesShown ? '+session-rules' : ''}`
}
