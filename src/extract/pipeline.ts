// Extraction for ONE invoice. No database and no network in here: the model call is passed in,
// so the failure paths (bad JSON, API down) can be tested without an API key.
import { parseDate, parseMoneyToCents } from '../lib/clean'
import { ExtractionSchema, type Extraction } from './schema'
import { checkFields, normalizeInvoiceNumber, type FieldCheck } from './crosscheck'
import type { TextLayer } from './textlayer'

export { normalizeInvoiceNumber }
export type { FieldCheck }

/** The API cannot be reached or will not serve us right now (no key, network, auth, rate limit, 5xx). Not retried. */
export class ApiUnavailableError extends Error {}
/** The API rejected our request itself (4xx such as a bad schema). Our bug, not the model's. Not retried. */
export class RequestFailedError extends Error {}
/** The API answered but not with usable output (refusal, cut off, no text). Retried once, like bad JSON. */
export class ModelOutputError extends Error {}

export type ModelCall = (pdfBase64: string) => Promise<{ rawText: string; modelId: string }>

export type CrossCheck = {
  text_layer: boolean
  found: { invoice_number: string | null; invoice_date: string | null; total_cents: number | null; dates: string[] } | null
  checks: FieldCheck[]
  mismatches: string[] // human-readable list of every check that is not 'confirmed'
}

export type ExtractionOutcome = {
  status: 'ok' | 'schema_failed' | 'api_unavailable' | 'request_failed'
  parsed: Extraction | null
  rawJson: unknown
  rawText: string | null
  modelId: string | null
  error: string | null
  confidence: 'high' | 'low'
  crosscheck: CrossCheck
}

/** Compare the model's critical fields with what the text-layer regex found (see crosscheck.ts).
 *  Any check that is not confirmed means low confidence. */
export function crossCheck(parsed: Extraction, layer: TextLayer): CrossCheck {
  if (layer.text === null) return { text_layer: false, found: null, checks: [], mismatches: [] }
  const start = parseDate(parsed.work_date_start)
  const end = parseDate(parsed.work_date_end)
  const { checks, mismatches } = checkFields({
    invoiceNumberNorm: parsed.invoice_number ? normalizeInvoiceNumber(parsed.invoice_number) : null,
    totalCents: parseMoneyToCents(parsed.total),
    invoiceDate: parseDate(parsed.invoice_date),
    workDateStart: start, workDateEnd: end,
  }, layer)
  // A work date the AI printed but our code cannot read is also not confirmed.
  for (const [label, raw, iso] of [['work date start', parsed.work_date_start, start], ['work date end', parsed.work_date_end, end]] as const) {
    if (raw !== null && iso === null) {
      checks.push({ field: label, model: raw, text_layer: null, result: 'not_found' })
      mismatches.push(`${label}: not confirmed (AI ${raw} is not a readable date)`)
    }
  }
  return {
    text_layer: true,
    found: { invoice_number: layer.invoice_number, invoice_date: layer.invoice_date, total_cents: layer.total_cents, dates: layer.dates },
    checks, mismatches,
  }
}

function parseModelJson(rawText: string): { json: unknown; parsed: Extraction } {
  const json: unknown = JSON.parse(rawText)
  const parsed = ExtractionSchema.safeParse(json)
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '))
  return { json, parsed: parsed.data }
}

export async function extractInvoice(pdf: Uint8Array, layer: TextLayer, call: ModelCall): Promise<ExtractionOutcome> {
  const base64 = Buffer.from(pdf).toString('base64')
  const failed = (status: 'schema_failed' | 'api_unavailable' | 'request_failed', error: string, rawText: string | null, modelId: string | null): ExtractionOutcome => ({
    status, parsed: null, rawJson: null, rawText, modelId, error, confidence: 'low',
    crosscheck: { text_layer: layer.text !== null, found: null, checks: [], mismatches: [] },
  })

  let lastError = ''
  let lastRaw: string | null = null
  let lastModel: string | null = null
  for (let attempt = 1; attempt <= 2; attempt++) { // one retry, and only for a bad MODEL response
    try {
      const { rawText, modelId } = await call(base64)
      lastRaw = rawText
      lastModel = modelId
      const { json, parsed } = parseModelJson(rawText)
      const check = crossCheck(parsed, layer)
      return {
        status: 'ok', parsed, rawJson: json, rawText, modelId, error: null,
        confidence: check.mismatches.length === 0 ? 'high' : 'low', crosscheck: check,
      }
    } catch (e) {
      if (e instanceof ApiUnavailableError) return failed('api_unavailable', e.message, lastRaw, lastModel)
      if (e instanceof RequestFailedError) return failed('request_failed', e.message, lastRaw, lastModel)
      lastError = e instanceof Error ? e.message : String(e)
    }
  }
  return failed('schema_failed', lastError, lastRaw, lastModel)
}
