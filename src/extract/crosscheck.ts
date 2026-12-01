// The cross-check itself: compare what the AI read with what plain code found in the PDF's own text layer.
// Used twice, with the same code: when the extraction is made (to set confidence) and again when the decision is made
// (so approval never depends on a stored flag). Pure: no AI, no database.
import { parseTextLayer, type TextLayer } from './textlayer'

export type FieldCheck = {
  field: string
  model: string | null
  text_layer: string | null
  // confirmed = both found a value and they agree. disagrees = both found one and they differ.
  // not_found = the regex found nothing, or the AI gave nothing: NOT confirmed.
  result: 'confirmed' | 'disagrees' | 'not_found'
}

/** The AI's reading, already converted by our code (cents, ISO dates, normalized invoice number). */
export type CheckedValues = {
  invoiceNumberNorm: string | null
  totalCents: number | null
  invoiceDate: string | null
  workDateStart: string | null
  workDateEnd: string | null
}

export const normalizeInvoiceNumber = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** A field is 'confirmed' only when both sides found a value and the values agree. Finding nothing is not agreement. */
export function checkFields(v: CheckedValues, layer: TextLayer): { checks: FieldCheck[]; mismatches: string[] } {
  const checks: FieldCheck[] = []
  const add = (field: string, model: string | null, text: string | null) => {
    const result = model === null || text === null ? 'not_found' : model === text ? 'confirmed' : 'disagrees'
    checks.push({ field, model, text_layer: text, result })
  }
  add('invoice number', v.invoiceNumberNorm, layer.invoice_number ? normalizeInvoiceNumber(layer.invoice_number) : null)
  add('total (cents)', v.totalCents === null ? null : String(v.totalCents), layer.total_cents === null ? null : String(layer.total_cents))
  add('invoice date', v.invoiceDate, layer.invoice_date)
  // Work dates are only checked when the AI reports one: it must appear somewhere in the text.
  for (const [label, iso] of [['work date start', v.workDateStart], ['work date end', v.workDateEnd]] as const) {
    if (iso === null) continue
    const found = layer.dates.includes(iso)
    checks.push({ field: label, model: iso, text_layer: found ? iso : null, result: found ? 'confirmed' : 'not_found' })
  }
  const mismatches = checks.filter((c) => c.result !== 'confirmed').map((c) =>
    c.result === 'disagrees'
      ? `${c.field}: AI ${c.model} vs PDF text ${c.text_layer}`
      : `${c.field}: not confirmed (AI ${c.model ?? 'nothing'}, PDF text ${c.text_layer ?? 'nothing found'})`)
  return { checks, mismatches }
}

/** Used by the decision step. Re-reads the PDF text and checks the stored reading against it.
 *  checked = false when the PDF has no text layer: nothing can be compared (rule 6 must then pass on its own). */
export function crossCheckFromPdfText(v: CheckedValues, pdfText: string | null): { checked: boolean; mismatches: string[] } {
  if (pdfText === null) return { checked: false, mismatches: [] }
  return { checked: true, mismatches: checkFields(v, parseTextLayer(pdfText)).mismatches }
}
