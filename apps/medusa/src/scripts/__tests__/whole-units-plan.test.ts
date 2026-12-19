import { describe, expect, it } from "vitest"
import { centsToUnits, planCsv, planWholeUnits, rawFor, type PriceRow } from "../lib/whole-units-plan"

const row = (over: Partial<PriceRow>): PriceRow => ({
  id: "price_1",
  price_set_id: "pset_1",
  currency_code: "zar",
  amount: 166000,
  raw_amount: { value: "166000", precision: 20 },
  rules_count: 0,
  price_list_id: null,
  rule_attributes: [],
  product_title: "Programme",
  variant_title: "Self-study",
  product_status: "published",
  ...over,
})

describe("centsToUnits", () => {
  it("divides by 100 to the cent without float noise", () => {
    expect(centsToUnits(166000)).toBe(1660)
    expect(centsToUnits(1750)).toBe(17.5)
    expect(centsToUnits(1795)).toBe(17.95)
    expect(centsToUnits(0)).toBe(0)
  })
})

describe("rawFor", () => {
  it("keeps the stored precision and writes the value as text", () => {
    expect(rawFor(17.5, { value: "1750", precision: 20 })).toEqual({ value: "17.5", precision: 20 })
    expect(rawFor(1660, null)).toEqual({ value: "1660", precision: 20 })
  })
})

describe("planWholeUnits", () => {
  it("converts every price and its raw amount", () => {
    const plan = planWholeUnits([row({}), row({ id: "price_2", currency_code: "usd", amount: 1750, raw_amount: { value: "1750", precision: 20 } })], [])
    expect(plan.blockers).toEqual([])
    expect(plan.updates.map((u) => [u.id, u.from, u.to, u.rawTo.value])).toEqual([
      ["price_1", 166000, 1660, "1660"],
      ["price_2", 1750, 17.5, "17.5"],
    ])
  })

  it("keeps a R0 price at 0 with a warning", () => {
    const plan = planWholeUnits([row({ amount: 0, raw_amount: { value: "0", precision: 20 } })], [])
    expect(plan.updates[0]?.to).toBe(0)
    expect(plan.warnings.join(" ")).toMatch(/R0/)
  })

  it("blocks a nonzero price that already looks like whole units, and flags odd cents", () => {
    const plan = planWholeUnits(
      [
        row({ id: "typed", amount: 950, raw_amount: { value: "950" } }),
        row({ id: "odd", amount: 166050, raw_amount: { value: "166050" } }),
      ],
      [],
    )
    expect(plan.blockers.join("\n")).toMatch(/price typed .*950: under 1000 cents, it looks already in whole units/)
    expect(plan.warnings.join("\n")).toMatch(/price odd .*becomes 1660\.5/)
  })

  it("lists prices edited since the deploy for a check by hand", () => {
    const plan = planWholeUnits(
      [
        row({ id: "recent", amount: 166000, updated_at: "2026-12-20T07:00:00Z" }),
        row({ id: "old", amount: 166000, updated_at: "2026-11-01T07:00:00Z" }),
      ],
      [],
      { editedSince: new Date("2026-12-20T06:00:00Z") },
    )
    expect(plan.warnings.join("\n")).toMatch(/price recent .*edited 2026-12-20T07:00:00\.000Z/)
    expect(plan.warnings.join("\n")).not.toMatch(/price old/)
    expect(plan.blockers).toEqual([])
  })

  it("makes a region-rule dollar price plain when its set has no plain dollar price", () => {
    const plan = planWholeUnits(
      [row({}), row({ id: "price_rule", currency_code: "usd", amount: 44000, raw_amount: { value: "44000" }, rules_count: 1, rule_attributes: ["region_id"] })],
      [],
    )
    expect(plan.rulesToPlain).toEqual([{ priceId: "price_rule", product: "Programme", variant: "Self-study", amount: 440 }])
    expect(plan.rulesKept).toEqual([])
  })

  it("keeps a rule price when the set already has a plain price in that currency", () => {
    const plan = planWholeUnits(
      [
        row({ id: "plain_usd", currency_code: "usd", amount: 50000, raw_amount: { value: "50000" } }),
        row({ id: "rule_usd", currency_code: "usd", amount: 44000, raw_amount: { value: "44000" }, rules_count: 1, rule_attributes: ["region_id"] }),
      ],
      [],
    )
    expect(plan.rulesToPlain).toEqual([])
    expect(plan.rulesKept.map((r) => r.priceId)).toEqual(["rule_usd"])
  })

  it("blocks on price lists, other rules, raw mismatches and amounts that look converted", () => {
    const plan = planWholeUnits(
      [
        row({ id: "a", price_list_id: "plist_1" }),
        row({ id: "b", rules_count: 1, rule_attributes: ["customer_group_id"] }),
        row({ id: "c", raw_amount: { value: "1" } }),
        row({ id: "d", amount: 17.5, raw_amount: { value: "17.5" } }),
        row({ id: "e", amount: "abc", raw_amount: null }),
      ],
      [],
    )
    const text = plan.blockers.join("\n")
    expect(text).toMatch(/price a .*price list/)
    expect(text).toMatch(/price b .*customer_group_id/)
    expect(text).toMatch(/price c .*raw_amount/)
    expect(text).toMatch(/price d .*not whole cents/)
    expect(text).toMatch(/price e .*unreadable/)
  })

  it("adds a missing dollar price to the one matching variant, and skips one already priced", () => {
    const rows = [
      row({ id: "z1", price_set_id: "pset_app", product_title: "Coaching App", variant_title: "Once-off" }),
      row({ id: "z2", price_set_id: "pset_rec", product_title: "Love", variant_title: "Recorded series" }),
      row({ id: "u2", price_set_id: "pset_rec", product_title: "Love", variant_title: "Recorded series", currency_code: "usd", amount: 30000, raw_amount: { value: "30000" } }),
    ]
    const plan = planWholeUnits(rows, [
      { productTitle: "Coaching App", variantTitle: "Once-off", currency: "usd", amount: 19 },
      { productTitle: "Love", variantTitle: "Recorded series", currency: "usd", amount: 300 },
      { productTitle: "Missing", variantTitle: "X", currency: "usd", amount: 1 },
    ])
    expect(plan.adds.map((a) => [a.productTitle, a.priceSetId, a.skip])).toEqual([
      ["Coaching App", "pset_app", null],
      ["Love", "pset_rec", "already has a usd price"],
      ["Missing", null, "no price set found for this product and variant"],
    ])
  })
})

describe("planCsv", () => {
  it("lists every price before and after, quoting cells with commas", () => {
    const plan = planWholeUnits([row({ product_title: "Love, Sex & Money" })], [])
    const csv = planCsv(plan)
    expect(csv.split("\r\n")[0]).toBe("price_id,product,variant,currency,before_cents,after_units,note")
    expect(csv).toContain('price_1,"Love, Sex & Money",Self-study,zar,166000,1660,')
  })
})
