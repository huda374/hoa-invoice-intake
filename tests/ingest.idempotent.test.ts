import { describe, expect, it } from 'vitest'
import { runIngest, serviceClient } from '../src/ingest/load'

const hasDb = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)

describe.skipIf(!hasDb)('ingestion against the database', () => {
  it('running ingest twice gives identical row counts', async () => {
    const db = serviceClient()
    const first = await runIngest('data', db)
    const second = await runIngest('data', db)
    expect(second).toEqual(first)
    expect(first.invoices).toBe(13)
    expect(first.vendors).toBe(13)
  })
})
