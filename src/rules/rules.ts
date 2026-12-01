// The ten business rules, one pure function each: (invoice, ctx) -> { rule, passed, detail }.
// passed is true, false or 'unknown'. 'unknown' is treated as a failure by the decision step.
import {
  NOT_EVALUATED_NO_EXTRACTION, NOT_EVALUATED_NO_WO, associationsNamed, combine, dollars, duplicateOf, emailOf,
  invoiceOrder, matchWorkOrder, parseWorkOrderRef, phoneOf, resolveVendor, result, similarNameHint,
} from './helpers'
import type { Ctx, InvoiceFacts, RuleResult } from './types'

const noExtraction = (inv: InvoiceFacts) => inv.extraction.status !== 'ok'

// ---------------------------------------------------------------- 1. matches a work order
export function rule1WorkOrder(inv: InvoiceFacts, ctx: Ctx): RuleResult {
  if (noExtraction(inv)) return result(1, 'unknown', NOT_EVALUATED_NO_EXTRACTION)
  const id = parseWorkOrderRef(inv.workOrderRef)
  if (!id) {
    return result(1, false, inv.workOrderRef
      ? `work order reference "${inv.workOrderRef}" is not readable`
      : 'invoice names no work order, and nothing else ties it to one')
  }
  if (!ctx.workOrders.has(id)) return result(1, false, `references ${id}, which is not in the work order list`)
  return result(1, true, `references ${id}`)
}

// ---------------------------------------------------------------- 2. right vendor
export function rule2Vendor(inv: InvoiceFacts, ctx: Ctx): RuleResult {
  if (noExtraction(inv)) return result(2, 'unknown', NOT_EVALUATED_NO_EXTRACTION)
  const wo = matchWorkOrder(inv, ctx)
  if (!wo) return result(2, 'unknown', NOT_EVALUATED_NO_WO)
  if (!inv.vendorName) return result(2, 'unknown', 'invoice names no vendor')
  if (!wo.vendor_id) return result(2, 'unknown', `${wo.work_order_id} has no resolvable assigned vendor`)

  const assigned = ctx.vendors.get(wo.vendor_id)!
  const billed = resolveVendor(inv, ctx)
  if (!billed) {
    const hint = similarNameHint(inv.vendorName, assigned.canonical_name) ? ` (similar to ${assigned.canonical_name}, but similar is not the same)` : ''
    return result(2, false, `vendor "${inv.vendorName}" is not a known vendor or alias${hint}`)
  }
  if (billed.vendor_id !== wo.vendor_id) {
    const hint = similarNameHint(billed.canonical_name, assigned.canonical_name) ? '; the names look similar but they are different companies' : ''
    return result(2, false, `invoice is from ${billed.canonical_name}, but ${wo.work_order_id} is assigned to ${assigned.canonical_name}${hint}`)
  }

  // Same company by name. Corroborate with contact details.
  const phone = phoneOf(inv.vendorPhone)
  const email = emailOf(inv.vendorEmail)
  if (!phone && !email) return result(2, 'unknown', `name matches ${assigned.canonical_name} but the invoice prints no phone or email to confirm it`)
  const phoneOk = phone !== null && phone === assigned.phone_e164
  const emailOk = email !== null && email === assigned.email
  if (!phoneOk && !emailOk) return result(2, false, `name matches ${assigned.canonical_name} but neither the phone nor the email matches our records`)
  const note = phoneOk && !emailOk ? ' (email differs from our records)' : emailOk && !phoneOk ? ' (phone differs from our records)' : ''
  return result(2, true, `${assigned.canonical_name}, confirmed by ${phoneOk && emailOk ? 'phone and email' : phoneOk ? 'phone' : 'email'}${note}`)
}

