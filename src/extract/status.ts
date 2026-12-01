// Plain-language hold reasons for each way extraction can fail. Phase 3 uses these as the invoice's hold reason.
export const EXTRACTION_HOLD_REASON = {
  api_unavailable: 'extraction unavailable (could not reach the AI service)',
  request_failed: 'extraction request failed (the AI service rejected the request)',
  schema_failed: 'extraction failed (the AI returned a response we could not use, after one retry)',
  not_run: 'extraction not run yet',
  low_confidence: 'extraction not confirmed (the AI reading disagrees with, or could not be matched to, the PDF text)',
} as const
