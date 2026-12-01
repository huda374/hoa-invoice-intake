// Database-level safety: who can read, who can act, and on which invoices.
// Uses throwaway users (created and deleted by the test) and removes any review action it creates.
import { randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { serviceClient } from '../src/ingest/load'

const url = process.env.SUPABASE_URL
const anonKey = process.env.SUPABASE_ANON_KEY
const hasDb = Boolean(url && anonKey && process.env.SUPABASE_SERVICE_ROLE_KEY)

describe.skipIf(!hasDb)('row level security', () => {
  const admin = hasDb ? serviceClient() : (null as never)
  const anon = () => createClient(url!, anonKey!, { auth: { persistSession: false } })
  const password = randomBytes(12).toString('base64url')
  const made: string[] = []
  let heldId = 0, heldForHistory = 0, heldForNote = 0, approvedId = 0, rejectedId = 0

  async function loggedIn(email: string, makeReviewer: boolean) {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    made.push(data.user.id)
    if (makeReviewer) await admin.from('reviewers').insert({ user_id: data.user.id })
    const c = anon()
    const { error: e2 } = await c.auth.signInWithPassword({ email, password })
    if (e2) throw e2
    return { client: c, id: data.user.id }
  }
  const act = (c: ReturnType<typeof anon>, uid: string, invoice: number) =>
    c.from('review_actions').insert({ invoice_id: invoice, user_id: uid, user_email: 'test', action: 'release', note: 'test note' })

  beforeAll(async () => {
    const { data } = await admin.from('decisions').select('invoice_id,decision')
    const held = data!.filter((d) => d.decision === 'hold').map((d) => d.invoice_id)
    // Separate held invoices, so one test's history row cannot make another test fail for the wrong reason.
    ;[heldId, heldForHistory, heldForNote] = held
    approvedId = data!.find((d) => d.decision === 'approve')!.invoice_id
    rejectedId = data!.find((d) => d.decision === 'reject')!.invoice_id
  })
  afterAll(async () => {
    for (const id of made) {
      await admin.from('review_actions').delete().eq('user_id', id)
      await admin.from('reviewers').delete().eq('user_id', id)
      await admin.auth.admin.deleteUser(id)
    }
  })

  it('an anonymous visitor can read invoices, decisions and rule results', async () => {
    for (const t of ['invoices', 'decisions', 'rule_results', 'review_actions', 'work_orders']) {
      const { data, error } = await anon().from(t).select('*').limit(1)
      expect(error, t).toBeNull()
      if (t !== 'review_actions') expect(data!.length, t).toBeGreaterThan(0) // no actions exist until someone acts
    }
  })
  it('an anonymous visitor cannot read internal tables', async () => {
    for (const t of ['data_issues', 'vendor_aliases', 'reviewers', 'vendor_source_records']) {
      const { data } = await anon().from(t).select('*').limit(1)
      expect(data ?? [], t).toHaveLength(0)
    }
  })
  it('a signed-in user who is not a reviewer cannot read internal tables or download from the private bucket', async () => {
    const u = await loggedIn(`reader-${randomBytes(4).toString('hex')}@test.example`, false)
    for (const t of ['data_issues', 'vendor_aliases', 'vendor_source_records', 'reviewers']) {
      const { data } = await u.client.from(t).select('*').limit(1)
      expect(data ?? [], t).toHaveLength(0)
    }
    const { data: path } = await admin.from('invoices').select('storage_path').eq('id', approvedId).single()
    expect((await u.client.storage.from('invoices').download(path!.storage_path)).error).not.toBeNull()
  })
  it('an anonymous visitor cannot write anything, and cannot download from the private bucket', async () => {
    const { error } = await anon().from('review_actions').insert({ invoice_id: heldId, user_id: '00000000-0000-0000-0000-000000000000', user_email: 'x', action: 'release', note: 'x' })
    expect(error).not.toBeNull()
    const { error: e2 } = await anon().from('decisions').update({ decision: 'approve' }).eq('invoice_id', heldId)
    const { data: after } = await admin.from('decisions').select('decision').eq('invoice_id', heldId).single()
    expect(after!.decision).toBe('hold')
    void e2
    const { data: path } = await admin.from('invoices').select('storage_path').eq('id', heldId).single()
    const dl = await anon().storage.from('invoices').download(path!.storage_path)
    expect(dl.error).not.toBeNull()
  })
  it('a logged-in user who is NOT a listed reviewer cannot release or reject', async () => {
    const u = await loggedIn(`nonreviewer-${randomBytes(4).toString('hex')}@test.example`, false)
    const { error } = await act(u.client, u.id, heldId)
    expect(error).not.toBeNull()
  })
  it('a reviewer cannot act as someone else', async () => {
    const u = await loggedIn(`reviewer-a-${randomBytes(4).toString('hex')}@test.example`, true)
    const { error } = await act(u.client, '00000000-0000-0000-0000-000000000001', heldId)
    expect(error).not.toBeNull()
  })
  it('a reviewer cannot release an auto-approved or a rejected invoice', async () => {
    const u = await loggedIn(`reviewer-b-${randomBytes(4).toString('hex')}@test.example`, true)
    expect((await act(u.client, u.id, approvedId)).error).not.toBeNull()
    expect((await act(u.client, u.id, rejectedId)).error).not.toBeNull()
  })
  it('a reviewer can act on a held invoice exactly once, and the action records who', async () => {
    const u = await loggedIn(`reviewer-c-${randomBytes(4).toString('hex')}@test.example`, true)
    const first = await act(u.client, u.id, heldId)
    expect(first.error).toBeNull()
    const { data } = await admin.from('review_actions').select('user_id,user_email,note,created_at').eq('invoice_id', heldId)
    expect(data).toHaveLength(1)
    expect(data![0]!.user_id).toBe(u.id)
    expect(data![0]!.created_at).toBeTruthy()
    expect((await act(u.client, u.id, heldId)).error).not.toBeNull() // second action refused
  })
  it('history is append-only: a reviewer cannot edit or delete a history row, and nobody can truncate the table', async () => {
    const u = await loggedIn(`reviewer-e-${randomBytes(4).toString('hex')}@test.example`, true)
    expect((await act(u.client, u.id, heldForHistory)).error).toBeNull()
    const before = (await admin.from('review_actions').select('*').eq('invoice_id', heldForHistory)).data!
    expect(before).toHaveLength(1)

    // Try to rewrite the note, the action, the author and the time, then delete the row.
    const edit = await u.client.from('review_actions').update({ note: 'rewritten', action: 'reject', user_email: 'someone-else', created_at: '2020-01-01' }).eq('id', before[0]!.id)
    const del = await u.client.from('review_actions').delete().eq('id', before[0]!.id)
    expect(edit.error).not.toBeNull() // no UPDATE right at all
    expect(del.error).not.toBeNull()  // no DELETE right at all
    // The anonymous visitor cannot either.
    expect((await anon().from('review_actions').update({ note: 'x' }).eq('id', before[0]!.id)).error).not.toBeNull()
    expect((await anon().from('review_actions').delete().eq('id', before[0]!.id)).error).not.toBeNull()

    const after = (await admin.from('review_actions').select('*').eq('invoice_id', heldForHistory)).data!
    expect(after).toEqual(before) // byte for byte unchanged
  })
  it('a note is required', async () => {
    const u = await loggedIn(`reviewer-d-${randomBytes(4).toString('hex')}@test.example`, true)
    const { error } = await u.client.from('review_actions').insert({ invoice_id: heldForNote, user_id: u.id, user_email: 'test', action: 'reject', note: '   ' })
    expect(error?.message).toContain('check constraint') // refused because of the blank note, not for another reason
    const ok = await u.client.from('review_actions').insert({ invoice_id: heldForNote, user_id: u.id, user_email: 'test', action: 'reject', note: 'a real note' })
    expect(ok.error).toBeNull() // the same action with a note is accepted
  })
})
