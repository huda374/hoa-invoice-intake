// Loads the cleaned dataset and the invoice PDFs into Supabase.
// Every write is an upsert on a natural key, so running it twice leaves identical row counts.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { buildDataset } from './dataset'

export const TABLES = [
  'associations', 'association_streets', 'vendors', 'vendor_source_records', 'vendor_aliases',
  'work_orders', 'invoices', 'invoice_line_items', 'extractions', 'rule_results', 'decisions',
  'review_actions', 'data_issues',
] as const

export function serviceClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env')
  return createClient(url, key, { auth: { persistSession: false } })
}

async function upsert(db: SupabaseClient, table: string, rows: object[], onConflict: string) {
  if (rows.length === 0) return
  const { error } = await db.from(table).upsert(rows, { onConflict })
  if (error) throw new Error(`${table}: ${error.message}`)
}

export async function rowCounts(db: SupabaseClient): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const t of TABLES) {
    const { count, error } = await db.from(t).select('*', { count: 'exact', head: true })
    if (error) throw new Error(`${t}: ${error.message}`)
    out[t] = count ?? 0
  }
  return out
}

export async function runIngest(dataDir = 'data', db = serviceClient()) {
  const d = buildDataset(dataDir)

  // Parents before children (foreign keys).
  await upsert(db, 'associations', d.associations, 'hoa_code')
  await upsert(db, 'association_streets', d.streets, 'hoa_code,street')
  await upsert(db, 'vendors', d.vendors, 'vendor_id')
  await upsert(db, 'vendor_source_records', d.vendorSources, 'source_vendor_id')
  await upsert(db, 'vendor_aliases', d.aliases, 'alias_norm')
  await upsert(db, 'work_orders', d.workOrders, 'work_order_id')
  await upsert(db, 'data_issues', d.issues, 'source_file,row_ref,field,kind')

  // PDFs: private bucket, keyed by sha256. Only the file columns are written, so Phase 2 fields are never overwritten.
  const pdfDir = join(dataDir, 'option_b_invoices/invoices')
  const invoiceRows = []
  for (const file of readdirSync(pdfDir).filter((f) => f.endsWith('.pdf')).sort()) {
    const bytes = readFileSync(join(pdfDir, file))
    const sha = createHash('sha256').update(bytes).digest('hex')
    const path = `${sha}.pdf`
    const { error } = await db.storage.from('invoices').upload(path, bytes, { contentType: 'application/pdf', upsert: true })
    if (error) throw new Error(`upload ${file}: ${error.message}`)
    invoiceRows.push({ file_sha256: sha, file_name: file, storage_path: path })
  }
  await upsert(db, 'invoices', invoiceRows, 'file_sha256')

  return rowCounts(db)
}
