# AI use

## Tools used, and for what

| Tool | Used for |
|---|---|
| Claude Code (Claude Sonnet 5.5), in the terminal | Planning, reading the data and PDFs, writing the schema, ingestion, extraction, rules, tests, the web app and the docs. Worked in phases, stopping at a checkpoint after each one for the user to review. |
| Claude (chat, claude.ai) | My second reviewer. I pasted Claude Code's plans and checkpoint reports into a separate chat and used it to question them, spot gaps and explain things I didn't follow. It also helped me draft this file, the "Why" lines in my corrections log, my Task 4 plan and my video script. I edited all of these and decided what stayed. |
| Anthropic API, `claude-opus-5-5` | **Inside the product:** reads each invoice PDF into a strict JSON schema. It only reads. It never decides. |
| Supabase (via its MCP tools and the supabase-js client) | Database, storage, auth. Applying migrations and checking row counts and policies. |
| Vercel (CLI) | Deploying the app and setting environment variables. |
| Playwright (browser automation) | Opening the live site to check pages, log in and release one invoice (the test record was removed afterwards). |
| context7 and the vendor docs tools | Looking up current Next.js 16 and Supabase SSR conventions. |
| Skills | claude-api skill, used by Claude Code when writing the Anthropic API call. I installed frontend-design but it wasn't used; the design followed my kickoff prompt. |

The live app does not call any LLM. It only shows results stored by the pipeline.

## How I worked with the AI
I gave Claude Code one kickoff prompt (docs/kickoff-prompt.md) that split the work into phases with a stop after each one.
Before the engine existed, I made my own decision for all 13 invoices in a spreadsheet (data/my_expected_decisions.csv). Claude Code was told not to open it until the engine and tests were done. Then we compared.
I made my answer key in a Google Sheet before the build started, but only committed it to git later, so the commit date is after the engine. The Google Sheet's version history shows when I made it.
Every time I corrected or overruled Claude Code, it logged it in docs/ai-corrections-log.md. I drafted the 'Why' for each entry with help from Claude chat, then edited them so they reflect my own reasoning.
Raw data files were protected with a deny rule, so Claude's edit tool couldn't change them. It also couldn't read .env, so it never saw my keys.

## What the AI was and was not trusted with

- The AI **reads** invoices. The ten rules and the decision are plain TypeScript with unit tests.
- Everything the AI returns is validated against a schema. Its dates and amounts come back as printed text and our code converts them. Its invoice number, total and dates are compared with the PDF's own text layer by plain code.
- The AI was told the document is untrusted. Text on an invoice can add a hold but can never approve anything (tested).
- The AI did not see `data/my_expected_decisions.csv` until the engine and tests were finished. Every disagreement with it was explained and decided by the user (see the last section).

## What I checked

- Reviewed the Phase 0 data audit and architecture before any code was written.
- Checked all 13 extractions against the PDFs: vendor, invoice number, dates, work order, bill-to, line items, total, notes.
- Looked at the actual tables in Supabase (NULLs for missing limits and dates, 13 vendors after merges, work order completion dates).
- Compared the engine's 13 decisions against my own answer key and resolved every disagreement.
- Used the live app myself, logged out and logged in, including releasing/rejecting a held invoice.
- Had a fresh agent rebuild the pipeline from an empty Supabase project (migrations, ingest twice, extract, decide, tests) to check it runs from scratch.
- Reviewed git history and secret scans before making the repo public.

## Where I rejected or corrected AI (main ones)

Full list with reasons in `docs/ai-corrections-log.md`.

1. The cross-check was passing when it hadn't checked anything. Claude Code reported all 13 extractions confirmed, none disagreed. I asked what happens when the regex finds nothing. It turned out that if both the model and the regex found nothing, that counted as agreement, and the invoice date could "match" a work date by accident. A check that passes when there's nothing to check isn't a check. Now a field only counts as confirmed when both sides actually found it and it's the same; otherwise confidence drops and the invoice is held. Tests cover each case.
2. Rule 5 ignored who approved the work order. Claude Code's first version only checked invoice total ≤ work order approved amount. The brief says a board-approved work order can go over the manager limit, which tells me a manager-approved one can't. If the approval itself wasn't valid, comparing against it means nothing. I added: manager-approved over the association's limit fails, and manager-approved with an unknown limit is "unknown", so it's held. No work order in this data hits that case, but it's in the code and tested. It's documented as my assumption.
3. "Failed" and "unknown" were being mixed together. When an invoice has no work order (inv_03), rules 2–5 can't be checked at all. The AI was going to count them as failed. I changed it so they're "unknown – not evaluated: no matched work order", and later split the output into separate failed_rules and unknown_rules columns. Both still hold the invoice, but a reviewer needs to know what was checked and what couldn't be.
4. Insurance date when two dates exist. Rule 7 is about whether the vendor was insured on the day of the work. If the invoice and the work order give different dates, the AI would have picked one. I made it check both and fail if either fails, and log the mismatch.
5. Approval no longer trusts a saved value. At first, the decision step trusted a "confidence" value saved earlier in the database. Anyone who edited that value could get an invoice approved. Now the decision step re-checks the PDF text itself every time, so approval is based on the invoice, not on a stored number.


## Where the engine caught mistakes in my answer key
Found when the engine's output was compared with `data/my_expected_decisions.csv`. All 13 final decisions matched. In these three the engine's reasons were right and the answer key's were wrong. I fixed my answer key afterwards (commit 8b81de6). Both versions are in the git history.

- **inv_02**
  - What I had: hold because the invoice asks to change bank details, and "no approval limit defined".
  - What was actually right: hold for the bank-details change only. WO-1007 is manager-approved for $350 and its association (HL-04) has a $1,500 manager limit, so the limit is defined and not exceeded.
- **inv_08**
  - What I had: hold because the invoice has text that approves payment.
  - What was actually right: three reasons. Rule 2, wrong vendor (Green Line Landscape Co is not Greenline Landscaping, the vendor assigned to WO-1002). Rule 5, inv_11 already used up the work order's approved amount. Rule 10, the text on the invoice that approves payment.
- **inv_09**
  - What I had: reject because "approval limit exceeded and duplicate".
  - What was actually right: reject as a duplicate only (rule 8). inv_09 is a resent copy of inv_01; WO-1004 is board-approved, so being above the $5,000 manager limit is not a failure.

## What I didn't use
I installed a Ralph loop plugin but didn't need it: tests were green at each checkpoint, and I didn't want an unattended loop changing code near the business rules.

