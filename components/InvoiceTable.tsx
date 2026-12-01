import Link from 'next/link'
import type { ListItem } from '../lib/web/data'
import { dateTime, dollars } from '../lib/web/plain'
import { StatusBadge } from './Badge'

export function InvoiceTable({ items, empty, reasonLabel }: { items: ListItem[]; empty: string; reasonLabel?: string }) {
  if (items.length === 0) return <p className="rounded border border-slate-300 bg-white p-6 text-slate-700">{empty}</p>
  return (
    <div className="overflow-x-auto rounded border border-slate-300 bg-white">
      <table className="w-full text-left text-base">
        <caption className="sr-only">Invoices</caption>
        <thead className="bg-slate-100 text-sm text-slate-700">
          <tr>
            <th scope="col" className="px-4 py-2">Vendor</th>
            <th scope="col" className="px-4 py-2">Invoice</th>
            <th scope="col" className="px-4 py-2">Work order</th>
            <th scope="col" className="px-4 py-2 text-right">Amount</th>
            <th scope="col" className="px-4 py-2">Status</th>
            {reasonLabel && <th scope="col" className="px-4 py-2">{reasonLabel}</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="border-t border-slate-200 align-top">
              <td className="px-4 py-3"><Link className="font-medium text-blue-800 underline" href={`/invoices/${i.id}`}>{i.vendor ?? i.file_name}</Link></td>
              <td className="px-4 py-3">{i.invoice_number ?? 'not stated'}</td>
              <td className="px-4 py-3">{i.work_order_id ?? 'none'}</td>
              <td className="px-4 py-3 text-right tabular-nums">{dollars(i.total_cents)}</td>
              <td className="px-4 py-3">
                <StatusBadge status={i.status} />
                {i.action && <div className="mt-1 text-sm text-slate-700">by {i.action.user_email}, {dateTime(i.action.created_at)}</div>}
              </td>
              {reasonLabel && <td className="px-4 py-3 text-sm">{i.status === 'rejected_person' && i.action ? `Reviewer's note: ${i.action.note}` : i.reason.replace(/^Rejected: /, '')}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
