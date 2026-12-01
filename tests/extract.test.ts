import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ApiUnavailableError, RequestFailedError, extractInvoice, type ModelCall } from '../src/extract/pipeline'
import { EXTRACTION_HOLD_REASON } from '../src/extract/status'
import { parseTextLayer, readTextLayer } from '../src/extract/textlayer'

const good = {
  vendor_name: 'Summit Roofing', vendor_phone: '(949) 555-0123', vendor_email: 'billing@summitroofing.example',
  vendor_address: '', remit_to: '', invoice_number: '4471', invoice_date: '10/21/2026', work_date_text: 'Job completed 10/20/2026.',
  work_date_start: '10/20/2026', work_date_end: '', work_order_ref: 'WO-1004', bill_to_name: 'Coral Oaks Owners Association',
  bill_to_address: '', line_items: [{ description: 'Patch', qty: 1, unit_price: '$6,200.00', line_total: '$6,200.00' }],
  subtotal: '', tax: '', total: '$6,200.00', notes: '', payment_change_requested: false, payment_change_evidence: '',
  advance_billing_statement: '', resent_notice: '',
}
const layerText = 'Summit Roofing\nInvoice #: 4471 Invoice date: 10/21/2026\nWork order: WO-1004\nTOTAL DUE $6,200.00\nJob completed 10/20/2026. Payment due net 30.'
const layer = parseTextLayer(layerText)
const pdf = new Uint8Array([1, 2, 3])
const answer = (o: object): ModelCall => async () => ({ rawText: JSON.stringify(o), modelId: 'fake' })

describe('extraction pipeline', () => {
  it('accepts a valid extraction that agrees with the text layer', async () => {
    const r = await extractInvoice(pdf, layer, answer(good))
    expect(r.status).toBe('ok')
    expect(r.confidence).toBe('high')
    expect(r.parsed!.work_date_end).toBeNull() // "" on the wire becomes null
    expect(r.parsed!.remit_to).toBeNull()
  })
  it('marks low confidence when the total disagrees with the text layer', async () => {
    const r = await extractInvoice(pdf, layer, answer({ ...good, total: '$6,000.00' }))
    expect(r.status).toBe('ok')
    expect(r.confidence).toBe('low')
    expect(r.crosscheck.mismatches.join()).toContain('total')
  })
  it('marks low confidence when the invoice number or a date disagrees', async () => {
    const a = await extractInvoice(pdf, layer, answer({ ...good, invoice_number: '4417' }))
    expect(a.confidence).toBe('low')
    const b = await extractInvoice(pdf, layer, answer({ ...good, work_date_start: '10/21/2026', invoice_date: '10/22/2026' }))
    expect(b.confidence).toBe('low')
  })
  it('retries once on a schema failure, then stores the failure', async () => {
    let calls = 0
    const r = await extractInvoice(pdf, layer, async () => { calls++; return { rawText: '{"vendor_name": 5}', modelId: 'fake' } })
    expect(calls).toBe(2)
    expect(r.status).toBe('schema_failed')
    expect(r.parsed).toBeNull()
    expect(r.confidence).toBe('low')
  })
  it('recovers when the retry succeeds', async () => {
    let calls = 0
    const r = await extractInvoice(pdf, layer, async () => {
      calls++
      return { rawText: calls === 1 ? 'not json' : JSON.stringify(good), modelId: 'fake' }
    })
    expect(calls).toBe(2)
    expect(r.status).toBe('ok')
  })
  it('finishes with api_unavailable (no retry, no crash) when the API is down', async () => {
    let calls = 0
    const r = await extractInvoice(pdf, layer, async () => { calls++; throw new ApiUnavailableError('network down') })
    expect(calls).toBe(1)
    expect(r.status).toBe('api_unavailable')
    expect(r.parsed).toBeNull()
  })
  it('records a missing text layer instead of pretending to cross-check', async () => {
    const r = await extractInvoice(pdf, { text: null, invoice_number: null, invoice_date: null, total_cents: null, dates: [] }, answer(good))
    expect(r.status).toBe('ok')
    expect(r.crosscheck.text_layer).toBe(false)
  })
})

