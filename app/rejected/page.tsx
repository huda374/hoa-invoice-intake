import { InvoiceTable } from '../../components/InvoiceTable'
import { Nav } from '../../components/Nav'
import { listInvoices } from '../../lib/web/data'

export const dynamic = 'force-dynamic'

export default async function Rejected() {
  const items = (await listInvoices()).filter((i) => i.status.startsWith('rejected'))
  return (
    <>
      <Nav current="/rejected" />
      <main className="mx-auto max-w-7xl px-4 py-6">
        <h1 className="text-2xl font-semibold">Rejected</h1>
        <p className="mb-4 mt-1 text-slate-700">Copies of invoices we already have (never paid twice), and invoices a reviewer rejected.</p>
        <InvoiceTable items={items} empty="No invoices have been rejected." reasonLabel="Why" />
      </main>
    </>
  )
}
