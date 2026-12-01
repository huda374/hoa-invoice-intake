import Link from 'next/link'
import { signOut } from '../lib/web/actions'
import { currentUser, listInvoices } from '../lib/web/data'

export async function Nav({ current }: { current?: string }) {
  const [items, user] = await Promise.all([listInvoices(), currentUser()])
  const n = (f: (s: string) => boolean) => items.filter((i) => f(i.status)).length
  const tabs = [
    { href: '/ready', label: 'Ready to pay', count: n((s) => s.startsWith('ready')) },
    { href: '/held', label: 'Held', count: n((s) => s === 'held') },
    { href: '/rejected', label: 'Rejected', count: n((s) => s.startsWith('rejected')) },
  ]
  return (
    <header className="border-b border-slate-300 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-6">
          <Link href="/held" className="text-lg font-semibold">Vendor invoice review</Link>
          <nav aria-label="Invoice lists" className="flex gap-1">
            {tabs.map((t) => (
              <Link key={t.href} href={t.href} aria-current={current === t.href ? 'page' : undefined}
                className={`rounded px-3 py-1.5 text-base ${current === t.href ? 'bg-slate-900 text-white' : 'text-slate-800 hover:bg-slate-100'}`}>
                {t.label} <span className="ml-1 font-semibold">{t.count}</span>
              </Link>
            ))}
          </nav>
        </div>
        <div className="text-base">
          {user ? (
            <form action={signOut} className="flex items-center gap-3">
              <span>Signed in as <strong>{user.email}</strong></span>
              <button className="rounded border border-slate-400 px-3 py-1.5 hover:bg-slate-100">Log out</button>
            </form>
          ) : (
            <Link href="/login" className="rounded border border-slate-400 px-3 py-1.5 hover:bg-slate-100">Log in</Link>
          )}
        </div>
      </div>
    </header>
  )
}
