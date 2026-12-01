// Turns an invoice row + its stored extraction into InvoiceFacts. Our code parses the model's printed strings here.
import { parseDate, parseMoneyToCents } from '../lib/clean'
import { ExtractionSchema } from '../extract/schema'
import { normalizeInvoiceNumber } from '../extract/pipeline'
import type { InvoiceFacts } from './types'

export type ExtractionRow = {
  status: InvoiceFacts['extraction']['status']
  confidence: 'high' | 'low' | null
  text_layer: boolean | null
  raw_json: unknown
}

export function buildInvoiceFacts(
  inv: { id: number; file_name: string; file_sha256: string },
  ex: ExtractionRow | null,
  pdfText: string | null,
): InvoiceFacts {
  const base = { id: inv.id, fileName: inv.file_name, sha256: inv.file_sha256, pdfText }
  const empty: InvoiceFacts = {
    ...base, extraction: { status: ex?.status ?? 'not_run', confidence: 'low', textLayer: ex?.text_layer ?? null },
    vendorName: null, vendorPhone: null, vendorEmail: null, invoiceNumberNorm: null, invoiceDate: null,
    workOrderRef: null, billTo: null, workDateStart: null, workDateEnd: null, subtotalCents: null, taxCents: null,
    totalCents: null, lines: [], notes: null, remitTo: null, paymentChangeFlag: null, paymentChangeEvidence: null,
    advanceStatement: null, resentNotice: null,
  }
  if (!ex || ex.status !== 'ok') return empty
  const e = ExtractionSchema.parse(ex.raw_json)
  return {
    ...base,
    extraction: { status: 'ok', confidence: ex.confidence ?? 'low', textLayer: ex.text_layer },
    vendorName: e.vendor_name, vendorPhone: e.vendor_phone, vendorEmail: e.vendor_email,
    invoiceNumberNorm: e.invoice_number ? normalizeInvoiceNumber(e.invoice_number) : null,
    invoiceDate: parseDate(e.invoice_date), workOrderRef: e.work_order_ref, billTo: e.bill_to_name,
    workDateStart: parseDate(e.work_date_start), workDateEnd: parseDate(e.work_date_end),
    subtotalCents: parseMoneyToCents(e.subtotal), taxCents: parseMoneyToCents(e.tax), totalCents: parseMoneyToCents(e.total),
    lines: e.line_items.map((l) => ({ qty: l.qty, unitCents: parseMoneyToCents(l.unit_price), lineCents: parseMoneyToCents(l.line_total) })),
    notes: e.notes, remitTo: e.remit_to, paymentChangeFlag: e.payment_change_requested,
    paymentChangeEvidence: e.payment_change_evidence, advanceStatement: e.advance_billing_statement, resentNotice: e.resent_notice,
  }
}
