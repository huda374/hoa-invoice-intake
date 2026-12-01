# Task 4: embedded engineer plan (DRAFT)

> **DRAFT.** An outline written by the assistant for the user to rewrite in their own words. Keep the final version to one page.

**Context:** embedded with the accounting team that pays vendors. The invoice checker from this project is the starting point.

## First two weeks: what to learn from the team
- Sit with the person who keys invoices today. Watch ten invoices end to end. Where do they slow down, and what do they check that the ten rules do not?
- Collect the real work orders, approval policy and exceptions (rush jobs, retainers, partial invoices, credit memos, recurring monthly vendors).
- Learn how vendors really send invoices (email, portal, paper, scans, several pages) and how many arrive a week.
- Find out how fraud and mistakes have actually shown up before, and who owns a payment after approval.
- Get 100 to 200 past invoices with the human's decision, to measure the checker against real work.
- Agree what "safe to pay with no human" means to the controller and the auditors.

## Next two automations
1. **Intake**: pull invoices from the shared inbox or portal, classify them, and drop anything that is not an invoice. Today someone opens each one.
2. **Vendor follow-up on held invoices**: draft (not send) a message asking for the missing work order number or a corrected total. Most holds are fixable by the vendor.
- Later candidates: matching payments back to invoices, vendor insurance expiry reminders.

## How to measure success
- Share of invoices approved with no human touch, **at zero wrongly approved** (the number that must not move).
- Wrongly held rate (held but a person released it with no change) and the time a held invoice waits.
- Minutes of accounting time per invoice, before and after.
- Duplicate or fraud attempts caught, and any that got through (target: none).
- Agreement with a person's decision on a sample each week.

## Biggest AI risk, and how to contain it
**Risk:** the AI misreads an invoice (a wrong total, a wrong vendor) or is steered by text hidden in it, and money is paid that should not be.
**Containment:**
- The AI only reads. Plain code decides, and unknown means hold.
- A second check that does not use the AI on the critical fields (total, number, dates), extended to vendor and work order as the next improvement.
- Anything involving a bank detail change goes to a person, always.
- A weekly sample audit by a person, and a kill switch that sends everything to held.
- Humans stay in the loop for releases, and every release is recorded.
