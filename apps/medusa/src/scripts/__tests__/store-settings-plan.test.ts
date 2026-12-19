import { describe, expect, it } from "vitest"
import { planStoreSettings, STORE_NAME, type ProductFacts, type RegionFacts, type StoreFacts } from "../lib/store-settings-plan"

const regions: RegionFacts[] = [
  { id: "reg_sa", name: "South Africa", currency_code: "zar" },
  { id: "reg_intl", name: "International", currency_code: "usd" },
]
const store = (over: Partial<StoreFacts> = {}): StoreFacts => ({
  id: "store_1",
  name: "Medusa Store",
  default_region_id: null,
  default_sales_channel_id: "sc_default",
  supported_currencies: [{ currency_code: "eur", is_default: true }],
  ...over,
})
const product = (id: string, channels: string[]): ProductFacts => ({ id, title: id, status: "published", sales_channel_ids: channels })

describe("planStoreSettings", () => {
  it("renames the store, sets rand default plus dollars, and the South Africa region", () => {
    const plan = planStoreSettings(store(), regions, [])
    expect(plan.blockers).toEqual([])
    expect(plan.update).toEqual({
      name: STORE_NAME,
      supported_currencies: [
        { currency_code: "zar", is_default: true },
        { currency_code: "usd", is_default: false },
      ],
      default_region_id: "reg_sa",
    })
    expect(plan.changes.join("\n")).toMatch(/eur \(default\) -> zar \(default\), usd/)
  })

  it("plans nothing when the store is already set", () => {
    const plan = planStoreSettings(
      store({
        name: STORE_NAME,
        default_region_id: "reg_sa",
        supported_currencies: [
          { currency_code: "usd", is_default: false },
          { currency_code: "zar", is_default: true },
        ],
      }),
      regions,
      [product("p1", ["sc_default"])],
    )
    expect(plan.update).toEqual({})
    expect(plan.changes).toEqual([])
    expect(plan.linkProductIds).toEqual([])
  })

  it("links products in no sales channel to the default one", () => {
    const plan = planStoreSettings(store(), regions, [product("p1", []), product("p2", ["sc_default"])])
    expect(plan.linkProductIds).toEqual(["p1"])
  })

  it("blocks when the South Africa region is missing or a currency has no region", () => {
    const plan = planStoreSettings(store(), [{ id: "reg_intl", name: "International", currency_code: "usd" }], [])
    expect(plan.blockers.join("\n")).toMatch(/one region named "South Africa", found 0/)
    expect(plan.blockers.join("\n")).toMatch(/no region sells in zar/)
  })

  it("blocks linking when the store has no default sales channel", () => {
    const plan = planStoreSettings(store({ default_sales_channel_id: null }), regions, [product("p1", [])])
    expect(plan.blockers.join("\n")).toMatch(/no default channel/)
    expect(plan.linkProductIds).toEqual([])
  })
})
