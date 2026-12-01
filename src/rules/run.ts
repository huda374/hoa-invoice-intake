// `npm run decide`: reads stored extractions, applies the rules, stores rule_results and decisions, writes the CSV.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PROMPT_VERSION } from '../extract/prompt'
import { readTextLayer } from '../extract/textlayer'
import { contextFromDb } from './context'
import { decideAll, type Outcome } from './engine'
import { buildInvoiceFacts, type ExtractionRow } from './facts'
import { dollars, resolveVendor } from './helpers'

async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data as T
}

export async function loadFacts(db: SupabaseClient, dataDir = 'data') {
  const invoices = await must<{ id: number; file_name: string; file_sha256: string }[]>(
    db.from('invoices').select('id,file_name,file_sha256').order('file_name'))
  const extractions = await must<(ExtractionRow & { file_sha256: string })[]>(
    db.from('extractions').select('file_sha256,status,confidence,text_layer,raw_json').eq('prompt_version', PROMPT_VERSION))
  const facts = []
  for (const inv of invoices) {
    const layer = await readTextLayer(new Uint8Array(readFileSync(join(dataDir, 'option_b_invoices/invoices', inv.file_name))))
    facts.push(buildInvoiceFacts(inv, extractions.find((e) => e.file_sha256 === inv.file_sha256) ?? null, layer.text))
  }
  return facts
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function writeDecisionsCsv(outcomes: Outcome[], ctx: Awaited<ReturnType<typeof contextFromDb>>, path = 'output/invoice_decisions.csv') {
  const header = ['file', 'invoice_number', 'vendor', 'decision', 'matched_work_order', 'amount', 'failed_rules', 'unknown_rules', 'reason', 'extraction_confidence']
  const rows = [...outcomes].sort((a, b) => a.invoice.fileName.localeCompare(b.invoice.fileName)).map(({ invoice: i, decision: d }) => {
    const full = { ...ctx, allInvoices: [], priorApproved: [] }
    const vendor = resolveVendor(i, full)?.canonical_name ?? i.vendorName
    return [i.fileName, i.invoiceNumberNorm, vendor, d.decision, d.matchedWorkOrderId,
      i.totalCents === null ? null : (i.totalCents / 100).toFixed(2),
      d.failedRules.join(' '), d.unknownRules.join(' '), d.reason, i.extraction.status === 'ok' ? i.extraction.confidence : i.extraction.status]
  })
  mkdirSync('output', { recursive: true })
  writeFileSync(path, [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n')
}

export async function runDecide(db: SupabaseClient, dataDir = 'data') {
  const base = await contextFromDb(db)
  const outcomes = decideAll(await loadFacts(db, dataDir), base)

  for (const { invoice: i, results, decision: d } of outcomes) {
    await must(db.from('rule_results').upsert(
      results.map((r) => ({ invoice_id: i.id, rule_no: r.rule, outcome: r.passed === true ? 'pass' : r.passed === false ? 'fail' : 'unknown', detail: r.detail })),
      { onConflict: 'invoice_id,rule_no' }).select('rule_no'))
    await must(db.from('decisions').upsert({
      invoice_id: i.id, decision: d.decision, reason: d.reason, matched_work_order_id: d.matchedWorkOrderId,
      failed_rules: d.failedRules, unknown_rules: d.unknownRules, decided_at: new Date().toISOString(),
    }, { onConflict: 'invoice_id' }).select('invoice_id'))
    await must(db.from('invoices').update({ work_order_id: d.matchedWorkOrderId }).eq('id', i.id).select('id'))
    for (const r of results.filter((x) => x.dataIssue)) {
      await must(db.from('data_issues').upsert({
        source_file: i.fileName, row_ref: i.fileName, field: r.dataIssue!.field, kind: 'work_date_mismatch',
        detail: r.dataIssue!.detail, action_taken: 'insurance checked against both dates; fails if either fails', status: 'handled',
      }, { onConflict: 'source_file,row_ref,field,kind' }).select('id'))
    }
  }
  writeDecisionsCsv(outcomes, base)
  return outcomes
}

export { dollars }
