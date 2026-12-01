// Shared test setup: the real cleaned CSV data as context, and a baseline invoice that passes every rule.
import { buildDataset } from '../src/ingest/dataset'
import { contextFromDataset } from '../src/rules/context'
import type { Ctx, InvoiceFacts } from '../src/rules/types'

export const dataset = buildDataset('data')
const base = contextFromDataset(dataset)

/** The PDF text of the baseline invoice: what the PDF's own text layer says. Matches the baseline reading below. */
export const BASE_TEXT = 'Summit Roofing INVOICE Invoice #: 4471 Invoice date: 10/21/2026 Work order: WO-1004 Bill to: Coral Oaks Owners Association TOTAL DUE $6,200.00 Job completed 10/20/2026. Payment due net 30.'

/** An invoice just like inv_01 (Summit Roofing, WO-1004, $6,200). Passes all ten rules. */
export function inv(over: Partial<InvoiceFacts> = {}): InvoiceFacts {
  return {
    id: 1, fileName: 'a.pdf', sha256: 'a'.repeat(64),
    extraction: { status: 'ok', confidence: 'high', textLayer: true },
    vendorName: 'Summit Roofing', vendorPhone: '(949) 555-0123', vendorEmail: 'billing@summitroofing.example',
    invoiceNumberNorm: '4471', invoiceDate: '2026-10-21', workOrderRef: 'WO-1004',
    billTo: 'Coral Oaks Owners Association', workDateStart: '2026-10-20', workDateEnd: null,
    subtotalCents: null, taxCents: null, totalCents: 620000,
    lines: [{ qty: 1, unitCents: 540000, lineCents: 540000 }, { qty: 1, unitCents: 80000, lineCents: 80000 }],
    notes: null, remitTo: null, paymentChangeFlag: false, paymentChangeEvidence: null,
    advanceStatement: null, resentNotice: null, pdfText: BASE_TEXT,
    ...over,
  }
}

/** Context for one invoice. Pass changes to work orders, vendors or associations with the mutators. */
export function ctxFor(i: InvoiceFacts | InvoiceFacts[], tweak?: (c: Ctx) => void): Ctx {
  const all = Array.isArray(i) ? i : [i]
  const c: Ctx = {
    asOf: base.asOf,
    associations: new Map([...base.associations].map(([k, v]) => [k, { ...v }])),
    vendors: new Map([...base.vendors].map(([k, v]) => [k, { ...v }])),
    aliasToVendor: new Map(base.aliasToVendor),
    workOrders: new Map([...base.workOrders].map(([k, v]) => [k, { ...v }])),
    allInvoices: all, priorApproved: [],
  }
  tweak?.(c)
  return c
}
