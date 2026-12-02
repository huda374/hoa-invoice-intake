# AI corrections log

Entries are the user's own corrections to AI output, in their words. This file feeds AI_USE.md.

## 2026-12-01: Phase 0 review (plan for data-audit.md and architecture.md)

### 1. Rule 5, approval authority
- **What the AI proposed:** Rule 5 as total ≤ work order approved amount only. The manager limit was not applied on top, and a NULL approved amount fails.
- **What the user changed:** "Rule 5 – approval authority (my interpretation, document it as an assumption in architecture.md): the brief says board-approved work orders may exceed the manager limit, which implies a manager-approved work order may NOT. So: if a work order's approver is the manager and its approved amount exceeds that association's manager limit, the approval is invalid → rule 5 fails. If the association's limit is NULL (SM-03, WB-05) and the approver is the manager, rule 5 is unknown → hold. Board-approved amounts may exceed the limit."
- **Why:** 
The brief says a board-approved work order can go over the manager limit, which tells me a manager-approved one can't. Claude was only checking the invoice against the work order amount, but if the work order itself was approved by someone who didn't have the authority, then that amount means nothing. I'd rather hold it than pay on an approval that was never valid.

### 2. Aqua Pro merge, service cities
- **What the AI proposed:** Merge V01 and V02 and take the union of their service cities.
- **What the user changed:** "do not take the union of service cities. Keep both raw values on record and log the conflict as unresolved (city isn't an Option B rule, so it doesn't affect decisions)."
- **Why:** 
At first I didn't want to combine the city lists because the two records didn't match on Lake Forest. When I looked again, the two records are clearly the same company (same phone, same email, same insurance date, just "Inc." added to the name), and the brief says the same company can show up under slightly different names. So I trust both records and combined the cities. It doesn't change any decision anyway, since cities aren't an Option B rule.

**Revised 2026-12-01:** on review I reversed this and kept the union. Why: 

### 3. List every failing rule per invoice
- **What the AI proposed:** A headline reason per invoice in the audit.
- **What the user changed:** "For every invoice, list ALL rules that fail or are unknown, not just the headline reason (e.g. check whether inv_02's generic "Homeowners Association" bill-to fails rule 3; list every failing rule for inv_03)."
- **Why:** 
The brief asks for every rule that failed, not just the main reason. Also, if a manager releases a held invoice after fixing one problem, they need to know if there were other problems too. Otherwise they'd fix one thing and pay an invoice that's still wrong.

### 4. Dependent rules when no work order is matched
- **What the AI proposed:** Rules 2-5 for inv_03 left as "unknown or fail" without a fixed convention.
- **What the user changed:** "When a rule can't be evaluated because an earlier rule found no work order (inv_03, rules 2-5), mark it 'unknown' with detail "not evaluated: no matched work order", not 'fail'."
- **Why:** 
If there's no work order, rules 2 to 5 can't be checked at all, because there's nothing to compare the vendor, association, status or amount against. Calling them "failed" would be misleading, since it makes it look like we checked and found a problem. "Unknown – not evaluated" is the honest answer, and it still holds the invoice.

### 5. Rule 7, invoice work date vs work order completion date
- **What the AI proposed:** Use the printed invoice work date, and fall back to the work order completion date only if there is none.
- **What the user changed:** "Rule 7: if both an invoice work date and the work order completion date exist and they differ, check insurance against BOTH and fail if either fails; log the mismatch as a data issue."
- **Why:** 
The rule is about whether the vendor was insured on the day the work was done. If the invoice and the work order give two different dates, I can't be sure which one is right. Checking both and failing if either one fails means we never pay an uninsured vendor just because we picked the convenient date. I also want the mismatch logged, because two different dates for the same job is a data problem someone should look at.
### 6. Cross-check logic was too lenient
- **What the AI proposed:** A text-layer cross-check with these problems: when both the model and the regex found nothing for the invoice number, that counted as agreement; the invoice date was only checked for membership in the set of all dates in the text, so it could match a work date; "not found" counted as a mismatch on some fields but not others; and the regex results were not stored, so they could not be shown.
- **What the user changed:** "show me, per invoice, the value the text-layer regex actually found for invoice number, total and dates. If the regex finds nothing for a field, that must count as "not confirmed" and lower confidence, not as agreement. Confirm how it works now and fix it if needed."
- **Why:** 
"None disagreed" only means something if the check actually found values to compare. When I asked what happened when the regex found nothing, it turned out a blank on both sides counted as a match. A check that passes when there's nothing to check isn't a check. Now a field only counts as confirmed when both sides actually found it and it's the same.
### 7. Split failed and unknown rules in the output
- **What the AI proposed:** One `failed_rules` column that listed every rule that was not a pass, so a rule that could not be checked (unknown) showed up the same as a rule that failed. For inv_03 that listed `1 2 3 4 5 7`.
- **What the user changed:** "Split the column - yes, split it into failed_rules and unknown_rules. Failed means we checked and it failed, unknown means we couldn't check it. That's the same thing I said in correction 4, so the output should show it clearly. Keep the reason text naming both."
- **Why:** 
Failed and unknown aren't the same thing. Failed means we checked and found a problem. Unknown means we couldn't even check, like when there's no work order to compare against. If I put them in one column, someone reading it would think we checked rules that we never actually could. Both still hold the invoice, but the reviewer needs to know which is which.

### 8. Label wording and colour palette
- **What the AI proposed:** The status label "Released by a person", and a neutral grey/slate palette with blue accents.
- **What the user changed:** "when payment is released it shows "released by a person" it should instead say "Released by reviewer" with everything else the same. as for the color pallete of the app i want the background color to be #FFFFFF with contrasting color of #1F326C."
- **Why:** 
I wanted it to match the HOA website to some extent so it looks aligned and not too generic.

### 9. History must be append-only; database tests must not run in parallel
- **What the AI proposed:** Row level security with an insert policy only, and database test files running in parallel (one of them failed intermittently).
- **What the user changed:** "review_actions must be append-only for reviewers: confirm there is no UPDATE or DELETE policy for anyone except the service role, and add a test that a reviewer can't edit or delete a history row." and "Flaky test: make the tests that hit the live database run one at a time (not in parallel), then run the full suite 3 times and show me the results."
- **Why:** 
The history is the record of who released or rejected what and when. If anyone can edit or delete it, it's not a record. When Claude deleted a test row during Phase 4, it showed me that was possible, so now reviewers can only add history, never change or delete it, and there's a test for that.

### 10. Rejected label to match
- **What the AI proposed:** "Rejected by a person" (left unchanged when the released label was changed).
- **What the user changed:** "Change "Rejected by a person" to "Rejected by reviewer" to match."
- **Why:** 
I wanted it to sound a bit professional and not generic like "person" the viewer must know who rejected which invoice. Hence the reviewer email and time is also stamped with the decision accordngly.

### 11. The decision step must re-run the cross-check itself
- **What the AI proposed:** The text-layer cross-check ran once, when the AI's reading was extracted, and stored a `confidence` flag. The decision step trusted that stored flag.
- **What the user changed:** "make decide re-run the text-layer cross-check itself instead of trusting the stored confidence flag. Add tests."
- **Why:** 
Approval is the one step that can never be wrong. If it relies on a confidence value saved earlier, anyone who edits that value in the database could get an invoice approved. Re-checking at decision time means the approval is based on the PDF itself, not on something stored.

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
