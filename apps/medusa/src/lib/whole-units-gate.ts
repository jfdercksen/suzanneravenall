import { cartPredatesWholeUnits, wholeUnitsSinceOf } from "@suzanne/integrations"

// ContainerRegistrationKeys.QUERY, spelled out: importing @medusajs/framework
// here would load the ORM into every unit test that touches this gate.
const QUERY = "query"

/**
 * The Medusa side of the switch from cents to whole units (Dec 2026): one
 * marker, store.metadata.whole_units_since, written by the price conversion in
 * the same transaction as the prices. See packages/integrations/src/whole-units.ts.
 */

type QueryGraph = {
  graph(input: { entity: string; fields: string[]; filters?: Record<string, unknown> }): Promise<{ data: unknown[] }>
}
type Resolver = { resolve<T = unknown>(key: string): T }

/** The conversion time in ms, or null while the shop is not converted. A failed read throws. */
export async function readWholeUnitsSince(container: Resolver): Promise<number | null> {
  const query = container.resolve<QueryGraph>(QUERY)
  const { data } = await query.graph({ entity: "store", fields: ["id", "metadata"] })
  return wholeUnitsSinceOf((data[0] as { metadata?: unknown } | undefined)?.metadata)
}

/** True when the store is converted; a script that writes whole-unit prices refuses to run otherwise. */
export async function assertWholeUnitsShop(container: Resolver, scriptName: string): Promise<void> {
  if ((await readWholeUnitsSince(container)) !== null) return
  throw new Error(
    `${scriptName}: this shop's prices are still in cents (no whole_units_since marker on the store). ` +
      `This script writes whole units, so it would leave prices 100 times too low once the conversion runs. ` +
      `Run whole-units-2026-12-19.ts first.`,
  )
}

type Req = { params?: Record<string, string>; scope: Resolver }
type Res = { status(code: number): { json(body: unknown): void } }

/**
 * POST /store/carts/:id/complete refuses a cart priced in cents: one made
 * before the conversion, or any cart while the shop is not converted. Covers
 * every way an order is placed (the PayFast ITN, PayPal capture and webhook,
 * free vouchers, and a direct call to the store API). Fails closed.
 */
export async function wholeUnitsCompleteGate(req: Req, res: Res, next: (err?: unknown) => void): Promise<void> {
  const cartId = req.params?.id ?? ""
  try {
    const since = await readWholeUnitsSince(req.scope)
    const query = req.scope.resolve<QueryGraph>(QUERY)
    const { data } = await query.graph({ entity: "cart", fields: ["id", "created_at"], filters: { id: cartId } })
    const cart = data[0] as { created_at?: string | Date | null } | undefined
    // An unknown cart is left to Medusa's own 404.
    if (cart && cartPredatesWholeUnits(cart.created_at ?? null, since)) {
      console.warn(`[whole-units] refused to complete cart ${cartId}: ${since === null ? "shop not converted yet" : "cart made before the conversion"}`)
      res.status(409).json({
        type: "not_allowed",
        message: since === null ? "Checkout is closed while the shop is updated." : "This cart was started before the prices were updated.",
      })
      return
    }
    next()
  } catch (err) {
    console.error(`[whole-units] could not check cart ${cartId} before completing: ${err instanceof Error ? err.message : String(err)}`)
    res.status(503).json({ type: "unexpected_state", message: "Checkout is closed for a moment. Please try again." })
  }
}