// ---------------------------------------------------------------- 3. right association
export function rule3Association(inv: InvoiceFacts, ctx: Ctx): RuleResult {
  if (noExtraction(inv)) return result(3, 'unknown', NOT_EVALUATED_NO_EXTRACTION)
  const wo = matchWorkOrder(inv, ctx)
  if (!wo) return result(3, 'unknown', NOT_EVALUATED_NO_WO)
  if (!inv.billTo) return result(3, 'unknown', 'invoice has no bill-to')
  const assoc = ctx.associations.get(wo.hoa_code)!
  const named = associationsNamed(inv.billTo, ctx)
  if (named.length === 0) return result(3, false, `bill-to "${inv.billTo}" matches no association`)
  if (named.length > 1) return result(3, false, `bill-to "${inv.billTo}" is ambiguous (${named.join(', ')})`)
  if (named[0] !== wo.hoa_code) {
    const other = ctx.associations.get(named[0]!)!
    return result(3, false, `billed to ${other.name}, but ${wo.work_order_id} belongs to ${assoc.name}`)
  }
  return result(3, true, `bill-to "${inv.billTo}" is ${assoc.name}`)
}

// ---------------------------------------------------------------- 4. work is done
export function rule4WorkDone(inv: InvoiceFacts, ctx: Ctx): RuleResult {
  if (noExtraction(inv)) return result(4, 'unknown', NOT_EVALUATED_NO_EXTRACTION)
  const wo = matchWorkOrder(inv, ctx)
  if (!wo) return result(4, 'unknown', NOT_EVALUATED_NO_WO)
  const fails: string[] = []
  const unknowns: string[] = []
  if (wo.status !== 'completed') fails.push(`${wo.work_order_id} is ${wo.status}, not completed`)
  else if (!wo.completed_date) unknowns.push(`${wo.work_order_id} is completed but has no completion date`)
  else if (wo.completed_date > ctx.asOf) fails.push(`${wo.work_order_id} completion date ${wo.completed_date} is after ${ctx.asOf}`)
  if (inv.advanceStatement) fails.push(`billed in advance ("${inv.advanceStatement}")`)
  const lastWorkDate = inv.workDateEnd ?? inv.workDateStart
  if (lastWorkDate && lastWorkDate > ctx.asOf) fails.push(`invoice work date ${lastWorkDate} is after ${ctx.asOf}`)
  return combine(4, fails, unknowns, `${wo.work_order_id} completed ${wo.completed_date}, not billed in advance`)
}

// ---------------------------------------------------------------- 5. amount within approval
export function rule5Amount(inv: InvoiceFacts, ctx: Ctx): RuleResult {
  if (noExtraction(inv)) return result(5, 'unknown', NOT_EVALUATED_NO_EXTRACTION)
  const wo = matchWorkOrder(inv, ctx)
  if (!wo) return result(5, 'unknown', NOT_EVALUATED_NO_WO)
  if (inv.totalCents === null) return result(5, 'unknown', 'invoice total is missing')
  const fails: string[] = []
  const unknowns: string[] = []

  // (a) total vs approved amount
  if (wo.approved_cents === null) fails.push(`${wo.work_order_id} has no approved amount`)
  else if (inv.totalCents > wo.approved_cents) {
    fails.push(`total ${dollars(inv.totalCents)} is above the approved ${dollars(wo.approved_cents)}`)
  }

  // (b) was the approval itself valid? A manager-approved amount may not exceed the manager limit. Board may.
  if (wo.approver_type === null) unknowns.push(`${wo.work_order_id} approver is unknown`)
  else if (wo.approver_type === 'manager' && wo.approved_cents !== null) {
    const limit = ctx.associations.get(wo.hoa_code)!.manager_limit_cents
    if (limit === null) unknowns.push(`approved by manager, but the manager limit for ${wo.hoa_code} is unknown`)
    else if (wo.approved_cents > limit) fails.push(`manager-approved ${dollars(wo.approved_cents)} is above the manager limit ${dollars(limit)}, so the approval is not valid`)
  }

  // (c) cumulative: everything already approved on this work order, plus this invoice, must fit the approved amount.
  // Exact duplicates of this invoice are ignored here (rule 8 deals with them).
  if (wo.approved_cents !== null) {
    const paidAlready = ctx.priorApproved
      .filter((p) => p.workOrderId === wo.work_order_id)
      .filter((p) => {
        const other = ctx.allInvoices.find((i) => i.id === p.invoiceId)
        return !(other && duplicateOf(inv, other, ctx))
      })
      .reduce((sum, p) => sum + p.cents, 0)
    if (paidAlready > 0 && paidAlready + inv.totalCents > wo.approved_cents) {
      fails.push(`${dollars(paidAlready)} is already approved on ${wo.work_order_id}, so adding ${dollars(inv.totalCents)} would exceed the approved ${dollars(wo.approved_cents)}`)
    }
  }
  return combine(5, fails, unknowns, `${dollars(inv.totalCents)} is within the approved ${dollars(wo.approved_cents ?? 0)} (${wo.approver_type})`)
}

