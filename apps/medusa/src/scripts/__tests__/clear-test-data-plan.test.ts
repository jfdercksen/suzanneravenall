import { describe, expect, it } from "vitest"
import {
  approvedRows,
  candidatesCsv,
  parseCsv,
  planClear,
  sequenceResetAllowed,
  type Candidate,
} from "../lib/clear-test-data-plan"

const c = (kind: Candidate["kind"], id: string, email: string, number = ""): Candidate => ({
  kind, id, number, email, created_at: "2026-10-01T00:00:00Z", total: "", currency: "zar", note: "",
})

const candidates = [
  c("order", "order_1", "Test@Example.com", "1"),
  c("order", "order_2", "real@example.com", "2"),
  c("customer", "cus_1", "test@example.com"),
  c("cart", "cart_1", "test@example.com"),
]

describe("planClear", () => {
  it("deletes only approved rows whose kind, id and email still match", () => {
    const plan = planClear(candidates, [
      { approve: "yes", kind: "order", id: "order_1", email: "test@example.com" },
      { approve: "", kind: "order", id: "order_2", email: "real@example.com" },
      { approve: "Y", kind: "customer", id: "cus_1", email: "test@example.com" },
      { approve: "yes", kind: "cart", id: "cart_1", email: "someone-else@example.com" },
      { approve: "yes", kind: "order", id: "order_gone", email: "x@example.com" },
    ])
    expect(plan.toDelete).toEqual({ order: ["order_1"], customer: ["cus_1"], cart: [] })
    expect(plan.notApproved.map((n) => n.id)).toEqual(["order_2", "cart_1"])
    expect(plan.stale.map((s) => s.id)).toEqual(["cart_1", "order_gone"])
    expect(plan.emails).toEqual(["test@example.com"])
  })

  it("deletes nothing from an empty or unapproved list", () => {
    expect(planClear(candidates, []).toDelete).toEqual({ order: [], customer: [], cart: [] })
  })
})

describe("sequenceResetAllowed", () => {
  it("restarts only with no live orders and no number at 1001 or past", () => {
    expect(sequenceResetAllowed(0, 469).ok).toBe(true)
    expect(sequenceResetAllowed(1, 469)).toEqual({ ok: false, reason: "1 live order(s) remain" })
    expect(sequenceResetAllowed(0, 1001).ok).toBe(false)
  })
})

describe("the approved list", () => {
  it("round-trips through the candidates CSV with yes marked by hand", () => {
    const csv = candidatesCsv([c("order", "order_1", "a,b@example.com", "1")]).replace("\r\n,order", "\r\nyes,order")
    expect(approvedRows("﻿" + csv)).toEqual([{ approve: "yes", kind: "order", id: "order_1", email: "a,b@example.com" }])
  })

  it("reads quoted cells with doubled quotes and both line endings", () => {
    expect(parseCsv('a,"b ""c""",d\nx,y,z\r\n')).toEqual([["a", 'b "c"', "d"], ["x", "y", "z"]])
  })

  it("refuses a list without the needed columns", () => {
    expect(() => approvedRows("id,email\norder_1,a@b.c\n")).toThrow(/approve, kind, id and email/)
  })
})
