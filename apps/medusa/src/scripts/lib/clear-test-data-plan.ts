/**
 * The plan behind clear-test-data-2026-12-19.ts: the shop's test orders,
 * customers and open carts are soft-deleted before go-live, so the first real
 * order is number 1001 (Johan, 19 Dec 2026). Pure, no I/O.
 *
 * Nothing is deleted that is not on an approved list: the dry run writes every
 * candidate to a CSV, Johan marks each row he approves (approve = yes), and the
 * apply run deletes only those rows that still exist and still match the id,
 * kind and email on the list. Soft delete only (deleted_at): the rows stay in
 * the database and can be restored. Payments, refunds and invoices in Sage,
 * Thinkific enrolments and Vtiger contacts are NOT touched here; the run
 * lists the buyer emails for those systems, each handled by hand.
 */

export type ClearKind = "order" | "customer" | "cart"

export type Candidate = {
  kind: ClearKind
  id: string
  /** display_id for an order, empty otherwise. */
  number: string
  email: string
  created_at: string
  /** Total in the order's or cart's own currency, as stored (cents before the switch). */
  total: string
  currency: string
  note: string
}

export type ApprovedRow = { kind: string; id: string; email: string; approve: string }

export type ClearPlan = {
  toDelete: Record<ClearKind, string[]>
  /** Candidates not approved on the list: left alone. */
  notApproved: Candidate[]
  /** Approved rows that are gone or no longer match (kind or email changed): left alone. */
  stale: ApprovedRow[]
  /** Buyer emails of the orders to delete, for the Thinkific and Vtiger lists. */
  emails: string[]
}

export const FIRST_REAL_ORDER = 1001

const yes = (v: string) => /^(y|yes|true|1|x)$/i.test(v.trim())

export function planClear(candidates: Candidate[], approved: ApprovedRow[]): ClearPlan {
  const byKey = new Map(candidates.map((c) => [`${c.kind}:${c.id}`, c]))
  const toDelete: Record<ClearKind, string[]> = { order: [], customer: [], cart: [] }
  const stale: ApprovedRow[] = []
  const chosen = new Set<string>()

  for (const row of approved) {
    if (!yes(row.approve)) continue
    const c = byKey.get(`${row.kind}:${row.id}`)
    if (!c || c.email.trim().toLowerCase() !== row.email.trim().toLowerCase()) {
      stale.push(row)
      continue
    }
    if (chosen.has(`${c.kind}:${c.id}`)) continue
    chosen.add(`${c.kind}:${c.id}`)
    toDelete[c.kind].push(c.id)
  }

  const emails = [
    ...new Set(
      candidates
        .filter((c) => c.kind === "order" && chosen.has(`order:${c.id}`) && c.email)
        .map((c) => c.email.trim().toLowerCase()),
    ),
  ].sort()

  return {
    toDelete,
    notApproved: candidates.filter((c) => !chosen.has(`${c.kind}:${c.id}`)),
    stale,
    emails,
  }
}

/**
 * Restart order numbers at FIRST_REAL_ORDER only when no live order is left
 * and no order (deleted ones included) has reached that number: a reset must
 * never hand out a number that is already printed on an invoice.
 */
export function sequenceResetAllowed(liveOrdersLeft: number, maxDisplayId: number): { ok: boolean; reason: string } {
  if (liveOrdersLeft > 0) return { ok: false, reason: `${liveOrdersLeft} live order(s) remain` }
  if (maxDisplayId >= FIRST_REAL_ORDER) return { ok: false, reason: `order number ${maxDisplayId} is already at or past ${FIRST_REAL_ORDER}` }
  return { ok: true, reason: `next order will be ${FIRST_REAL_ORDER}` }
}

function cell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export const CSV_HEADER = ["approve", "kind", "id", "number", "email", "created_at", "total", "currency", "note"]

/** The list Johan approves: put "yes" in the first column of each row to delete. */
export function candidatesCsv(candidates: Candidate[]): string {
  const lines = [CSV_HEADER.join(",")]
  for (const c of candidates) lines.push(["", c.kind, c.id, c.number, c.email, c.created_at, c.total, c.currency, c.note].map(cell).join(","))
  return lines.join("\r\n") + "\r\n"
}

/** Minimal CSV reader for the approved list (quoted cells, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ""
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === ",") {
      row.push(cur)
      cur = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++
      row.push(cur)
      if (row.some((c) => c !== "")) rows.push(row)
      row = []
      cur = ""
    } else cur += ch
  }
  if (cur !== "" || row.length > 0) {
    row.push(cur)
    if (row.some((c) => c !== "")) rows.push(row)
  }
  return rows
}

export function approvedRows(text: string): ApprovedRow[] {
  const [header, ...rest] = parseCsv(text.replace(/^﻿/, ""))
  if (!header) return []
  const col = (name: string) => header.findIndex((h) => h.trim().toLowerCase() === name)
  const [a, k, i, e] = [col("approve"), col("kind"), col("id"), col("email")]
  if (a < 0 || k < 0 || i < 0 || e < 0) throw new Error("the approved list needs the columns approve, kind, id and email")
  return rest.map((r) => ({ approve: r[a] ?? "", kind: (r[k] ?? "").trim(), id: (r[i] ?? "").trim(), email: r[e] ?? "" }))
}
