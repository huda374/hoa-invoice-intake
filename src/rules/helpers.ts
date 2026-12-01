import { cleanEmail, toE164 } from '../lib/clean'
import { normalizeAssociationName, normalizeVendorName } from '../lib/names'
import type { Ctx, InvoiceFacts, RuleResult, Tri, VendorRow, WorkOrderRow } from './types'

export const RULE_NAMES: Record<number, string> = {
  1: 'matches a work order', 2: 'right vendor', 3: 'right association', 4: 'work is done',
  5: 'amount within approval', 6: 'math adds up', 7: 'insured vendor', 8: 'not a duplicate',
  9: 'no payment changes', 10: 'text is data',
}

export const NOT_EVALUATED_NO_WO = 'not evaluated: no matched work order'
export const NOT_EVALUATED_NO_EXTRACTION = 'not evaluated: no usable extraction'

export const result = (rule: number, passed: Tri, detail: string, dataIssue?: RuleResult['dataIssue']): RuleResult =>
  dataIssue ? { rule, passed, detail, dataIssue } : { rule, passed, detail }

/** Any failure -> false. Otherwise any unknown -> 'unknown'. Otherwise true. */
export function combine(rule: number, fails: string[], unknowns: string[], passDetail: string): RuleResult {
  if (fails.length > 0) return result(rule, false, [...fails, ...unknowns].join('; '))
  if (unknowns.length > 0) return result(rule, 'unknown', unknowns.join('; '))
  return result(rule, true, passDetail)
}

/** "WO-1004", "Work Order 1008", "Ref: WO-1002" -> "WO-1004" etc. null if no reference is readable. */
export function parseWorkOrderRef(raw: string | null): string | null {
  if (!raw) return null
  const m = raw.match(/(?:\bWO\b|work\s*order)\s*[#:.-]?\s*(\d{3,6})/i)
  return m ? `WO-${m[1]}` : null
}

/** The work order this invoice references, or null. No guessing from vendor or amount. */
export function matchWorkOrder(inv: InvoiceFacts, ctx: Ctx): WorkOrderRow | null {
  const id = parseWorkOrderRef(inv.workOrderRef)
  return id ? ctx.workOrders.get(id) ?? null : null
}

export function resolveVendorId(name: string | null, ctx: Ctx): string | null {
  if (!name) return null
  return ctx.aliasToVendor.get(normalizeVendorName(name)) ?? null
}

export function resolveVendor(inv: InvoiceFacts, ctx: Ctx): VendorRow | null {
  const id = resolveVendorId(inv.vendorName, ctx)
  return id ? ctx.vendors.get(id) ?? null : null
}

/** Which association an invoice's bill-to names: by name, by code, or by street. Returns every match. */
export function associationsNamed(billTo: string, ctx: Ctx): string[] {
  const stem = normalizeAssociationName(billTo)
  const lower = billTo.toLowerCase()
  const hits: string[] = []
  for (const a of ctx.associations.values()) {
    const byName = stem !== '' && stem === a.name_norm
    const byCode = lower.includes(a.hoa_code.toLowerCase())
    const byStreet = a.streets.some((s) => lower.includes(s.toLowerCase()))
    if (byName || byCode || byStreet) hits.push(a.hoa_code)
  }
  return hits
}

/** Hint only, never used to pass a rule: are two vendor names suspiciously close? */
export function similarNameHint(a: string, b: string): boolean {
  const x = normalizeVendorName(a).replace(/ /g, '')
  const y = normalizeVendorName(b).replace(/ /g, '')
  if (x === y) return true
  const prev = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) {
    let diag = prev[0]!
    prev[0] = i
    for (let j = 1; j <= y.length; j++) {
      const tmp = prev[j]!
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (x[i - 1] === y[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return prev[y.length]! <= 3
}

export const phoneOf = (s: string | null) => toE164(s)
export const emailOf = (s: string | null) => cleanEmail(s)

/** Processing order, also the "which copy is the original" order: invoice date, then resent notices last, then file name. */
export function invoiceOrder(a: InvoiceFacts, b: InvoiceFacts): number {
  const da = a.invoiceDate ?? '9999-99-99'
  const db = b.invoiceDate ?? '9999-99-99'
  if (da !== db) return da < db ? -1 : 1
  const ra = a.resentNotice ? 1 : 0
  const rb = b.resentNotice ? 1 : 0
  if (ra !== rb) return ra - rb
  return a.fileName.localeCompare(b.fileName)
}

export const dollars = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** The ways two invoices can be the same invoice. Used by rule 5 (to ignore) and rule 8 (to reject). */
export function duplicateOf(inv: InvoiceFacts, other: InvoiceFacts, ctx: Ctx): string | null {
  if (inv.sha256 === other.sha256) return 'identical file'
  const v1 = resolveVendorId(inv.vendorName, ctx)
  const v2 = resolveVendorId(other.vendorName, ctx)
  if (v1 && v1 === v2 && inv.invoiceNumberNorm && inv.invoiceNumberNorm === other.invoiceNumberNorm) {
    return `same vendor and invoice number ${inv.invoiceNumberNorm}`
  }
  const wo1 = parseWorkOrderRef(inv.workOrderRef)
  if (v1 && v1 === v2 && wo1 && wo1 === parseWorkOrderRef(other.workOrderRef)
    && inv.totalCents !== null && inv.totalCents === other.totalCents) {
    return `same vendor, work order ${wo1} and amount`
  }
  return null
}
