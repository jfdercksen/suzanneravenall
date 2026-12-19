import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { WHOLE_UNITS_MARKER } from "@suzanne/integrations"

// Whether the shop's prices are in whole units yet, for the web checkout gate
// (apps/web/lib/cart/whole-units.ts). Returns only the conversion time from
// the store metadata (null until the conversion has committed), nothing else
// about the store.
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "store", fields: ["id", "metadata"] })
  const metadata = ((data[0] as { metadata?: Record<string, unknown> | null } | undefined)?.metadata ?? {}) as Record<string, unknown>
  const raw = metadata[WHOLE_UNITS_MARKER]
  res.setHeader("Cache-Control", "no-store")
  res.json({ whole_units_since: typeof raw === "string" ? raw : null })
}