describe('cross-check: finding nothing is not agreement', () => {
  const empty = { text: 'some text but no invoice fields', invoice_number: null, invoice_date: null, total_cents: null, dates: [] as string[] }
  it('is low confidence when the regex finds nothing, even if the model also has no number', async () => {
    const r = await extractInvoice(pdf, empty, answer({ ...good, invoice_number: '' }))
    expect(r.confidence).toBe('low')
    const number = r.crosscheck.checks.find((c) => c.field === 'invoice number')!
    expect(number.result).toBe('not_found')
  })
  it('is low confidence when the regex finds nothing but the model has values', async () => {
    const r = await extractInvoice(pdf, empty, answer(good))
    expect(r.confidence).toBe('low')
    expect(r.crosscheck.checks.filter((c) => c.result === 'not_found').map((c) => c.field)).toEqual(
      expect.arrayContaining(['invoice number', 'total (cents)', 'invoice date', 'work date start']))
  })
  it('is low confidence when the model reports a work date the text does not contain', async () => {
    const r = await extractInvoice(pdf, layer, answer({ ...good, work_date_start: '10/19/2026' }))
    expect(r.confidence).toBe('low')
  })
  it('does not accept an invoice date that only matches a work date elsewhere in the text', async () => {
    // model says the invoice date is 10/20 (the work date). The text layer's "Invoice date:" says 10/21.
    const r = await extractInvoice(pdf, layer, answer({ ...good, invoice_date: '10/20/2026' }))
    expect(r.confidence).toBe('low')
    expect(r.crosscheck.checks.find((c) => c.field === 'invoice date')!.result).toBe('disagrees')
  })
  it('is high confidence only when every check is confirmed', async () => {
    const r = await extractInvoice(pdf, layer, answer(good))
    expect(r.crosscheck.checks.every((c) => c.result === 'confirmed')).toBe(true)
    expect(r.confidence).toBe('high')
  })
})

describe('failure types', () => {
  it('a rejected request is recorded as request_failed and is NOT retried', async () => {
    let calls = 0
    const r = await extractInvoice(pdf, layer, async () => { calls++; throw new RequestFailedError('request rejected (400)') })
    expect(calls).toBe(1)
    expect(r.status).toBe('request_failed')
  })
  it('only a bad model response is retried', async () => {
    let calls = 0
    await extractInvoice(pdf, layer, async () => { calls++; return { rawText: '{}', modelId: 'fake' } })
    expect(calls).toBe(2)
  })
  it('each failure type has its own hold reason', () => {
    const reasons = Object.values(EXTRACTION_HOLD_REASON)
    expect(new Set(reasons).size).toBe(reasons.length)
    expect(EXTRACTION_HOLD_REASON.api_unavailable).toContain('extraction unavailable')
    expect(EXTRACTION_HOLD_REASON.request_failed).toContain('extraction request failed')
    expect(EXTRACTION_HOLD_REASON.schema_failed).toContain('extraction failed')
  })
})

describe('text layer parser (real PDFs)', () => {
  const read = (n: string) => readTextLayer(new Uint8Array(readFileSync(`data/option_b_invoices/invoices/${n}.pdf`)))
  it('reads invoice number, total and dates from inv_05', async () => {
    const t = await read('inv_05')
    expect(t.invoice_number).toBe('R-7781')
    expect(t.total_cents).toBe(350000)
    expect(t.dates).toEqual(['2026-10-04', '2026-10-05', '2026-10-06'])
  })
  it('reads the other date formats (inv_11, inv_13)', async () => {
    expect((await read('inv_11')).dates).toEqual(['2026-10-08', '2026-10-09'])
    expect((await read('inv_13')).dates).toEqual(['2026-10-15', '2026-10-16'])
  })
  it('finds the invoice date after the words "Invoice date:" in every format', async () => {
    expect((await read('inv_01')).invoice_date).toBe('2026-10-21')
    expect((await read('inv_05')).invoice_date).toBe('2026-10-06')
    expect((await read('inv_11')).invoice_date).toBe('2026-10-09')
    expect((await read('inv_13')).invoice_date).toBe('2026-10-16')
  })
  it('all 13 PDFs have a text layer with a number and a total', async () => {
    for (let i = 1; i <= 13; i++) {
      const t = await read(`inv_${String(i).padStart(2, '0')}`)
      expect(t.text, `inv_${i}`).not.toBeNull()
      expect(t.invoice_number, `inv_${i}`).not.toBeNull()
      expect(t.total_cents, `inv_${i}`).not.toBeNull()
      expect(t.invoice_date, `inv_${i}`).not.toBeNull()
    }
  })
})
