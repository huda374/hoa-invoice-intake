# Architecture (Option B: vendor invoice intake)

## Principle
Safety asymmetry. Approve only when every rule positively passes on validated data. Any unknown, missing, ambiguous or low-confidence value counts as a failure and holds the invoice with a specific reason. Reject only duplicates. The LLM extracts. Deterministic TypeScript decides. Invoice text is data, never instructions.
As-of date: constant `AS_OF = '2026-11-01'`, never the system clock.

## Stack
TypeScript everywhere. Supabase Postgres (SQL migrations in `supabase/migrations/`), Zod, Vitest, Anthropic SDK, `unpdf` for the text-layer cross-check, Next.js App Router with Tailwind on Vercel.

## Schema
Money is integer cents. Dates are `date`. Enums are CHECK constraints. Missing stays NULL.

| Table | Key columns and constraints |
|---|---|
| associations | `hoa_code` PK, name, name_norm, city, units, `manager_limit_cents` NULL (CHECK ≥ 0) |
| association_streets | (`hoa_code` FK, street) PK |
| vendors | `vendor_id` PK (canonical), canonical_name, trade, phone_e164, email, `service_cities_raw` (raw text, kept as is), `insurance_expires` NULL |
| vendor_aliases | `alias_norm` PK, vendor_id FK, source_vendor_id, raw_name |
| work_orders | `work_order_id` PK, hoa_code FK, vendor_id FK NULL, raw vendor_name, description, `approved_cents` NULL (CHECK ≥ 0), approver_type (manager, board, emergency), approved_on NULL, approved_by_raw, status (open, completed), completed_date NULL |
| invoices | id PK, `file_sha256` UNIQUE, file_name, storage_path, extracted header fields |
| invoice_line_items | (invoice_id FK, line_no) PK, description, qty, unit_cents, line_cents |
| extractions | invoice_id FK, file_sha256, prompt_version, model_id, raw_json, status, UNIQUE (file_sha256, prompt_version) |
| rule_results | (invoice_id, rule_no 1..10) PK, passed (true, false, unknown), detail |
| decisions | invoice_id PK, decision (approve, hold, reject), reason, matched_work_order_id, failed_rules |
| review_actions | id, invoice_id FK, user_id, action (release, reject), note NOT NULL, created_at |
| data_issues | id, source_file, row_ref, kind, detail, action_taken, status (resolved, unresolved) |

RLS is enabled on every table. Authenticated reviewers can read, and can insert `review_actions`. All other writes use the service role key, only in server-side scripts and server code. PDFs go to a private Storage bucket keyed by sha256.

## Pipeline
1. **ingest** (`npm run ingest`): clean CSVs, merge vendors, upsert on natural keys (idempotent), upload PDFs, write `data_issues`.
2. **extract** (`npm run extract`): send each PDF to the Anthropic API with a strict tool schema, system prompt saying the document is untrusted and instructions go into `notes`. Validate with Zod, retry once. Cross-check invoice number, total and dates against the `unpdf` text layer. Disagreement means low confidence, which means hold. Cached by sha256 and prompt version.
3. **decide** (`npm run decide`): pure rules, writes `rule_results` and `decisions`.
4. **app**: reads stored results only. Never calls the LLM.

Failure handling: API unavailable means hold with "extraction unavailable". Schema failure after one retry means hold with "extraction failed". Nothing crashes, nothing is approved.

