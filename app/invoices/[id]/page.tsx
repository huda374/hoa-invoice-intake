import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Nav } from '../../../components/Nav'
import { ResultBadge, StatusBadge } from '../../../components/Badge'
import { reviewInvoice } from '../../../lib/web/actions'
import { alreadyApprovedOn, currentUser, getInvoice, statusOf } from '../../../lib/web/data'
import { dateTime, dollars, holdReasons, RULE_PLAIN, shortDate } from '../../../lib/web/plain'
import { signedPdfUrl } from '../../../lib/web/storage'

export const dynamic = 'force-dynamic'

const ERRORS: Record<string, string> = {
  note: 'Please write a note. It is required and is kept with the record.',
  long: 'That note is too long. Please keep it under 2,000 characters.',
  over: 'This would go over the approved amount. Tick the box to confirm you want to release it anyway.',
  notheld: 'Only held invoices that nobody has acted on yet can be released or rejected.',
  denied: 'The database did not allow that. Check that you are logged in as a reviewer.',
  invalid: 'That request was not valid.',
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-3 gap-2 border-t border-slate-200 py-2 first:border-t-0">
    <dt className="text-slate-700">{label}</dt>
    <dd className="col-span-2 break-words">{children}</dd>
  </div>
)

export default async function InvoicePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ done?: string; error?: string }>
}) {
  const { id: rawId } = await params
  const { done, error } = await searchParams
  const id = Number(rawId)
  if (!Number.isInteger(id)) notFound()
  const d = await getInvoice(id)
  if (!d || !d.decision) notFound()

  const { inv, lines, results, decision, actions, extraction, workOrder, association } = d
  const user = await currentUser()
  const pdf = await signedPdfUrl(inv.storage_path)
  const status = statusOf(decision.decision, actions[0] ?? null)
  const reasons = holdReasons(results, decision.reason)
  const x: Record<string, any> = (extraction?.raw_json as Record<string, any>) ?? {}
  const or = (v: unknown) => (v === null || v === undefined || v === '' ? <span className="text-slate-600">not stated</span> : String(v))

  let overWarning: string | null = null
  if (status === 'held' && workOrder?.approved_cents != null && inv.total_cents != null) {
    const already = await alreadyApprovedOn(workOrder.work_order_id, id)
    if (already + inv.total_cents > workOrder.approved_cents) {
      overWarning = `${workOrder.work_order_id} was approved for ${dollars(workOrder.approved_cents)}. ${dollars(already)} is already approved or released against it, so releasing this ${dollars(inv.total_cents)} invoice would go over the approved amount.`
    }
  }

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-7xl px-4 py-6">
        <Link href={status === 'held' ? '/held' : status.startsWith('ready') ? '/ready' : '/rejected'} className="text-blue-800 underline">← Back to the list</Link>

        {done && <p role="status" className="mt-4 rounded border border-green-500 bg-green-50 p-3 font-medium text-green-900">{done === 'released' ? 'Released for payment' : 'Rejected'}</p>}
        {error && <p role="alert" className="mt-4 rounded border border-red-400 bg-red-50 p-3 text-red-900">{ERRORS[error] ?? ERRORS.invalid}</p>}

        <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{inv.vendor_name_raw ?? inv.file_name}</h1>
            <p className="text-slate-700">Invoice {or(inv.invoice_number)} · {inv.work_order_id ?? 'no work order'} · {inv.file_name}</p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-semibold tabular-nums">{dollars(inv.total_cents)}</div>
            <StatusBadge status={status} />
          </div>
        </div>

        {/* The reason, always first. */}
        <section aria-labelledby="why" className={`mt-4 rounded border p-4 ${status === 'held' ? 'border-amber-400 bg-amber-50' : status.startsWith('rejected') ? 'border-red-300 bg-red-50' : 'border-green-400 bg-green-50'}`}>
          <h2 id="why" className="text-sm font-semibold uppercase tracking-wide">
            {status === 'held' ? 'Why is this held?' : status === 'ready_auto' ? 'Why was this approved?' : status === 'ready_released' ? 'Held, then released by a person' : 'Why was this rejected?'}
          </h2>
          {status === 'held' && (
            <ul className="mt-1 list-disc space-y-2 pl-5">
              {reasons.map((r, k) => (
                <li key={k}><span className="text-lg font-medium">{r.headline}</span><div className="text-sm text-slate-700">{r.detail}</div></li>
              ))}
            </ul>
          )}
          {status === 'ready_auto' && <p className="mt-1 text-lg">All ten checks passed. No person has touched this invoice.</p>}
          {status === 'rejected_duplicate' && <p className="mt-1 text-lg">{decision.reason.replace(/^Rejected: /, 'Rejected: ')}. We never pay the same invoice twice.</p>}
          {(status === 'ready_released' || status === 'rejected_person') && (
            <>
              <p className="mt-1 text-lg">{status === 'ready_released' ? 'The automatic checks held this invoice, and a person released it for payment.' : 'The automatic checks held this invoice, and a person rejected it.'}</p>
              {reasons.length > 0 && <p className="mt-2 text-sm font-medium">Why it had been held:</p>}
              <ul className="list-disc pl-5 text-sm">{reasons.map((r, k) => <li key={k}>{r.headline}</li>)}</ul>
            </>
          )}
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {/* Original PDF, beside the extracted data. */}
          <section aria-labelledby="pdf">
            <h2 id="pdf" className="mb-2 text-lg font-semibold">Original invoice (PDF)</h2>
            {pdf ? (
              <>
                <iframe title={`Original PDF of invoice ${inv.invoice_number ?? inv.file_name}`} src={pdf} className="h-[75vh] w-full rounded border border-slate-300 bg-white" />
                <p className="mt-2 text-sm"><a className="text-blue-800 underline" href={pdf} target="_blank" rel="noreferrer">Open the PDF in a new tab</a> (link expires in one hour)</p>
              </>
            ) : <p className="rounded border border-slate-300 bg-white p-4">The PDF could not be loaded right now.</p>}
          </section>

          <div className="space-y-6">
            <section aria-labelledby="data" className="rounded border border-slate-300 bg-white p-4">
              <h2 id="data" className="mb-2 text-lg font-semibold">What we read from the invoice</h2>
              <dl>
                <Row label="Vendor">{or(inv.vendor_name_raw)}</Row>
                <Row label="Vendor phone / email">{or(inv.vendor_phone_raw)} · {or(inv.vendor_email_raw)}</Row>
                <Row label="Invoice number">{or(inv.invoice_number)}</Row>
                <Row label="Invoice date">{shortDate(inv.invoice_date)}</Row>
                <Row label="Work done on">{inv.work_date_start ? `${shortDate(inv.work_date_start)}${inv.work_date_end && inv.work_date_end !== inv.work_date_start ? ` to ${shortDate(inv.work_date_end)}` : ''}` : or(null)}</Row>
                <Row label="Work order named">{or(inv.work_order_ref_raw)}</Row>
                <Row label="Billed to">{or(inv.bill_to_raw)}</Row>
                <Row label="Subtotal / tax">{inv.subtotal_cents === null ? 'not stated' : dollars(inv.subtotal_cents)} / {inv.tax_cents === null ? 'not stated' : dollars(inv.tax_cents)}</Row>
                <Row label="Total"><strong>{dollars(inv.total_cents)}</strong></Row>
                {x.remit_to && <Row label="Payment details on the invoice">{x.remit_to}</Row>}
                {x.advance_billing_statement && <Row label="Billed in advance">{x.advance_billing_statement}</Row>}
                {x.resent_notice && <Row label="Marked as a resend">{x.resent_notice}</Row>}
                <Row label="Other text on the invoice">{or(inv.notes)}</Row>
                <Row label="How sure we are">{extraction ? (extraction.confidence === 'high' ? 'High: the AI reading matches the PDF text for the invoice number, total and dates.' : 'Low: the AI reading could not be matched to the PDF text.') : 'The invoice could not be read.'}</Row>
              </dl>
              {lines.length > 0 && (
                <table className="mt-4 w-full text-left text-sm">
                  <caption className="mb-1 text-left font-medium">Line items</caption>
                  <thead className="bg-slate-100"><tr><th className="px-2 py-1">Description</th><th className="px-2 py-1 text-right">Qty</th><th className="px-2 py-1 text-right">Rate</th><th className="px-2 py-1 text-right">Amount</th></tr></thead>
                  <tbody>{lines.map((l: any) => (
                    <tr key={l.line_no} className="border-t border-slate-200 align-top">
                      <td className="px-2 py-1">{l.description}</td><td className="px-2 py-1 text-right">{l.qty ?? '—'}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{l.unit_cents === null ? '—' : dollars(l.unit_cents)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{l.line_cents === null ? '—' : dollars(l.line_cents)}</td>
                    </tr>))}</tbody>
                </table>
              )}
              {workOrder && (
                <p className="mt-4 text-sm text-slate-700">Work order {workOrder.work_order_id}: {workOrder.description}. Approved for {dollars(workOrder.approved_cents)} by {workOrder.approved_by_raw ?? 'unknown'}{association ? `, for ${association.name}` : ''}.</p>
              )}
            </section>

            <section aria-labelledby="checks" className="rounded border border-slate-300 bg-white p-4">
              <h2 id="checks" className="mb-2 text-lg font-semibold">The ten checks</h2>
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100"><tr><th className="px-2 py-1">Check</th><th className="px-2 py-1">Result</th><th className="px-2 py-1">Details</th></tr></thead>
                <tbody>{results.map((r: any) => (
                  <tr key={r.rule_no} className="border-t border-slate-200 align-top">
                    <td className="px-2 py-2 font-medium">{RULE_PLAIN[r.rule_no]?.name}</td>
                    <td className="px-2 py-2"><ResultBadge outcome={r.outcome} /></td>
                    <td className="px-2 py-2">{r.detail}</td>
                  </tr>))}</tbody>
              </table>
            </section>

            <section aria-labelledby="history" className="rounded border border-slate-300 bg-white p-4">
              <h2 id="history" className="mb-2 text-lg font-semibold">History</h2>
              <ol className="space-y-3 text-sm">
                <li>
                  <div className="font-medium">Checked automatically: {decision.decision === 'approve' ? 'approved' : decision.decision === 'hold' ? 'held' : 'rejected'}</div>
                  <div className="text-slate-700">{dateTime(decision.decided_at)} · by the invoice checks (no person involved)</div>
                </li>
                {actions.map((a: any) => (
                  <li key={a.id}>
                    <div className="font-medium">{a.action === 'release' ? 'Released for payment' : 'Rejected'} by {a.user_email}</div>
                    <div className="text-slate-700">{dateTime(a.created_at)}</div>
                    <div className="mt-1 rounded bg-slate-100 p-2">Note: {a.note}</div>
                  </li>
                ))}
              </ol>
            </section>

            <section aria-labelledby="act" className="rounded border border-slate-300 bg-white p-4">
              <h2 id="act" className="mb-2 text-lg font-semibold">Release or reject</h2>
              {status !== 'held' && <p className="text-slate-700">{actions.length > 0 ? 'A person has already acted on this invoice.' : 'Only invoices that were held for review can be released or rejected. This one was not held.'}</p>}
              {status === 'held' && !user && (
                <div>
                  <p className="mb-3 text-slate-700">Anyone can read this page. Releasing or rejecting is recorded under your name, so it needs a login.</p>
                  <Link href={`/login?next=${encodeURIComponent(`/invoices/${id}`)}`} className="inline-block rounded bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700">Log in to release or reject</Link>
                </div>
              )}
              {status === 'held' && user && (
                <form action={reviewInvoice} className="space-y-3">
                  <input type="hidden" name="invoice_id" value={id} />
                  {overWarning && (
                    <div role="alert" className="rounded border border-red-400 bg-red-50 p-3 text-red-900">
                      <p className="font-medium">{overWarning}</p>
                      <label className="mt-2 flex items-start gap-2"><input type="checkbox" name="confirm_over" value="yes" className="mt-1" /> <span>I understand this goes over the approved amount, and I want to release it anyway.</span></label>
                    </div>
                  )}
                  <label className="block">
                    <span className="font-medium">Note (required)</span>
                    <span className="block text-sm text-slate-700">Say why. This is saved with your name and the time.</span>
                    <textarea name="note" required rows={3} maxLength={2000} className="mt-1 w-full rounded border border-slate-400 px-3 py-2" />
                  </label>
                  <div className="flex flex-wrap gap-3">
                    <button name="action" value="release" className="rounded bg-blue-800 px-4 py-2 font-medium text-white hover:bg-blue-900">Release for payment</button>
                    <button name="action" value="reject" className="rounded border border-red-700 px-4 py-2 font-medium text-red-900 hover:bg-red-50">Reject invoice</button>
                  </div>
                  <p className="text-sm text-slate-700">Signed in as {user.email}.</p>
                </form>
              )}
            </section>
          </div>
        </div>
      </main>
    </>
  )
}