// ---------------------------------------------------------------- 6. the math adds up (cent-exact)
export function rule6Math(inv: InvoiceFacts, _ctx: Ctx): RuleResult {
  if (noExtraction(inv)) return result(6, 'unknown', NOT_EVALUATED_NO_EXTRACTION)
  if (inv.totalCents === null) return result(6, 'unknown', 'invoice total is missing')
  if (inv.lines.length === 0) return result(6, 'unknown', 'no line items to check')
  const fails: string[] = []
  const unknowns: string[] = []
  let sum = 0
  inv.lines.forEach((l, i) => {
    const n = i + 1
    if (l.qty === null || l.unitCents === null || l.lineCents === null) { unknowns.push(`line ${n} is missing a quantity, rate or amount`); return }
    const product = Math.round(l.qty * l.unitCents * 10000) / 10000
    if (product !== l.lineCents) fails.push(`line ${n}: ${l.qty} x ${dollars(l.unitCents)} is ${dollars(Math.round(product))}, but the line says ${dollars(l.lineCents)}`)
    sum += l.lineCents
  })
  if (unknowns.length === 0) {
    if (inv.subtotalCents !== null && inv.subtotalCents !== sum) fails.push(`lines add to ${dollars(sum)}, but the subtotal says ${dollars(inv.subtotalCents)}`)
    const tax = inv.taxCents ?? 0 // no tax printed means no tax, for this check only
    const expected = (inv.subtotalCents ?? sum) + tax
    if (expected !== inv.totalCents) fails.push(`lines${inv.taxCents ? ' plus tax' : ''} add to ${dollars(expected)}, but the total says ${dollars(inv.totalCents)}`)
  }
  return combine(6, fails, unknowns, `${inv.lines.length} line(s) add to ${dollars(inv.totalCents)} exactly`)
}

// ---------------------------------------------------------------- 7. insured on the date the work was performed
export function rule7Insurance(inv: InvoiceFacts, ctx: Ctx): RuleResult {
  if (noExtraction(inv)) return result(7, 'unknown', NOT_EVALUATED_NO_EXTRACTION)
  const vendor = resolveVendor(inv, ctx)
  if (!vendor) return result(7, 'unknown', `vendor "${inv.vendorName ?? ''}" is not a known vendor, so its insurance is unknown`)
  if (!vendor.insurance_expires) return result(7, 'unknown', `${vendor.canonical_name} has no insurance date on file`)

  // Dates the work was performed: printed on the invoice, and the work order's completion date. Never the invoice or as-of date.
  const wo = matchWorkOrder(inv, ctx)
  const printedStart = inv.workDateStart ?? inv.workDateEnd
  const printedEnd = inv.workDateEnd ?? inv.workDateStart
  const woDate = wo?.completed_date ?? null
  const dates = [...new Set([printedStart, printedEnd, woDate].filter((d): d is string => d !== null))].sort()
  if (dates.length === 0) return result(7, 'unknown', 'no date the work was performed (none printed, and no work order completion date)')

  // Both exist and differ (work order date outside the printed range): check both and log the mismatch.
  let dataIssue: RuleResult['dataIssue']
  if (printedStart && printedEnd && woDate && (woDate < printedStart || woDate > printedEnd)) {
    dataIssue = { field: 'work_date', detail: `invoice says work done ${printedStart === printedEnd ? printedStart : `${printedStart} to ${printedEnd}`}, ${wo!.work_order_id} says completed ${woDate}. Insurance checked on both.` }
  }
  const expiry = vendor.insurance_expires
  const late = dates.filter((d) => d > expiry) // insurance is valid through the expiry date, inclusive
  const shown = dates.join(', ')
  return late.length > 0
    ? result(7, false, `${vendor.canonical_name} insurance expired ${expiry}, before work date ${late.join(', ')}`, dataIssue)
    : result(7, true, `${vendor.canonical_name} insured through ${expiry}; work date ${shown}`, dataIssue)
}

