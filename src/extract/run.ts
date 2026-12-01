// Runs extraction for every invoice row, caches results, and copies the validated fields onto the invoice.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'
import { parseDate, parseMoneyToCents } from '../lib/clean'
import { ExtractionSchema, type Extraction } from './schema'
import { PROMPT_VERSION } from './prompt'
import { crossCheck, extractInvoice, normalizeInvoiceNumber, type ModelCall } from './pipeline'
import { readTextLayer } from './textlayer'

type InvoiceRow = { id: number; file_name: string; file_sha256: string }

async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data as T
}

/** Copy validated extraction fields onto the invoice row and its line items. Safe to run repeatedly. */
async function applyToInvoice(db: SupabaseClient, invoiceId: number, e: Extraction | null) {
  const cents = (s: string | null) => parseMoneyToCents(s)
  const fields = e === null ? {
    vendor_name_raw: null, vendor_phone_raw: null, vendor_email_raw: null, invoice_number: null, invoice_number_norm: null,
    invoice_date: null, work_order_ref_raw: null, bill_to_raw: null, work_date_start: null, work_date_end: null,
    subtotal_cents: null, tax_cents: null, total_cents: null, notes: null,
    payment_change_requested: null, payment_change_evidence: null,
  } : {
    vendor_name_raw: e.vendor_name, vendor_phone_raw: e.vendor_phone, vendor_email_raw: e.vendor_email,
    invoice_number: e.invoice_number, invoice_number_norm: e.invoice_number ? normalizeInvoiceNumber(e.invoice_number) : null,
    invoice_date: parseDate(e.invoice_date), work_order_ref_raw: e.work_order_ref, bill_to_raw: e.bill_to_name,
    work_date_start: parseDate(e.work_date_start), work_date_end: parseDate(e.work_date_end),
    subtotal_cents: cents(e.subtotal), tax_cents: cents(e.tax), total_cents: cents(e.total), notes: e.notes,
    payment_change_requested: e.payment_change_requested, payment_change_evidence: e.payment_change_evidence,
  }
  await must(db.from('invoices').update(fields).eq('id', invoiceId).select('id'))
  await must(db.from('invoice_line_items').delete().eq('invoice_id', invoiceId).select('invoice_id'))
  if (e && e.line_items.length > 0) {
    await must(db.from('invoice_line_items').insert(e.line_items.map((l, i) => ({
      invoice_id: invoiceId, line_no: i + 1, description: l.description, qty: l.qty,
      unit_cents: cents(l.unit_price), line_cents: cents(l.line_total),
    }))).select('invoice_id'))
  }
}

export async function runExtraction(db: SupabaseClient, call: ModelCall, dataDir = 'data') {
  const invoices = await must<InvoiceRow[]>(db.from('invoices').select('id,file_name,file_sha256').order('file_name'))
  const summary: { file: string; status: string; confidence: string; source: 'cache' | 'api' }[] = []

  for (const inv of invoices) {
    const bytes = readFileSync(join(dataDir, 'option_b_invoices/invoices', inv.file_name))
    const sha = createHash('sha256').update(bytes).digest('hex')
    if (sha !== inv.file_sha256) throw new Error(`${inv.file_name}: file on disk no longer matches its stored sha256`)

    // Cache: a good extraction for this file hash + prompt version is never re-requested.
    const cached = await must<{ raw_json: unknown; confidence: string }[]>(
      db.from('extractions').select('raw_json,confidence').eq('file_sha256', sha).eq('prompt_version', PROMPT_VERSION).eq('status', 'ok'))
    const layer = await readTextLayer(new Uint8Array(bytes))
    if (cached.length > 0) {
      // No model call. The cross-check is cheap and deterministic, so it is recomputed from the stored JSON.
      const stored = ExtractionSchema.parse(cached[0]!.raw_json)
      const check = crossCheck(stored, layer)
      const confidence = check.mismatches.length === 0 ? 'high' : 'low'
      await must(db.from('extractions').update({ confidence, text_layer: check.text_layer, crosscheck: check })
        .eq('file_sha256', sha).eq('prompt_version', PROMPT_VERSION).select('id'))
      await applyToInvoice(db, inv.id, stored)
      summary.push({ file: inv.file_name, status: 'ok', confidence, source: 'cache' })
      continue
    }

    const out = await extractInvoice(new Uint8Array(bytes), layer, call)
    await must(db.from('extractions').upsert({
      invoice_id: inv.id, file_sha256: sha, prompt_version: PROMPT_VERSION, model_id: out.modelId,
      raw_json: out.rawJson ?? (out.rawText ? { unparsed_text: out.rawText } : null),
      status: out.status, error: out.error, confidence: out.confidence,
      text_layer: out.crosscheck.text_layer, crosscheck: out.crosscheck,
    }, { onConflict: 'file_sha256,prompt_version' }).select('id'))
    await applyToInvoice(db, inv.id, out.parsed)
    summary.push({ file: inv.file_name, status: out.status, confidence: out.confidence, source: 'api' })
  }
  return summary
}

