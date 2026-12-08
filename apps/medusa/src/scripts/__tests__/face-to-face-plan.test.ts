import { describe, it, expect } from "vitest"
import { isInPersonSession, sessionDurationMinutes } from "@suzanne/integrations"
import { FACE_TO_FACE_RENAMES, planFaceToFace } from "../lib/face-to-face-plan"

const product = (titles: string[]) => ({
  handle: "rapid-repatterning-session",
  variants: titles.map((title, i) => ({ id: `variant_${i}`, title })),
})

describe("planFaceToFace", () => {
  it("renames the two in-person variants and nothing else", () => {
    const plan = planFaceToFace([product(["60 min online", "60 min in-person", "90 min in-person", "Package of 04 (60 min online)"])])
    expect(plan.renames).toEqual([
      { variantId: "variant_1", from: "60 min in-person", to: "60 min face-to-face" },
      { variantId: "variant_2", from: "90 min in-person", to: "90 min face-to-face" },
    ])
    expect(plan.missing).toEqual([])
  })

  it("plans nothing on a second run", () => {
    const plan = planFaceToFace([product(["60 min face-to-face", "90 min face-to-face"])])
    expect(plan.renames).toEqual([])
    expect(plan.alreadyRenamed).toEqual(["60 min face-to-face", "90 min face-to-face"])
  })

  it("reports a missing product or variant", () => {
    expect(planFaceToFace([]).missing).toEqual(["product rapid-repatterning-session"])
    expect(planFaceToFace([product(["60 min in-person"])]).missing).toEqual(['variant "90 min in-person" on rapid-repatterning-session'])
  })

  it("keeps the in-person rule and the session length on the new titles", () => {
    for (const { to } of FACE_TO_FACE_RENAMES) {
      expect(isInPersonSession({ productHandle: "rapid-repatterning-session", productTitle: "Rapid Repatterning Session", variantTitle: to })).toBe(true)
    }
    expect(sessionDurationMinutes({ productHandle: "rapid-repatterning-session", productTitle: "Rapid Repatterning Session", variantTitle: "90 min face-to-face" })).toBe(90)
  })
})
