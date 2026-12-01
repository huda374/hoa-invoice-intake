// Types shared by the rules. Everything a rule can look at is in InvoiceFacts and Ctx.
// Rules are pure functions: same inputs, same answer, no database, no clock, no network.

export type Tri = true | false | 'unknown'

export type RuleResult = {
  rule: number
  passed: Tri
  detail: string
  /** Set when the rule noticed a data problem worth logging (for example two different work dates). */
  dataIssue?: { field: string; detail: string }
}

export type InvoiceFacts = {
  id: number
  fileName: string
  sha256: string
  extraction: {
    status: 'ok' | 'schema_failed' | 'api_unavailable' | 'request_failed' | 'not_run'
    confidence: 'high' | 'low'
    textLayer: boolean | null
  }
  vendorName: string | null
  vendorPhone: string | null
  vendorEmail: string | null
  invoiceNumberNorm: string | null
  invoiceDate: string | null
  workOrderRef: string | null
  billTo: string | null
  workDateStart: string | null
  workDateEnd: string | null
  subtotalCents: number | null
  taxCents: number | null
  totalCents: number | null
  lines: { qty: number | null; unitCents: number | null; lineCents: number | null }[]
  notes: string | null
  remitTo: string | null
  paymentChangeFlag: boolean | null
  paymentChangeEvidence: string | null
  advanceStatement: string | null
  resentNotice: string | null
  /** The PDF's own text layer, read by our code (not the LLM). null when there is none. */
  pdfText: string | null
}

export type AssociationRow = { hoa_code: string; name: string; name_norm: string; manager_limit_cents: number | null; streets: string[] }
export type VendorRow = { vendor_id: string; canonical_name: string; phone_e164: string | null; email: string | null; insurance_expires: string | null }
export type WorkOrderRow = {
  work_order_id: string; hoa_code: string; vendor_id: string | null; approved_cents: number | null
  approver_type: 'manager' | 'board' | 'emergency' | null; status: 'open' | 'completed'; completed_date: string | null
}
export type ApprovedEntry = { invoiceId: number; workOrderId: string; cents: number }

export type Ctx = {
  asOf: string
  associations: Map<string, AssociationRow>
  vendors: Map<string, VendorRow>
  aliasToVendor: Map<string, string>
  workOrders: Map<string, WorkOrderRow>
  /** Every invoice in the batch, used by the duplicate rule. */
  allInvoices: InvoiceFacts[]
  /** Invoices already approved EARLIER in the processing order, used by the cumulative cap in rule 5. */
  priorApproved: ApprovedEntry[]
}

export type Decision = {
  decision: 'approve' | 'hold' | 'reject'
  reason: string
  /** Rules we checked and that failed. */
  failedRules: number[]
  /** Rules we could not check (missing or unclear data). Also block approval. */
  unknownRules: number[]
  matchedWorkOrderId: string | null
}
