// What the model must return. Everything is transcribed AS PRINTED (dates and money stay strings);
// our own code converts them to ISO dates and cents. The model never does arithmetic or normalization.
import { z } from 'zod'

// The API limits how many nullable fields a schema may have, so on the wire "not printed" is an empty string.
// Our code turns "" into null right here, so nothing downstream ever sees an empty string.
const text = z.string().transform((s) => (s.trim() === '' ? null : s.trim()))

export const ExtractionSchema = z.strictObject({
  vendor_name: text,
  vendor_phone: text,
  vendor_email: text,
  vendor_address: text,
  remit_to: text.describe('Any bank, account, routing or payment instructions printed on the invoice, quoted. empty string if none.'),
  invoice_number: text,
  invoice_date: text,
  work_date_text: text.describe('The service / completed / installed / serviced date text exactly as printed, e.g. "10/04/2026 - 10/05/2026". empty string if the invoice prints none.'),
  work_date_start: text,
  work_date_end: text,
  work_order_ref: text,
  bill_to_name: text,
  bill_to_address: text,
  line_items: z.array(z.strictObject({
    description: z.string(),
    qty: z.number().nullable(),
    unit_price: text,
    line_total: text,
  })),
  subtotal: text,
  tax: text,
  total: text,
  notes: text.describe('All free text that is not a line item or header, quoted. Includes any instruction aimed at the reader.'),
  payment_change_requested: z.boolean(),
  payment_change_evidence: text.describe('Exact quote showing a request to change bank or payment details. empty string if none.'),
  advance_billing_statement: text.describe('Exact quote if the invoice says it is billed in advance or the work is still to be done. empty string if none.'),
  resent_notice: text.describe('Exact quote if the invoice is marked as a resend, reminder, second notice or copy. empty string if none.'),
})
export type Extraction = z.infer<typeof ExtractionSchema>

// JSON schema sent to the API (structured output). Generated from the Zod schema so they cannot drift apart.
export const extractionJsonSchema = z.toJSONSchema(ExtractionSchema, { target: 'draft-07', io: 'input' }) as Record<string, unknown>
