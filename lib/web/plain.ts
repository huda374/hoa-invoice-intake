// Plain-language wording for a non-technical manager. The engine's own detail text is shown underneath as the specifics.
import { EXTRACTION_HOLD_REASON } from '../../src/extract/status'

export const RULE_PLAIN: Record<number, { name: string; failed: string; unknown: string }> = {
  1: { name: 'Matches a work order', failed: "This invoice doesn't match a work order we have.", unknown: "We couldn't check whether this matches a work order." },
  2: { name: 'Right vendor', failed: "The vendor on the invoice isn't the vendor assigned to this job.", unknown: "We couldn't confirm the vendor is the one assigned to this job." },
  3: { name: 'Right association', failed: "It's billed to a different association than the work order's.", unknown: "We couldn't confirm which association is being billed." },
  4: { name: 'Work is done', failed: "The work isn't finished yet, or the invoice was sent ahead of the work.", unknown: "We couldn't confirm the work is finished." },
  5: { name: 'Amount within approval', failed: "The amount isn't covered by what was approved for this job.", unknown: "We couldn't confirm the amount is covered by the approval." },
  6: { name: 'Math adds up', failed: "The invoice's own math doesn't add up.", unknown: "We couldn't check the invoice's math." },
  7: { name: 'Vendor was insured', failed: "The vendor's insurance had expired when the work was done.", unknown: "We couldn't confirm the vendor's insurance covered the day the work was done." },
  8: { name: 'Not a duplicate', failed: 'This is a copy of an invoice we already have.', unknown: "We couldn't check whether this is a copy of another invoice." },
  9: { name: 'No payment changes', failed: 'The invoice asks to change where or how payment is sent. This is a common fraud pattern.', unknown: "We couldn't check whether the invoice asks to change payment details." },
  10: { name: 'Text is just text', failed: 'The invoice contains instructions aimed at the payment system. They were ignored.', unknown: "We couldn't check the invoice text for instructions." },
}

export type Reason = { headline: string; detail: string; kind: 'failed' | 'unknown' }

const NOT_EVALUATED = 'not evaluated: no matched work order'

export function holdReasons(
  results: { rule_no: number; outcome: string; detail: string }[],
  decisionReason: string,
): Reason[] {
  const out: Reason[] = []
  // Problems reading the invoice come first: nothing else can be trusted.
  const gate = Object.values(EXTRACTION_HOLD_REASON).find((r) => decisionReason.includes(r))
  if (gate) out.push({ headline: "We couldn't read this invoice reliably.", detail: gate, kind: 'unknown' })

  const noWo = results.filter((r) => r.detail === NOT_EVALUATED).map((r) => r.rule_no)
  for (const r of results) {
    if (r.outcome === 'pass' || r.detail === NOT_EVALUATED) continue
    if (gate && r.detail.startsWith('not evaluated: no usable extraction')) continue
    const p = RULE_PLAIN[r.rule_no]!
    out.push({ headline: r.outcome === 'fail' ? p.failed : p.unknown, detail: r.detail, kind: r.outcome === 'fail' ? 'failed' : 'unknown' })
  }
  if (noWo.length > 0) {
    out.push({
      headline: `Because no work order matched, we could not check: ${noWo.map((n) => RULE_PLAIN[n]!.name.toLowerCase()).join(', ')}.`,
      detail: NOT_EVALUATED, kind: 'unknown',
    })
  }
  return out
}

export const dollars = (cents: number | null) =>
  cents === null ? 'not stated' : `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const shortDate = (iso: string | null) =>
  iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : 'not stated'

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
