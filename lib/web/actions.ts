'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { alreadyApprovedOn, getInvoice, statusOf } from './data'
import { supabaseServer } from './supabase'

const safeNext = (n: FormDataEntryValue | null) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/held')

export async function signIn(formData: FormData) {
  const next = safeNext(formData.get('next'))
  const db = await supabaseServer()
  const { error } = await db.auth.signInWithPassword({
    email: String(formData.get('email') ?? '').trim(),
    password: String(formData.get('password') ?? ''),
  })
  if (error) redirect(`/login?error=bad&next=${encodeURIComponent(next)}`)
  redirect(next)
}

export async function signOut() {
  const db = await supabaseServer()
  await db.auth.signOut()
  redirect('/held')
}

/** Release or reject a held invoice. The database also enforces: listed reviewer, held invoice, once only. */
export async function reviewInvoice(formData: FormData) {
  const id = Number(formData.get('invoice_id'))
  const action = formData.get('action')
  const note = String(formData.get('note') ?? '').trim()
  const back = (code: string) => redirect(`/invoices/${id}?error=${code}`)

  const db = await supabaseServer()
  const { data } = await db.auth.getUser()
  if (!data.user) redirect(`/login?next=${encodeURIComponent(`/invoices/${id}`)}`)
  if (!Number.isInteger(id) || (action !== 'release' && action !== 'reject')) back('invalid')
  if (note.length === 0) back('note')
  if (note.length > 2000) back('long')

  const detail = await getInvoice(id)
  if (!detail?.decision) back('invalid')
  if (statusOf(detail!.decision.decision, detail!.actions[0] ?? null) !== 'held') back('notheld')

  // Releasing must not quietly pay more than the work order's approved amount.
  if (action === 'release' && detail!.workOrder?.approved_cents != null && detail!.inv.total_cents != null) {
    const already = await alreadyApprovedOn(detail!.workOrder.work_order_id, id)
    const over = already + detail!.inv.total_cents > detail!.workOrder.approved_cents
    if (over && formData.get('confirm_over') !== 'yes') back('over')
  }

  const { error } = await db.from('review_actions').insert({
    invoice_id: id, user_id: data.user!.id, user_email: data.user!.email ?? 'reviewer', action: action as string, note,
  })
  if (error) back('denied')

  revalidatePath('/', 'layout')
  redirect(`/invoices/${id}?done=${action === 'release' ? 'released' : 'rejected'}`)
}
