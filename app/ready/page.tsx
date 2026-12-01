import { InvoiceTable } from '../../components/InvoiceTable'
import { Nav } from '../../components/Nav'
import { listInvoices } from '../../lib/web/data'

export const dynamic = 'force-dynamic'

export default async function Ready() {
  const items = (await listInvoices()).filter((i) => i.status.startsWith('ready'))
  return (
    <>
      <Nav current="/ready" />
      <main className="mx-auto max-w-7xl px-4 py-6">
        <h1 className="text-2xl font-semibold">Ready to pay</h1>
        <p className="mb-4 mt-1 text-slate-700">Every check passed, or a person reviewed a held invoice and released it. Open an invoice to see the original PDF and the checks.</p>
        <InvoiceTable items={items} empty="Nothing is ready to pay yet." />
      </main>
    </>
  )
}
