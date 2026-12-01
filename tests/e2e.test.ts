// End to end over the 13 real invoices: stored extractions + real PDFs + real CSV data -> decisions.
// Needs the database (extractions are stored there). Skipped when .env is missing.
// The expected values below are the audit's reading, now reconciled with the user's answer key (decisions agree on all 13;
// inv_02, inv_08 and inv_09 reasons were settled by the user). Columns: decision, work order, failed rules, unknown rules.
import { describe, expect, it } from 'vitest'
import { serviceClient } from '../src/ingest/load'
import { contextFromDb } from '../src/rules/context'
import { decideAll } from '../src/rules/engine'
import { loadFacts } from '../src/rules/run'

const hasDb = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)

describe.skipIf(!hasDb)('13 real invoices', () => {
  it('produces the expected decision, matched work order and failed rules for each', async () => {
    const db = serviceClient()
    const outcomes = decideAll(await loadFacts(db), await contextFromDb(db))
    const got = Object.fromEntries(outcomes.map((o) => [o.invoice.fileName.replace('.pdf', ''), [o.decision.decision, o.decision.matchedWorkOrderId, o.decision.failedRules.join(' '), o.decision.unknownRules.join(' ')]]))
    expect(got).toEqual({
      inv_01: ['approve', 'WO-1004', '', ''],
      inv_02: ['hold', 'WO-1007', '9', ''],
      inv_03: ['hold', null, '1 7', '2 3 4 5'],
      inv_04: ['approve', 'WO-1001', '', ''],
      inv_05: ['hold', 'WO-1006', '6', ''],
      inv_06: ['hold', 'WO-1009', '4', '7'],
      inv_07: ['approve', 'WO-1003', '', ''],
      inv_08: ['hold', 'WO-1002', '2 5 10', ''],
      inv_09: ['reject', 'WO-1004', '8', ''],
      inv_10: ['approve', 'WO-1008', '', ''],
      inv_11: ['approve', 'WO-1002', '', ''],
      inv_12: ['hold', 'WO-1010', '3', ''],
      inv_13: ['hold', 'WO-1005', '5', ''],
    })
  })
  it('never approves an invoice that has any rule not passed', async () => {
    const db = serviceClient()
    const outcomes = decideAll(await loadFacts(db), await contextFromDb(db))
    for (const o of outcomes.filter((x) => x.decision.decision === 'approve')) {
      expect(o.results.every((r) => r.passed === true), o.invoice.fileName).toBe(true)
      expect(o.invoice.extraction.confidence).toBe('high')
    }
    expect(outcomes).toHaveLength(13)
  })
  it('approves nothing when the AI service was unavailable for every invoice', async () => {
    const db = serviceClient()
    const facts = (await loadFacts(db)).map((f) => ({
      ...f, extraction: { status: 'api_unavailable' as const, confidence: 'low' as const, textLayer: null },
      vendorName: null, invoiceNumberNorm: null, totalCents: null, workOrderRef: null, lines: [], notes: null, billTo: null,
    }))
    const outcomes = decideAll(facts, await contextFromDb(db))
    expect(outcomes.filter((o) => o.decision.decision === 'approve')).toHaveLength(0)
    expect(outcomes.every((o) => o.decision.reason.includes('extraction unavailable') || o.decision.decision === 'reject')).toBe(true)
  })
})
