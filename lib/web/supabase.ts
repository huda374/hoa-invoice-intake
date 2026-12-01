// Server-side Supabase client for the app. Uses the public anon key plus the visitor's own login cookie,
// so every query runs under row level security as the anonymous visitor or as the logged-in reviewer.
// No key is ever sent to the browser: all of this runs on the server.
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export async function supabaseServer() {
  const store = await cookies()
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY must be set')
  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        // Server components cannot set cookies; proxy.ts refreshes the session and server actions can set them.
        try { list.forEach(({ name, value, options }) => store.set(name, value, options)) } catch { /* ignored */ }
      },
    },
  })
}