const money = (c: number | null) => (c === null ? '—' : `$${(c / 100).toFixed(2)}`)
const cell = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v).replace(/\|/g, '\\|').replace(/\n/g, ' '))

/** output/extractions_review.md: one table per invoice, to check against the PDFs by eye. */
export async function writeReview(db: SupabaseClient, path = 'output/extractions_review.md') {
  const rows = await must<any[]>(db.from('invoices').select('*, invoice_line_items(*)').order('file_name'))
  const ex = await must<any[]>(db.from('extractions').select('*').eq('prompt_version', PROMPT_VERSION))
  const out: string[] = [
    '# Extraction review',
    '',
    `Prompt version \`${PROMPT_VERSION}\`. "Printed" is what the model transcribed; "Stored" is what our code parsed (ISO date, cents).`,
    'Confidence is **low** when the model disagrees with the PDF text layer on invoice number, total or a date. Low means the invoice will be held.',
    '',
  ]
  for (const r of rows) {
    const e = ex.find((x) => x.file_sha256 === r.file_sha256)
    const p = e?.status === 'ok' ? ExtractionSchema.parse(e.raw_json) : undefined
    out.push(`## ${r.file_name}`, '')
    if (!e || e.status !== 'ok' || !p) {
      out.push(`**Extraction ${e ? e.status : 'not run'}**: ${cell(e?.error)}`, '')
      continue
    }
    out.push(
      `Model \`${e.model_id}\` · confidence **${e.confidence}** · text layer ${e.text_layer ? 'yes' : 'NO'}`,
      '',
      ...(e.crosscheck?.checks?.length ? [
        '| Cross-check | Model | Text-layer regex found | Result |', '|---|---|---|---|',
        ...e.crosscheck.checks.map((c: any) => `| ${c.field} | ${cell(c.model)} | ${cell(c.text_layer)} | ${c.result} |`),
        `| all dates in text | | ${(e.crosscheck.found?.dates ?? []).join(', ') || '—'} | |`, ''] : []),
      '| Field | Printed | Stored |', '|---|---|---|',
      `| Vendor | ${cell(p.vendor_name)} | ${cell(r.vendor_name_raw)} |`,
      `| Vendor phone | ${cell(p.vendor_phone)} | ${cell(r.vendor_phone_raw)} |`,
      `| Vendor email | ${cell(p.vendor_email)} | ${cell(r.vendor_email_raw)} |`,
      `| Invoice number | ${cell(p.invoice_number)} | ${cell(r.invoice_number_norm)} |`,
      `| Invoice date | ${cell(p.invoice_date)} | ${cell(r.invoice_date)} |`,
      `| Work date (printed) | ${cell(p.work_date_text)} | ${cell(r.work_date_start)} to ${cell(r.work_date_end)} |`,
      `| Work order ref | ${cell(p.work_order_ref)} | ${cell(r.work_order_ref_raw)} |`,
      `| Bill to | ${cell(p.bill_to_name)} | ${cell(r.bill_to_raw)} |`,
      `| Subtotal | ${cell(p.subtotal)} | ${money(r.subtotal_cents)} |`,
      `| Tax | ${cell(p.tax)} | ${money(r.tax_cents)} |`,
      `| **Total** | ${cell(p.total)} | **${money(r.total_cents)}** |`,
      `| Payment change flag | ${p.payment_change_requested} | ${cell(p.payment_change_evidence)} |`,
      `| Remit-to / bank text | ${cell(p.remit_to)} | |`,
      `| Billed in advance | ${cell(p.advance_billing_statement)} | |`,
      `| Resent notice | ${cell(p.resent_notice)} | |`,
      `| Notes | ${cell(p.notes)} | |`,
      '',
      '| # | Line | Qty | Unit price | Line total (printed) | Stored cents |', '|---|---|---|---|---|---|',
      ...[...(r.invoice_line_items ?? [])].sort((a: any, b: any) => a.line_no - b.line_no).map((l: any, i: number) =>
        `| ${l.line_no} | ${cell(l.description)} | ${cell(l.qty)} | ${cell(p.line_items[i]?.unit_price)} | ${cell(p.line_items[i]?.line_total)} | ${cell(l.line_cents)} |`),
      '',
    )
  }
  mkdirSync('output', { recursive: true })
  writeFileSync(path, out.join('\n'))
}
