/**
 * The face-to-face rename (Johan, 8 Dec 2026): the two in-person variants of
 * the Rapid Repatterning Session read "face-to-face", the wording the client
 * text already uses (apps/web/lib/booking/in-person-copy.ts). Only the variant
 * title changes; the "60 min" / "90 min" stays, so the session length and the
 * in-person rule (isInPersonSession) read the new title the same way.
 */

export const FACE_TO_FACE_HANDLE = "rapid-repatterning-session"

export const FACE_TO_FACE_RENAMES: ReadonlyArray<{ from: string; to: string }> = [
  { from: "60 min in-person", to: "60 min face-to-face" },
  { from: "90 min in-person", to: "90 min face-to-face" },
]

export type FaceToFaceProduct = {
  handle: string
  variants?: Array<{ id: string; title: string | null }> | null
}

export type FaceToFacePlan = {
  renames: Array<{ variantId: string; from: string; to: string }>
  alreadyRenamed: string[]
  missing: string[]
}

export function planFaceToFace(products: FaceToFaceProduct[]): FaceToFacePlan {
  const plan: FaceToFacePlan = { renames: [], alreadyRenamed: [], missing: [] }
  const product = products.find((p) => p.handle === FACE_TO_FACE_HANDLE)
  if (!product) {
    plan.missing.push(`product ${FACE_TO_FACE_HANDLE}`)
    return plan
  }
  const variants = product.variants ?? []
  for (const { from, to } of FACE_TO_FACE_RENAMES) {
    const old = variants.find((v) => (v.title ?? "").trim() === from)
    if (old) {
      plan.renames.push({ variantId: old.id, from, to })
    } else if (variants.some((v) => (v.title ?? "").trim() === to)) {
      plan.alreadyRenamed.push(to)
    } else {
      plan.missing.push(`variant "${from}" on ${FACE_TO_FACE_HANDLE}`)
    }
  }
  return plan
}
