# Decision log: initial build (2026-12-01)

What was built, and why each technical choice was made. Written at the end of the build.

## What was built
A pipeline (`ingest` → `extract` → `decide`) and a review app for Option B. 13 invoices in, 5 approved, 7 held, 1 rejected. 14 Postgres tables with row level security, 7 SQL migrations, about 146 tests, a live Vercel app, a reviewer login.

## Process
Five phases with a stop after each: audit and plan, schema and ingestion, extraction, rules and tests, the app, then documentation. The user reviewed each checkpoint and corrected several decisions. Each correction is in `docs/ai-corrections-log.md`.

## Choices and the reason for each

**The AI reads; code decides.** The brief's own scoring rewards "rules enforced in code" and "untrusted text treated as data". A model can be wrong, unsure or tricked by text on an invoice. Ten pure functions with unit tests cannot be. So the model only fills in a form.

**Unknown is a failure.** Every rule returns `true`, `false` or `'unknown'`, and `unknown` blocks approval. The cost of a wrongly held invoice is a person reads it. The cost of a wrongly approved invoice is money out the door. The system is built around that gap. `failed_rules` and `unknown_rules` are kept separate so a manager can tell "we checked and it is wrong" from "we could not check".

**Integer cents, NULL for missing.** Floats lose cents. A missing approval limit means unknown, not zero (everything blocked) and not unlimited (everything allowed). The database allows NULL only where the data can be missing.

**Idempotent ingestion by upsert on natural keys.** Running it twice must not change anything. A test proves it against the database. PDFs are keyed by sha256, which also makes the identical-file duplicate check exact.

**Vendor merge by phone AND email.** Name similarity is how fraud and mistakes happen: Greenline Landscaping and Green Line Landscape Co are different companies. Same phone and same email is strong evidence of one company. The raw rows are kept (`vendor_source_records`) so a merge can always be audited.

**Model: `claude-opus-5-5`, one structured call per PDF.** Chosen for extraction accuracy because the volume is tiny (13 invoices), so cost is not a concern. The PDF goes in as a document, the output is a JSON schema validated by Zod. Dates and money come back as printed text, and our code converts them. That keeps the model from doing arithmetic or silently "fixing" an invoice.

**Wire format with empty strings.** The API limits how many nullable fields a schema may have, so "not printed" is an empty string on the wire. Zod turns it into NULL at the boundary. The first two schema versions were rejected by the API before any model output (a bug in my request, now recorded and separated from model failures).

**Independent cross-check from the PDF text layer.** Invoice number, total and dates are also read by regular expressions, with no AI. A field is confirmed only if both found it and they agree. Finding nothing is not agreement. This covers the most dangerous AI errors (a wrong total). It does not cover vendor, work order or bill-to, which rely on the AI and are then matched against the work order. That limit is stated in the README.

**Failure types are kept apart.** AI service down (`api_unavailable`, not retried), our request rejected (`request_failed`, a bug, not retried), bad model response (`schema_failed`, one retry). Each gives its own hold reason. The pipeline always finishes and holds; it never crashes and never approves.

**Cache by file hash and prompt version.** Reruns and the app never call the model. Changing the prompt or schema means bumping `PROMPT_VERSION`.

**Rules engine order.** Invoices are processed in a fixed order (invoice date, resent notices last, file name) so which copy is the original, and who uses a work order's approved money first, never depends on database row order.

**Rule 9 and rule 10 use two layers.** Rule 9 fires on the AI's flag OR payment words found by code in the PDF text OR printed bank details. Rule 10 only ever adds a hold. Both phrase lists are heuristics and the README says so.

**Row level security on every table; public read, narrow write.** The user wanted anyone to see the app and only a logged-in reviewer to act. Visitors get read-only access to the tables the app shows. A reviewer can only insert a history row, if listed in `reviewers`, on a held invoice, once, with a note, and the database enforces it. This is stronger than checking in app code, and survives a bug in the app or a public sign-up. Table-level update, delete and truncate rights were also removed.

**Reads with the anon key, signed links with the service role.** The app reads under row level security from server code only, so the browser never receives a key. The one use of the service role key is a one-hour signed link to a PDF. The bucket stays private.

**Next.js App Router, server actions, no browser Supabase client.** Login and release run on the server, so no key needs to reach the browser at all. Plain forms keep the UI simple and accessible.

**Plain-language UI.** A manager sees "The invoice's own math doesn't add up" and, underneath, the engine's specific detail. White page, one dark blue, colour only for status. Every held invoice shows its reason at the top.

**Tests run one file at a time.** Several test files use the live database. Running them in parallel caused an intermittent failure when one file's temporary row appeared in another's count. They now run serially.

## What was deliberately not done
- No payment integration. "Ready to pay" is a list.
- No second model reading each invoice, no scanned-PDF handling, no multi-page handling. 13 text PDFs did not need them, and untested features would be claims without evidence.
- No server-side refusal fallback for the model. A refusal becomes a held invoice.

## Known weak spots (also in the README)
Cross-check scope, phrase-list heuristics, vendor address not compared, running total ignores later human releases, the service role can delete audit rows, small data pack.
