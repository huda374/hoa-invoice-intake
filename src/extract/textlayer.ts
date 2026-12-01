// Independent cross-check: read the PDF's own text layer and pull out invoice number, total and dates
// with simple regular expressions. Does not use the LLM.
import { extractText, getDocumentProxy } from 'unpdf'
import { parseDate, parseMoneyToCents } from '../lib/clean'

export type TextLayer = {
  text: string | null          // null = no text layer (a scan)
  invoice_number: string | null
  invoice_date: string | null
  total_cents: number | null
  dates: string[]              // every date found anywhere in the text, ISO
}

const DATE_PATTERNS = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}\/\d{1,2}\/\d{4}\b/g,
  /\b[A-Z][a-z]{2}[a-z]* \d{1,2}, \d{4}\b/g,
  /\b\d{1,2}-[A-Z][a-z]{2}-\d{4}\b/g,
]

/** The date printed right after the words "Invoice date:". */
function findInvoiceDate(text: string): string | null {
  const at = text.search(/Invoice date:\s*/i)
  if (at < 0) return null
  const rest = text.slice(at).replace(/^Invoice date:\s*/i, '')
  for (const re of DATE_PATTERNS) {
    const m = rest.match(new RegExp('^' + re.source))
    if (m) return parseDate(m[0])
  }
  return null
}

export function parseTextLayer(text: string): TextLayer {
  const inv = text.match(/Invoice\s*#:?\s*([A-Za-z0-9-]+)/i)
  const total = text.match(/TOTAL DUE\s*\$?\s*([\d,]+(?:\.\d{1,2})?)/i)
  const dates = new Set<string>()
  for (const re of DATE_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const d = parseDate(m[0])
      if (d) dates.add(d)
    }
  }
  return {
    text,
    invoice_number: inv?.[1] ?? null,
    invoice_date: findInvoiceDate(text),
    total_cents: total ? parseMoneyToCents(total[1]) : null,
    dates: [...dates].sort(),
  }
}

export async function readTextLayer(pdf: Uint8Array): Promise<TextLayer> {
  const doc = await getDocumentProxy(pdf)
  const { text } = await extractText(doc, { mergePages: true })
  if (!text || text.trim().length < 20) return { text: null, invoice_number: null, invoice_date: null, total_cents: null, dates: [] }
  return parseTextLayer(text)
}
