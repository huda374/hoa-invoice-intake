# Task 4: embedded engineer plan 

## First two weeks: what to learn from the team
I'd sit with the person who pays vendors today and watch them do it before changing anything. Specifically:
- The real volume and mix. How many invoices a month, how many vendors, how many arrive as PDFs vs email text vs paper. What share are clean today and what share they have to chase.
- Why invoices get held today. Which problems come up most (missing work order, wrong amount, insurance, duplicates) and how long each takes to sort out. That tells me which rules matter most in practice.
- Who owns the vendor records. Who updates insurance certificates, contact details and bank details, and how often they're out of date. In my case study, messy vendor data caused more problems than the invoices did.
- How bank-detail changes are handled now. Is there a call-back to a known number? Who's allowed to approve it? This is the biggest fraud risk, so I need the real process, not the written one.
- Where payment actually happens. Which accounting system, how payments get keyed in, and what month-end looks like, so the queue feeds into it instead of creating double entry.
- What they don't trust. What would make them comfortable letting an invoice be paid without a person touching it.


## Next two automations
1. **Intake**: pull invoices from the shared inbox or portal, classify them, and drop anything that is not an invoice. Today someone opens each one.
2. **Vendor follow-up on held invoices**: draft (not send) a message asking for the missing work order number or a corrected total. Most holds are fixable by the vendor.
- Later candidates: matching payments back to invoices, vendor insurance expiry reminders.
3. **Vendor records the system can trust**: The insurance rule and the payment-change rule both depend on vendor details, which go out of date. I'd automate collecting insurance certificates and send reminders before they expire. I'd also keep a verified record of each vendor's bank details, which can only be changed after calling the vendor on a known number. That fixes the biggest gap in my current system: a fake invoice that copies a real vendor's details would pass every rule today, because the system doesn't know where each vendor actually gets paid.


## How to measure success
- Share of invoices approved with no human touch, **at zero wrongly approved** (the number that must not move).
- Wrongly held rate (held but a person released it with no change) and the time a held invoice waits.
- Time from invoice received to paid, and time a held invoice sits before someone resolves it.
- Duplicate or fraud attempts caught, and any that got through (target: none).
- Override rate and reasons. How often people release or reject against the system's call, and why. A pattern there is either a rule bug or a rule the business doesn't actually follow.


## Biggest AI risk, and how to contain it
**The risk:** the system pays money it shouldn't. That could be a fraudulent bank-detail change, a forged or duplicate invoice, or text on an invoice trying to approve itself. A wrong payment is hard to get back, and one incident would lose the team's trust in the whole thing.

**How I'd contain it:**
- The AI only reads. It extracts fields from the PDF. Every approve/hold/reject decision is plain code with tests, and anything unknown or unclear is a hold, never an approval.
- Today, a non-AI reader double-checks the total, invoice number and dates. Next, I'd make it double-check the vendor and work order too.
- Payment-detail changes always go to a person, with a call-back to the number already on file, never one printed on the invoice.
- Start in shadow mode. For the first few weeks the system decides but a person still approves everything, and we compare. Auto-pay only turns on once the decisions match.
- Limits and a kill switch. Auto-approval only up to a set amount at first, and one switch that sends everything back to "hold" if something looks wrong.
- Everything is logged: who released what, when and why, so any mistake can be traced and fixed fast.