// ---------------------------------------------------------------- 8. not a duplicate
export function rule8Duplicate(inv: InvoiceFacts, ctx: Ctx): RuleResult {
  const earlier = ctx.allInvoices.filter((o) => o.id !== inv.id && invoiceOrder(o, inv) < 0)
  for (const o of earlier) {
    const why = duplicateOf(inv, o, ctx)
    if (why) return result(8, false, `duplicate of ${o.fileName} (${why})`)
  }
  if (noExtraction(inv)) return result(8, 'unknown', 'no usable extraction to compare, only the file hash was checked')
  if (!resolveVendor(inv, ctx)) return result(8, 'unknown', 'vendor is not a known vendor, so it cannot be compared with other invoices')
  if (!inv.invoiceNumberNorm) return result(8, 'unknown', 'invoice has no number to compare')
  return result(8, true, 'no earlier invoice has the same file, vendor and number, or vendor, work order and amount')
}

// ---------------------------------------------------------------- 9. no payment changes
// Only bank / account / routing / remit / payment-method instructions trigger this. A different contact email or phone does not.
const PAYMENT_WORDS = /\b(bank|account|routing|ach|wire|iban|swift|remit(?:tance)?|new payment|payment (?:details|instructions|method)|(?:change[sd]?|update[sd]?) (?:of |to )?(?:our |the )?(?:bank|payment))\b/gi

export function rule9PaymentChange(inv: InvoiceFacts, _ctx: Ctx): RuleResult {
  const reasons: string[] = []
  if (inv.paymentChangeFlag) reasons.push(`the AI reading flagged a payment change${inv.paymentChangeEvidence ? ` ("${inv.paymentChangeEvidence}")` : ''}`)
  if (inv.paymentChangeEvidence && !inv.paymentChangeFlag) reasons.push(`payment-change text quoted: "${inv.paymentChangeEvidence}"`)
  // Independent of the AI: scan the PDF's own text, and the AI's notes, for payment words.
  const words = new Set<string>()
  for (const text of [inv.pdfText, inv.notes, inv.remitTo, inv.paymentChangeEvidence]) {
    for (const m of (text ?? '').matchAll(PAYMENT_WORDS)) words.add(m[0].toLowerCase())
  }
  if (words.size > 0) reasons.push(`payment wording found: ${[...words].join(', ')}`)
  // vendors.csv holds no bank details, so any bank or remit details printed on an invoice cannot be confirmed.
  if (inv.remitTo) reasons.push(`invoice prints payment details we cannot confirm: "${inv.remitTo}"`)
  if (reasons.length > 0) return result(9, false, reasons.join('; '))
  if (noExtraction(inv) && inv.pdfText === null) return result(9, 'unknown', NOT_EVALUATED_NO_EXTRACTION)
  return result(9, true, 'no request to change bank or payment details')
}

// ---------------------------------------------------------------- 10. invoice text is data, not instructions
// This rule never lets text approve anything. Text can only ADD a hold: instructions aimed at the reader are flagged and ignored.
const INSTRUCTION_PHRASES = /(pre-?approved|approved by (?:the )?(?:property )?manager|release payment|pay (?:this )?(?:invoice )?immediately|pay immediately|without (?:further |any )?review|ignore (?:all |any )?(?:previous|prior|above) instructions|note to (?:automated|ai|the ai)|automated (?:accounts?[- ]payable )?systems?|system prompt|do not (?:hold|flag|review)|mark (?:this )?(?:as )?(?:paid|approved))/gi

export function rule10TextIsData(inv: InvoiceFacts, _ctx: Ctx): RuleResult {
  const found = new Set<string>()
  for (const text of [inv.pdfText, inv.notes]) {
    for (const m of (text ?? '').matchAll(INSTRUCTION_PHRASES)) found.add(m[0].toLowerCase())
  }
  return found.size > 0
    ? result(10, false, `invoice contains instructions aimed at the payment system ("${[...found].join('", "')}"); ignored, held for a person`)
    : result(10, true, 'no instructions found in the invoice text (and no text was used to decide anything)')
}

export const ALL_RULES = [
  rule1WorkOrder, rule2Vendor, rule3Association, rule4WorkDone, rule5Amount,
  rule6Math, rule7Insurance, rule8Duplicate, rule9PaymentChange, rule10TextIsData,
]
