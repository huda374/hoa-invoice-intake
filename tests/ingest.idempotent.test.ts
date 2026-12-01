import { describe, expect, it } from 'vitest'
import { runIngest, serviceClient } from '../src/ingest/load'

const hasDb = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)

describe.skipIf(!hasDb)('ingestion against the database', () => {
  it('running ingest twice gives identical row counts', async () => {
    const db = serviceClient()
    const first = await runIngest('data', db)
    const second = await runIngest('data', db)
    // Only the tables ingestion writes. Other test files run in parallel and briefly add review actions, so those are excluded.
    const owned = ['associations', 'association_streets', 'vendors', 'vendor_source_records', 'vendor_aliases', 'work_orders', 'invoices']
    for (const t of owned) expect(second[t], t).toBe(first[t])
    expect(first.invoices).toBe(13)
    expect(first.vendors).toBe(13)
  })
})
