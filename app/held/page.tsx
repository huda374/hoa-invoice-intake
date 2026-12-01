import Link from 'next/link'
import { Nav } from '../../components/Nav'
import { listInvoices, resultsFor } from '../../lib/web/data'
import { dollars, holdReasons } from '../../lib/web/plain'

export const dynamic = 'force-dynamic'

export default async function Held() {
  const items = (await listInvoices()).filter((i) => i.status === 'held')
  const results = await resultsFor(items.map((i) => i.id))
  return (
    <>
      <Nav current="/held" />
      <main className="mx-auto max-w-7xl px-4 py-6">
        <h1 className="text-2xl font-semibold">Held for review</h1>
        <p className="mb-4 mt-1 text-slate-700">These were not paid automatically. Each one says why. A reviewer can release it for payment or reject it.</p>
        {items.length === 0 && <p className="rounded border border-slate-300 bg-white p-6">No invoices are held.</p>}
        <ul className="space-y-4">
          {items.map((i) => {
            const reasons = holdReasons(results.get(i.id) ?? [], i.reason)
            return (
              <li key={i.id} className="rounded border border-amber-400 bg-white">
                <div className="border-b border-amber-300 bg-amber-50 px-4 py-3">
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-amber-950">Why is this held?</h2>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-lg font-medium text-slate-900">
                    {reasons.map((r, k) => <li key={k}>{r.headline}</li>)}
                  </ul>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <Link className="text-lg font-medium text-blue-800 underline" href={`/invoices/${i.id}`}>{i.vendor ?? i.file_name}</Link>
                    <div className="text-slate-700">Invoice {i.invoice_number ?? 'number not stated'} · {i.work_order_id ?? 'no work order'}</div>
                  </div>
                  <div className="text-xl font-semibold tabular-nums">{dollars(i.total_cents)}</div>
                </div>
              </li>
            )
          })}
        </ul>
      </main>
    </>
  )
}