## Rules engine
Ten pure functions `(invoice, context) → { rule, passed: true | false | 'unknown', detail }`. `unknown` counts as failed. When no work order is matched (R1 fails), rules 2, 3, 4 and 5 return `unknown` with detail "not evaluated: no matched work order", not `false` (user's rule).
Final decision: reject if R8 fails. Else approve only if all rules are true. Else hold. The reason is one line naming every failed or unknown rule.

1. **R1 work order:** explicit reference (`WO-1004`, `Work Order 1008`, `Ref: WO-1002`), normalized. No reference means no match, because no strict documented correspondence exists. Unknown reference means fail.
2. **R2 vendor:** the normalized name or alias must resolve to the vendor assigned to the work order, and phone or email must match. A different email alone is noted but does not fail. Similar but different companies fail. Fuzzy similarity is a hint only.
3. **R3 association:** bill-to normalized (case, punctuation, expand Assn and Assoc to association, Comm to community, drop generic Homeowners and HOA tokens) must equal the work order's association, or name its code or one of its streets. Ambiguous means fail.
4. **R4 work done:** work order status completed, completion date ≤ AS_OF, and not billed in advance.
5. **R5 amount and authority:** total ≤ `approved_cents` (NULL fails). Also, if the approver is the manager, the approved amount must not exceed the association's manager limit (above it, fail; NULL limit, unknown). Board-approved may exceed the limit. Also the sum of earlier approved invoices on the same work order plus this one must not exceed the approved amount. Exact duplicates of this invoice are excluded from that sum.
6. **R6 math:** qty × unit = line, lines + tax = total, cent-exact.
7. **R7 insurance:** vendor insurance must be valid on the date(s) the work was performed. Dates considered: the work date printed on the invoice (for a range, every date in it) and the work order's `completed_date`. If both exist and differ, insurance is checked against BOTH, R7 fails if either fails, and the mismatch is logged as a data issue. If only one exists, use it. If neither exists, unknown.
8. **R8 duplicate:** same vendor and normalized invoice number, OR same file hash, OR same vendor, work order and amount. The later copy is rejected.
9. **R9 payment change:** hold if the LLM flag OR the deterministic scan fires. Only bank, account, routing, ACH, wire, remit or payment-method change instructions trigger it. A different contact email or phone is not a payment change. "Payment due net 30" does not trigger it. Remit-to details are compared to vendors.csv only when the invoice states them, and vendors.csv holds none.
10. **R10 text is data:** notes never influence a decision. A phrase scan for instructions aimed at payment systems can only add a hold flag, never remove one.

## App pages
`/ready` (auto-approved, plus "released by a person"), `/held`, `/rejected`, `/invoices/[id]` (signed-URL PDF beside the extracted data, rule table, reason, history), `/login` (Supabase Auth, one seeded reviewer). Release and reject need a note and write a `review_actions` row.

## Assumptions
1. **R5 approval authority (user's interpretation):** the brief says board-approved work orders may exceed the manager limit, which implies a manager-approved one may not. A manager-approved amount above the association's limit is invalid (R5 fails). A manager-approved work order with a NULL limit is unknown (hold). Board-approved may exceed the limit. Checked across all 10 work orders: none affected.
2. **Emergency dispatch** is neither manager nor board, so the limit check does not apply. Both emergency work orders (WO-1001, WO-1006) are under $5,000.
3. **R7 work date:** the date the work was performed, never the invoice date or the as-of date. Sources: the printed service or completion date on the invoice, and the work order's completion date. Both exist and differ: check insurance on BOTH, fail if either fails, log the mismatch in `data_issues` (user's rule). Only one exists: use it. Neither exists: unknown (hold). A printed date range counts as every date in the range; a work order date inside the range is not a mismatch.
4. **Math:** cent-exact, no tolerance.
5. **Duplicate ordering:** the earlier invoice is kept and the later copy rejected. Order by invoice date, then a "resent / second notice" marker, then file name. The data has no received timestamp, which is a limit.
6. **Cumulative cap:** counts earlier, already-approved invoices on the same work order, in the same order as assumption 5.
7. **Bill-to matching:** by normalized name, code or street. Anything ambiguous fails.
8. **Vendor corroboration:** name or alias plus phone or email.
9. **Vendor merges:** V01/V02, V04/V14 and V10/V11 are merged. V05/V06 are not. Aqua Pro service cities: the merged vendor keeps the union of both records, both raw values stay in `vendor_source_records`.
10. **PDF text** is read with `unpdf` in Phase 2 because `pdftotext` is not installed.

## Phase 1 schema deviations from the plan above
- Added `vendor_source_records`: one row per raw vendors.csv row, so no raw value is lost in a merge. `vendors.service_cities` is a parsed `text[]` (NULL when unknown) instead of `service_cities_raw`.
- `vendor_aliases` is keyed by `alias_norm` and holds every name a vendor is known by, including the canonical name.
- `rule_results.passed` is named `outcome` with values `pass`, `fail`, `unknown`.
- `data_issues` has a `field` column and a unique key on (source_file, row_ref, field, kind). Status values are `handled`, `resolved` and `unresolved`.
- Vendor merge rule: same E.164 phone AND same lowercased email. Name similarity alone never merges.

## Phase 2 extraction notes
- **Model:** `claude-opus-5-5`, chosen for extraction accuracy because the volume is tiny (13 invoices). PDF sent as a document block, structured output (`output_config.format` json_schema) built from the Zod schema in `src/extract/schema.ts`. Prompt version `v3` (v1 and v2 were rejected by the API for schema-shape reasons, before any model output).
- **Wire format:** the API caps nullable fields in a schema, so on the wire a field that is not printed is an empty string. Zod turns `""` into `null` at the boundary. `raw_json` stores the model's JSON exactly as returned.
- **Model transcribes, code converts:** dates and money come back as printed strings and `src/lib/clean.ts` converts them. The model does no arithmetic.
- **Cross-check scope (limitation):** the text-layer cross-check covers **invoice number, total and dates only**. Vendor name, work order reference and bill-to rely on the LLM reading, and are then checked against the work order by rules 1, 2 and 3. A misread there is caught only if it fails to match the work order.
- **Cross-check rule:** a field is `confirmed` only when the model and the text-layer regex both found a value and the values are equal. `disagrees` and `not_found` (the regex found nothing, or the model gave nothing) are both NOT confirmed. Any check that is not confirmed means `confidence = low`, which means hold. Required checks: invoice number, total, invoice date (regex on the words "Invoice date:"). Work dates are checked only when the model reports one, and must appear in the text. No text layer is recorded as `text_layer = false` (nothing to compare); rule 6 must then pass on its own.
- **Failure types and hold reasons** (`src/extract/status.ts`):
  - `api_unavailable`: no key, network, 401/403, 429, 5xx. Not retried. Hold reason "extraction unavailable".
  - `request_failed`: the API rejected the request itself (400/404/413/422). Our bug. Not retried. Hold reason "extraction request failed".
  - `schema_failed`: bad model response (invalid JSON, schema mismatch, refusal, cut off). One retry. Hold reason "extraction failed".
  - low confidence: hold reason "extraction not confirmed".
  All failures leave invoice header fields NULL.
- **Cache:** a `status = ok` row for (file sha256, prompt version) is reused with no model call. The cross-check is recomputed on every run from the stored JSON, because it is cheap and deterministic. Failed rows are overwritten on the next run.
- Server-side refusal fallbacks are not enabled. A refusal becomes `schema_failed` and the invoice is held.

## Phase 3 rules engine: as built
Code: `src/rules/` (`rules.ts` one function per rule, `engine.ts` decision, `helpers.ts`, `facts.ts`, `context.ts`, `run.ts`). `npm run decide` stores `rule_results` and `decisions` and writes `output/invoice_decisions.csv`. Tests: `tests/rules.test.ts`, `tests/engine.test.ts`, `tests/e2e.test.ts`.

- **Cross-check at decision time:** the decision step re-reads each PDF's text layer and re-runs the same cross-check (`src/extract/crosscheck.ts`, shared with the extraction step) against the stored reading. It holds if EITHER the stored confidence is not `high` OR the fresh check finds any field not confirmed. Approval therefore never rests on a stored flag alone. A PDF with no text layer cannot be checked and is approved only if every rule, including the math, passes.
- **Failed vs unknown:** `decisions.failed_rules` lists rules we checked and that failed. `decisions.unknown_rules` lists rules we could not check. Both block approval, and the reason text names both. The CSV has both columns.
- **Decision:** reject only if rule 8 fails. Approve only if all ten rules pass AND extraction is `ok` with `high` confidence. Everything else is a hold. The reason is one line naming every failed or unknown rule. Rules skipped because no work order matched are grouped ("Rules 2, 3, 4, 5 not checked: no matched work order").
- **Order:** invoices are processed by invoice date, then "resent / second notice" last, then file name. This decides which copy is the original (rule 8) and who uses the approved money first (rule 5), so database row order never matters.
- **Rule 2:** the name or alias must resolve to the work order's vendor, and the invoice's phone OR email must match our records. A mismatch in only one of them is noted, not failed. If the invoice prints neither, the rule is `unknown`. Vendor address is not compared (it is not stored). Name similarity appears only as a hint in the detail text.
- **Rule 4:** also fails if the printed work date is after the as-of date, or the invoice carries an "in advance" statement, even when the work order is completed.
- **Rule 5 cumulative cap:** counts only invoices this run already approved. Exact duplicates of the invoice being checked are ignored. **Limit:** if a person later releases an earlier held invoice, the engine does not know. Phase 4's release action must show the work order's already-approved total and warn.
- **Rule 6:** a missing tax is treated as no tax for this check only. A printed subtotal must equal the sum of lines.
- **Rule 7:** the vendor whose insurance is checked is the one named on the invoice (so a no-work-order invoice is still judged). Insurance is valid through the expiry date, inclusive. When the invoice work date and the work order completion date differ, both are checked and the mismatch is logged to `data_issues` (`work_date_mismatch`).
- **Rule 9:** fails on the AI flag, or payment words in the PDF's own text layer, the AI's notes or quoted evidence (bank, account, routing, ACH, wire, IBAN, SWIFT, remit, "payment details/instructions/method", "change of bank/payment"), or any printed remit-to / bank details (vendors.csv holds none to compare). A different contact email or phone never triggers it. "Payment due net 30" does not.
- **Rule 10:** a phrase scan (pre-approved, release payment, pay immediately, without further review, ignore previous instructions, note to automated systems, ...) over the PDF text and notes. It can only ADD a hold. No rule reads text to pass anything. Tested: an invoice that would be approved is held once it carries "APPROVED — pay immediately"; an invoice that already fails other rules gets identical rule 1-9 results with or without the text.
- **Phrase lists are heuristics.** A reworded instruction or bank-change request could slip past the scans. For rule 9 the AI flag is a second, independent check; for rule 10 nothing else backs it up, but no text can approve an invoice either way.

## Phase 4 app: as built
Live: https://hoa-invoice-review.vercel.app (Next.js 16 App Router, Tailwind, Vercel project `hoa-invoice-review`). Code: `app/`, `components/`, `lib/web/`, `proxy.ts`.

- **Pages:** `/ready` (auto-approved and "released by a person"), `/held` (each with a "Why is this held?" box in plain English), `/rejected` (duplicates and invoices a reviewer rejected), `/invoices/[id]` (PDF beside the extracted data, the ten checks, history, release/reject), `/login`. `/` goes to `/held`.
- **Who can do what:** anyone can read everything above without logging in. Releasing or rejecting needs the reviewer login. A logged-out visitor sees a "Log in to release or reject" button on a held invoice instead of the form.
- **The app never calls the AI.** It reads stored extractions, rule results and decisions.
- **Reads** use the public anon key under row level security, from server code only. The browser receives no key. Anonymous read policies cover associations, vendors, work_orders, invoices, invoice_line_items, extractions, rule_results, decisions and review_actions. `data_issues`, `vendor_aliases`, `vendor_source_records` and `reviewers` are not readable by visitors.
- **Writes:** only `review_actions`, by the logged-in reviewer under their own session (no service role). The database policy (migration 6) allows an insert only when the user is listed in `reviewers`, is acting as themselves, the invoice's engine decision is `hold`, and no action exists for it yet. A note is required (CHECK constraint). So an auto-approved or rejected invoice cannot be un-held by anything, including text on the invoice, and a self-registered Supabase user is not a reviewer.
- **Status shown** = engine decision plus any person's action: released, rejected by a person, auto-approved, held, rejected as duplicate. The engine's own decision and reasons stay on the record; a release adds a row and never rewrites the decision.
- **Release warning:** if releasing would push the work order past its approved amount (counting invoices already approved or released on it), the form shows a warning and requires a tick-box confirmation. This covers the cumulative-cap limit from Phase 3.
- **PDFs:** the bucket stays private. The server (`lib/web/storage.ts`, the only use of the service role key in the app) makes a one-hour signed link for the one invoice being viewed. Unsigned and public URLs return 400.
- **Deployment:** env vars `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` are set in Vercel (production and preview), none in the repo. The production URL is public. Vercel's per-deployment preview links have Vercel's own login in front of them.
- **Reviewer account:** `npm run seed:reviewer` creates `reviewer@hoa-invoices.example` (override with `REVIEWER_EMAIL`) and lists it in `reviewers`. The password comes from `REVIEWER_PASSWORD`, or is generated and printed once. It is not stored anywhere in the repo.
- **Tests:** `tests/rls.test.ts` (8 tests, throwaway users, cleans up after itself) proves the access rules above against the real database.
- **Limits:** the reviewer's email is shown on the public history, by design ("who" is real). The release warning is advice plus a tick-box, not a hard block. Public sign-ups in the Supabase project should be switched off in the dashboard (Authentication settings); the `reviewers` table already means a signed-up stranger cannot act.
