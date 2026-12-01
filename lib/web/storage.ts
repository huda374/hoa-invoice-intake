// The ONLY place the service role key is used by the app. It stays on the server and is used for one thing:
// making a short-lived signed link to an invoice PDF. The bucket stays private; anyone can view an invoice page,
// but the link they get expires after an hour and only points at that one invoice's file.
import 'server-only'
import { createClient } from '@supabase/supabase-js'

const ONE_HOUR = 60 * 60

export async function signedPdfUrl(storagePath: string): Promise<string | null> {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  const admin = createClient(url, key, { auth: { persistSession: false } })
  const { data, error } = await admin.storage.from('invoices').createSignedUrl(storagePath, ONE_HOUR)
  return error ? null : data.signedUrl
}
