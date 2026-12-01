// Everything the pages read. Stored pipeline results only: the app never calls the AI.
import { cache } from 'react'
import { supabaseServer } from './supabase'

export type Action = { id: number; action: 'release' | 'reject'; note: string; user_email: string; created_at: string }

// How an invoice is shown, from the engine's decision plus any person's action on it.
export type Status = 'ready_auto' | 'ready_released' | 'held' | 'rejected_duplicate' | 'rejected_person'

export type ListItem = {
  id: number
  file_name: string
  vendor: string | null
  invoice_number: string | null
  total_cents: number | null
  work_order_id: string | null
  decision: 'approve' | 'hold' | 'reject'
  reason: string
  status: Status
  action: Action | null
}

export function statusOf(decision: ListItem['decision'], action: Action | null): Status {
  if (action?.action === 'release') return 'ready_released'
  if (action?.action === 'reject') return 'rejected_person'
  if (decision === 'approve') return 'ready_auto'
  if (decision === 'hold') return 'held'
  return 'rejected_duplicate'
}

async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data as T
}

export const listInvoices = cache(async (): Promise<ListItem[]> => {
  const db = await supabaseServer()
  const rows = await must<any[]>(db.from('invoices').select(
    'id,file_name,vendor_name_raw,invoice_number,total_cents,work_order_id,decisions(decision,reason),review_actions(id,action,note,user_email,created_at)',
  ).order('file_name'))
  return rows.filter((r) => r.decisions).map((r) => {
    const action: Action | null = (r.review_actions ?? [])[0] ?? null
    return {
      id: r.id, file_name: r.file_name, vendor: r.vendor_name_raw, invoice_number: r.invoice_number,
      total_cents: r.total_cents, work_order_id: r.work_order_id,
      decision: r.decisions.decision, reason: r.decisions.reason, action,
      status: statusOf(r.decisions.decision, action),
    }
  })
})

export const getInvoice = cache(async (id: number) => {
  const db = await supabaseServer()
  const inv = await must<any>(db.from('invoices').select('*').eq('id', id).maybeSingle())
  if (!inv) return null
  const [lines, results, decision, actions, extraction] = await Promise.all([
    must<any[]>(db.from('invoice_line_items').select('*').eq('invoice_id', id).order('line_no')),
    must<any[]>(db.from('rule_results').select('rule_no,outcome,detail').eq('invoice_id', id).order('rule_no')),
    must<any>(db.from('decisions').select('*').eq('invoice_id', id).maybeSingle()),
    must<Action[]>(db.from('review_actions').select('id,action,note,user_email,created_at').eq('invoice_id', id).order('created_at')),
    must<any>(db.from('extractions').select('status,confidence,text_layer,raw_json,model_id').eq('file_sha256', inv.file_sha256)
      .eq('status', 'ok').order('created_at', { ascending: false }).limit(1).maybeSingle()),
  ])
  let workOrder: any = null
  let association: any = null
  if (inv.work_order_id) {
    workOrder = await must<any>(db.from('work_orders').select('*').eq('work_order_id', inv.work_order_id).maybeSingle())
    if (workOrder) association = await must<any>(db.from('associations').select('name,manager_limit_cents').eq('hoa_code', workOrder.hoa_code).maybeSingle())
  }
  return { inv, lines, results, decision, actions, extraction, workOrder, association }
})

/** What is already approved or released on a work order (other than this invoice). Used to warn before releasing. */
export async function alreadyApprovedOn(workOrderId: string, exceptInvoiceId: number): Promise<number> {
  const all = (await listInvoices()).filter((i) => i.work_order_id === workOrderId && i.id !== exceptInvoiceId)
  return all.filter((i) => i.status === 'ready_auto' || i.status === 'ready_released').reduce((s, i) => s + (i.total_cents ?? 0), 0)
}

export async function currentUser() {
  const db = await supabaseServer()
  const { data } = await db.auth.getUser()
  return data.user ? { id: data.user.id, email: data.user.email ?? 'reviewer' } : null
}

/** rule_results for several invoices at once, grouped by invoice id. */
export async function resultsFor(ids: number[]) {
  if (ids.length === 0) return new Map<number, { rule_no: number; outcome: string; detail: string }[]>()
  const db = await supabaseServer()
  const rows = await must<any[]>(db.from('rule_results').select('invoice_id,rule_no,outcome,detail').in('invoice_id', ids).order('rule_no'))
  const map = new Map<number, { rule_no: number; outcome: string; detail: string }[]>()
  for (const r of rows) map.set(r.invoice_id, [...(map.get(r.invoice_id) ?? []), r])
  return map
}
