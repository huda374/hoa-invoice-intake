import Link from 'next/link'
import { signIn } from '../../lib/web/actions'

export const dynamic = 'force-dynamic'

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams
  return (
    <main className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-2xl font-semibold">Log in to release or reject</h1>
      <p className="mt-1 text-slate-700">Anyone can look at the invoices. You only need to log in to release or reject a held invoice, so the action is recorded under your name.</p>
      {error && <p role="alert" className="mt-4 rounded border border-red-400 bg-red-50 p-3 text-red-900">Wrong email or password.</p>}
      <form action={signIn} className="mt-6 space-y-4">
        <input type="hidden" name="next" value={next ?? '/held'} />
        <label className="block">
          <span className="font-medium">Email</span>
          <input name="email" type="email" required autoComplete="username" className="mt-1 w-full rounded border border-slate-400 bg-white px-3 py-2" />
        </label>
        <label className="block">
          <span className="font-medium">Password</span>
          <input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded border border-slate-400 bg-white px-3 py-2" />
        </label>
        <button className="rounded bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700">Log in</button>
      </form>
      <p className="mt-6"><Link className="text-blue-800 underline" href="/held">Back to the invoices</Link></p>
    </main>
  )
}
