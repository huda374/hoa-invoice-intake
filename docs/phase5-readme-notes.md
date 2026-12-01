# Notes to carry into the README (Phase 5)

## Known limitations (README limitations list)
- The text-layer cross-check covers invoice number, total and dates only. Vendor, work order reference and bill-to rely on the LLM reading and are then checked against the work order by rules 1-3.
- A PDF with no text layer cannot be cross-checked. It relies on the LLM reading plus the rule 6 math check. (All 13 PDFs in this data pack have a text layer.)

## Setup steps for the README (from Phase 4)
- Apply `supabase/migrations/` in order, then `npm run ingest`, `npm run extract`, `npm run decide`.
- `npm run seed:reviewer` (set `REVIEWER_PASSWORD`, or copy the one it prints). Do not commit the password.
- Vercel: set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` in the project; deploy; production URL must not have Vercel login in front of it.
- In Supabase, turn off public sign-ups (Authentication settings).

## More limitations (from Phase 4)
- The reviewer's email is public on the invoice history.
- The "would go over the approved amount" check on release is a warning with a tick-box, not a hard block.
- A person can release a held invoice that failed checks. The system records who and why, but cannot judge whether they were right.
