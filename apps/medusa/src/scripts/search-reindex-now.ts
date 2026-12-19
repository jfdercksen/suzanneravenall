/**
 * Runs the nightly MeiliSearch rebuild (jobs/search-reindex.ts) now, e.g.
 * straight after whole-units-2026-12-19.ts, whose raw price update fires no
 * product events. Inside the medusa container:
 *
 *   docker compose exec medusa npx medusa exec ./src/scripts/search-reindex-now.ts
 *
 * Same code as the 00:00 UTC job: upserts published products, deletes stale
 * documents (with the job's guard), one staff alert on failure. Respects
 * AUTOMATION_SEARCH_SYNC (off = does nothing).
 */

import type { ExecArgs } from "@medusajs/framework/types"
import searchReindex from "../jobs/search-reindex"

export default async function searchReindexNow({ container }: ExecArgs): Promise<void> {
  console.log("[search-reindex-now] starting")
  await searchReindex(container)
  console.log("[search-reindex-now] done (see the [search-reindex] line above for counts)")
}
