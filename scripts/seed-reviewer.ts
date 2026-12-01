// Creates (or updates) the one reviewer account and lists it in the `reviewers` table.
// The password is NEVER in the repo. Pass REVIEWER_PASSWORD, or leave it out and one is generated and printed once.
import 'dotenv/config'
import { randomBytes } from 'node:crypto'
import { serviceClient } from '../src/ingest/load'

const email = (process.env.REVIEWER_EMAIL ?? 'reviewer@hoa-invoices.example').toLowerCase()
const given = process.env.REVIEWER_PASSWORD
const password = given ?? randomBytes(15).toString('base64url')

const db = serviceClient()
const { data: list, error: listError } = await db.auth.admin.listUsers({ page: 1, perPage: 200 })
if (listError) throw listError
let user = list.users.find((u) => u.email?.toLowerCase() === email)

if (!user) {
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  user = data.user
  console.log(`Created reviewer ${email}`)
} else if (given) {
  const { error } = await db.auth.admin.updateUserById(user.id, { password })
  if (error) throw error
  console.log(`Updated the password for ${email}`)
} else {
  console.log(`Reviewer ${email} already exists (password unchanged)`)
}

const { error } = await db.from('reviewers').upsert({ user_id: user.id }, { onConflict: 'user_id' })
if (error) throw error
console.log(`Listed ${email} as a reviewer`)
if (!given && user && !list.users.find((u) => u.id === user!.id)) console.log(`Generated password (shown once, not stored anywhere): ${password}`)
