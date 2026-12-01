// Runs the ten rules and makes the decision. All plain TypeScript, no AI.
//   reject  if rule 8 FAILS (a duplicate, and only a duplicate, is rejected)
//   approve only if all ten rules PASS and the extraction is usable and confirmed
//   hold    for everything else, with a one-line reason naming every rule that failed or is unknown
import { crossCheckFromPdfText } from '../extract/crosscheck'
import { EXTRACTION_HOLD_REASON } from '../extract/status'
import { NOT_EVALUATED_NO_WO, RULE_NAMES, invoiceOrder, matchWorkOrder } from './helpers'
import { ALL_RULES } from './rules'
import type { ApprovedEntry, Ctx, Decision, InvoiceFacts, RuleResult } from './types'

export function evaluate(inv: InvoiceFacts, ctx: Ctx): RuleResult[] {
  return ALL_RULES.map((rule) => rule(inv, ctx))
}

/** Why the AI's reading cannot be used, or null if it can. Two independent conditions both have to be fine:
 *  1. the extraction worked and was stored as high confidence, and
 *  2. the PDF's own text, re-read right now by plain code, agrees with the AI on invoice number, total and dates.
 *  Condition 2 is recomputed here, so approval never rests on a stored flag alone. */
function extractionGate(inv: InvoiceFacts): string | null {
  const s = inv.extraction.status
  if (s !== 'ok') return EXTRACTION_HOLD_REASON[s === 'not_run' ? 'not_run' : s]
  const fresh = crossCheckFromPdfText({
    invoiceNumberNorm: inv.invoiceNumberNorm, totalCents: inv.totalCents, invoiceDate: inv.invoiceDate,
    workDateStart: inv.workDateStart, workDateEnd: inv.workDateEnd,
  }, inv.pdfText)
  if (fresh.mismatches.length > 0) return `${EXTRACTION_HOLD_REASON.low_confidence}: ${fresh.mismatches.join('; ')}`
  if (inv.extraction.confidence !== 'high') return EXTRACTION_HOLD_REASON.low_confidence
  return null
}

export function decide(inv: InvoiceFacts, results: RuleResult[], ctx: Ctx): Decision {
  const matched = matchWorkOrder(inv, ctx)?.work_order_id ?? null
  const notPassed = results.filter((r) => r.passed !== true)
  const failedRules = results.filter((r) => r.passed === false).map((r) => r.rule)
  const unknownRules = results.filter((r) => r.passed === 'unknown').map((r) => r.rule)
  const rule8 = results.find((r) => r.rule === 8)!

  if (rule8.passed === false) {
    return { decision: 'reject', reason: `Rejected: ${rule8.detail}`, failedRules: [8], unknownRules: [], matchedWorkOrderId: matched }
  }

  const gate = extractionGate(inv)
  if (notPassed.length === 0 && gate === null) {
    return { decision: 'approve', reason: 'All ten checks passed.', failedRules: [], unknownRules: [], matchedWorkOrderId: matched }
  }

  // One line, every failed or unknown rule. Rules that were not evaluated for the same reason are grouped.
  const parts: string[] = []
  if (gate) parts.push(gate)
  const skipped = notPassed.filter((r) => r.detail === NOT_EVALUATED_NO_WO).map((r) => r.rule)
  for (const r of notPassed) {
    if (r.detail === NOT_EVALUATED_NO_WO) continue
    if (gate && r.detail.startsWith('not evaluated: no usable extraction')) continue
    parts.push(`Rule ${r.rule} (${RULE_NAMES[r.rule]}): ${r.detail}`)
  }
  if (skipped.length > 0) parts.push(`Rules ${skipped.join(', ')} not checked: no matched work order`)
  return { decision: 'hold', reason: `Held: ${parts.join(' | ')}`, failedRules, unknownRules, matchedWorkOrderId: matched }
}

export type Outcome = { invoice: InvoiceFacts; results: RuleResult[]; decision: Decision }

/** Processes the whole batch in a fixed order so "which copy is the original" and "who used the approved money first"
 *  never depend on the order rows came back from the database. */
export function decideAll(invoices: InvoiceFacts[], base: Omit<Ctx, 'allInvoices' | 'priorApproved'>): Outcome[] {
  const ordered = [...invoices].sort(invoiceOrder)
  const priorApproved: ApprovedEntry[] = []
  const outcomes: Outcome[] = []
  for (const invoice of ordered) {
    const ctx: Ctx = { ...base, allInvoices: ordered, priorApproved: [...priorApproved] }
    const results = evaluate(invoice, ctx)
    const decision = decide(invoice, results, ctx)
    if (decision.decision === 'approve' && decision.matchedWorkOrderId && invoice.totalCents !== null) {
      priorApproved.push({ invoiceId: invoice.id, workOrderId: decision.matchedWorkOrderId, cents: invoice.totalCents })
    }
    outcomes.push({ invoice, results, decision })
  }
  return outcomes
}
