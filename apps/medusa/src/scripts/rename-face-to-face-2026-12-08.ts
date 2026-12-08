/**
 * rename-face-to-face-2026-12-08.ts: the Rapid Repatterning Session's
 * "60 min in-person" and "90 min in-person" variants become "60 min
 * face-to-face" and "90 min face-to-face" (Johan, 8 Dec 2026). Runs inside
 * the medusa container:
 *
 *   Dry run (default, changes nothing):
 *     docker compose exec medusa npx medusa exec ./src/scripts/rename-face-to-face-2026-12-08.ts
 *   Apply:
 *     docker compose exec -e DRY_RUN=false medusa npx medusa exec ./src/scripts/rename-face-to-face-2026-12-08.ts
 *
 * Only the two variant titles change (lib/face-to-face-plan.ts). Handle,
 * prices, SKU, metadata (sage_item_code included), option values and past
 * orders are untouched. Every change prints as old -> new with the variant id,
 * which is the record to put a title back by hand. Idempotent: a second run
 * plans nothing. Exits non-zero when a variant is missing.
 */

import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateProductVariantsWorkflow } from "@medusajs/medusa/core-flows"
import { FACE_TO_FACE_HANDLE, planFaceToFace, type FaceToFaceProduct } from "./lib/face-to-face-plan"

type Query = {
  graph(input: { entity: string; fields: string[]; filters?: Record<string, unknown> }): Promise<{ data: unknown[] }>
}

export default async function renameFaceToFace({ container }: ExecArgs): Promise<void> {
  const dryRun = process.env.DRY_RUN !== "false"
  const log = (line: string) => console.log(`[face-to-face] ${line}`)
  log(dryRun ? "DRY RUN: nothing is written (DRY_RUN=false to apply)" : "APPLYING")

  const query = container.resolve(ContainerRegistrationKeys.QUERY) as Query
  const { data } = await query.graph({
    entity: "product",
    fields: ["handle", "variants.id", "variants.title"],
    filters: { handle: FACE_TO_FACE_HANDLE },
  })
  const plan = planFaceToFace(data as FaceToFaceProduct[])

  for (const m of plan.missing) log(`MISSING ${m}`)
  for (const t of plan.alreadyRenamed) log(`already "${t}"`)
  for (const r of plan.renames) log(`${r.variantId}: "${r.from}" -> "${r.to}"`)

  if (!dryRun) {
    for (const r of plan.renames) {
      await updateProductVariantsWorkflow(container).run({ input: { selector: { id: r.variantId }, update: { title: r.to } } })
    }
  }

  log(`${plan.renames.length} variant(s) ${dryRun ? "to rename" : "renamed"}, ${plan.alreadyRenamed.length} already renamed`)
  if (plan.missing.length > 0) process.exitCode = 1
}
