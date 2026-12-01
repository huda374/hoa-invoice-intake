// The one place that talks to the Anthropic API.
import Anthropic from '@anthropic-ai/sdk'
import { ApiUnavailableError, ModelOutputError, RequestFailedError, type ModelCall } from './pipeline'
import { SYSTEM_PROMPT } from './prompt'
import { extractionJsonSchema } from './schema'

export const MODEL_ID = 'claude-opus-5-5'

export function makeModelCall(apiKey: string | undefined): ModelCall {
  if (!apiKey) {
    return async () => { throw new ApiUnavailableError('ANTHROPIC_API_KEY is not set') }
  }
  const client = new Anthropic({ apiKey })
  return async (pdfBase64) => {
    try {
      const response = await client.messages.create({
        model: MODEL_ID,
        max_tokens: 16000,
        system: SYSTEM_PROMPT,
        output_config: { format: { type: 'json_schema', schema: extractionJsonSchema } },
        messages: [{
          role: 'user',
          content: [
            { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } },
            { type: 'text', text: 'Transcribe this invoice into the JSON schema.' },
          ],
        }],
      })
      if (response.stop_reason === 'refusal') throw new ModelOutputError('the model declined to read this document')
      if (response.stop_reason === 'max_tokens') throw new ModelOutputError('the model output was cut off')
      const block = response.content.find((b) => b.type === 'text')
      if (!block || block.type !== 'text') throw new ModelOutputError('the model returned no text')
      return { rawText: block.text, modelId: response.model }
    } catch (e) {
      if (e instanceof ModelOutputError) throw e
      // The API rejected the request itself (bad schema, unknown model, too large): our bug, retrying cannot help.
      if (e instanceof Anthropic.APIError && [400, 404, 413, 422].includes(e.status ?? 0)) {
        throw new RequestFailedError(`request rejected (${e.status}): ${e.message}`)
      }
      // Cannot reach the API, or it will not serve us now: network, 401/403, 429, 5xx.
      if (e instanceof Anthropic.APIError || e instanceof Anthropic.APIConnectionError) {
        throw new ApiUnavailableError(`Anthropic API: ${e.message}`)
      }
      throw e
    }
  }
}
