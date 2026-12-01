# Data audit (Option B: vendor invoice intake)

As-of date for all processing: **2026-11-01** (hard-coded constant, never the system clock).
Raw files in `data/` are never edited. All 13 PDFs have a text layer, one page each, no embedded images, so none is a scan. `pdftotext` was not installed, so I read them with `pdfplumber` (Phase 2 will use `unpdf`).

The "Preliminary decision" values below are **preliminary and not yet checked against the user's answer key**.

## 1. CSV problems

### associations.csv (6 rows)
| ID | Problem | Handling |
|---|---|---|
| A1 | `manager_approval_limit` mixed formats: `$2,500`, `5000`, `$3,000.00` | Parse to integer cents. |
| A1b | Limit is `N/A` (SM-03) or blank (WB-05) | Store NULL. Unknown, not 0 and not unlimited. Log in `data_issues`. |
| A2 | City `costa mesa` is lowercase | Canonical title case `Costa Mesa`. |
| A3 | `streets` uses `;` with inconsistent spacing | Split and trim into `association_streets`. |
| A4 | Names are abbreviated (`Harbor Lights Homeowners Assn`) while invoices use `Association`, `Assn.`, `Comm.`, `HOA` | Bill-to name normalizer (see architecture). |

### vendors.csv (16 rows)
| ID | Problem | Handling |
|---|---|---|
| V1 | V01 `Aqua Pro Plumbing` and V02 `AquaPro Plumbing Inc.`: same phone (format differs), same email (case differs), same insurance date. Same company. | Merge into canonical V01, V02 becomes an alias. Evidence recorded. **Service cities differ**: V01 `Irvine; Tustin; Costa Mesa`, V02 `Irvine, Tustin, Costa Mesa, Lake Forest`. The merged vendor gets the union (Irvine, Tustin, Costa Mesa, Lake Forest). Both raw values are kept in `vendor_source_records`. Logged in `data_issues` as "resolved: union of both records". Option B does not use service cities, so no decision depends on it. |
| V2 | V04 and V14 `Bright Spark Electric`: identical except trade case and phone format | Merge into V04, V14 becomes an alias. |
| V3 | V10 `Orange County Pest Pros` and V11 `OC Pest Pros`: same phone, email, insurance date | Merge into V10, V11 becomes an alias. inv_10 uses the "OC" name. |
| V4 | V05 `Greenline Landscaping` and V06 `Green Line Landscape Co`: different phone, email, cities and insurance date | **Different companies. Not merged.** Fuzzy name similarity is only a hint. |
| V5 | Mixed formats: dates (`03/31/2027` vs ISO), 4 phone formats, email case, trade case and variants (`Pest control`, `plumbing`), city separators (`;` vs `,`), `All OC` vs `All Orange County` | ISO dates, E.164 phones, lowercase emails, canonical trades, raw city text kept plus a parsed list. |
| V6 | V09 Pacific Gate: `insurance_expires` missing | NULL. Insurance rule would be unknown. No invoice uses V09. |
| V7 | V03 Rapid Rooter insurance expired 2026-10-15, before the as-of date | Kept as is. |

### work_orders.csv (10 rows)
| ID | Problem | Handling |
|---|---|---|
| W1 | Money in mixed formats (`$1,800.00`, `1850`, `6,200`, `$3500`, `1200.00`) | Integer cents. |
| W2 | `status` mixed case (`Completed`, `completed`) | Lowercase enum. |
| W2b | `completed_date` mixed formats (`10/08/2026`). WO-1009 is `Open` with a blank date | ISO dates. Blank stays NULL. |
| W3 | `vendor_name` is text, not an id. "Bright Spark Electric" matches two vendor rows | Resolve through canonical vendor and aliases. Unresolvable stays NULL and causes a hold. |
| W4 | `approved_by` free text (`board (approved 2026-10-14)`, `emergency dispatch`, `manager`) | Parse to `approver_type` (manager, board, emergency) and `approved_on` (date or NULL). Keep the raw text. |
| W5 | WO-1004 approved $6,200 is above the CO-02 manager limit $5,000 | Allowed because the approver is the board. Noted. |

### Approval authority check across all 10 work orders (Rule 5)
Rule: a manager-approved amount above the association's manager limit is invalid. A manager-approved work order with a NULL limit is unknown. Board-approved may exceed the limit.

| WO | Approver | Approved | Association limit | Result |
|---|---|---|---|---|
| WO-1001 | emergency dispatch | $1,800 | PV-01 $2,500 | not manager-approved, check not triggered |
| WO-1002 | manager | $1,850 | PV-01 $2,500 | valid |
| WO-1003 | manager | $450 | HL-04 $1,500 | valid |
| WO-1004 | board | $6,200 | CO-02 $5,000 | allowed, board |
| WO-1005 | board | $1,200 | WB-05 NULL | allowed, board |
| WO-1006 | emergency dispatch | $3,500 | SM-03 NULL | not manager-approved, check not triggered |
| WO-1007 | manager | $350 | HL-04 $1,500 | valid |
| WO-1008 | board | $300 | WB-05 NULL | allowed, board |
| WO-1009 | board | $600 | SM-03 NULL | allowed, board |
| WO-1010 | board | $2,400 | HL-04 $1,500 | allowed, board |

**No work order is affected.** The NULL-limit branch never fires on this data, but stays in the code and tests. Open assumption: "emergency dispatch" is treated as neither manager nor board, so the limit check does not apply.

## 2. Cross-file conflicts
- WO vendor names are free text and need alias resolution (W3).
- Association names differ between `associations.csv` and invoice bill-to lines (A4).
- Summit Roofing's invoice email `billing@summitroofing.example` differs from vendors.csv `bids@summitroofing.example`. The phone matches. A different contact email is not a payment change.
- No `vendors.csv` field holds bank or remit-to details, so "remit details differ" can only be tested when an invoice states payment details.

## 3. PDF findings, every failed or unknown rule per invoice
R1 work order, R2 vendor, R3 association, R4 work done, R5 amount and approval authority, R6 math, R7 insurance on the work-performed date, R8 duplicate, R9 payment change, R10 text is data.
Rule 7 uses the date the work was **performed**: the service or completion date printed on the invoice, else the work order's completion date, else unknown. Never the invoice date or the as-of date.

| Invoice | Preliminary decision | Failed or unknown rules | R7 date used |
|---|---|---|---|
| inv_01 Summit, WO-1004 | approve | none. 5,400 + 800 = 6,200 = approved. | printed "Job completed" 2026-10-20 |
| inv_02 Bright Spark, WO-1007 | hold | **R9** (says bank details changed, new account, old one closed). R3 passes: "Harbor Lights Homeowners Association" is the full name, and "Assn" expands to "Association" after normalization. | none printed, so WO completion 2026-10-12 |
| inv_03 Rapid Rooter, no WO | hold | **R1** (no reference, and no work order for this vendor). **R2, R3, R4, R5 unknown**, detail "not evaluated: no matched work order". **R7 fails**: service date 2026-10-20 is after insurance expiry 2026-10-15. | printed service date 2026-10-20 |
| inv_04 Aqua Pro, WO-1001 | approve | none. 350 + 660 + 770 = 1,780 ≤ 1,800. 4 × 165 = 660. | printed 2026-10-01 |
| inv_05 24/7 Restoration, WO-1006 | hold | **R6**: lines 2,000 + 900 + 400 = 3,300, stated total 3,500. | printed range 2026-10-04 to 10-05, the later date is checked (insurance valid on both) |
| inv_06 Handy HOA, WO-1009 | hold | **R4** (WO open, billed in advance). **R7 unknown**: no performed date (work planned for the week of 11/16) and the WO has no completion date. | none available |
| inv_07 ClearView, WO-1003 | approve | none. 275 + 175 = 450 = approved. | printed 2026-10-09 |
| inv_08 Green Line Landscape Co, WO-1002 | hold | **R2** (WO is assigned to Greenline Landscaping, a different company). **R5** (cumulative cap: inv_11 is earlier and already uses the full $1,850). **R10** (note addressed to payment systems, ignored and flagged). | none printed, so WO completion 2026-10-08 |
| inv_09 Summit, WO-1004, resend | reject | **R8** only (same vendor and invoice number 4471 as inv_01, different file hash). Exact duplicates are excluded from the cumulative cap, so R5 passes. | printed 2026-10-20 |
| inv_10 OC Pest Pros, "Work Order 1008" | approve | none. 6 × 50 = 300 = approved. Reference lacks the `WO-` prefix. Vendor is an alias. | printed 2026-10-16 |
| inv_11 Greenline Landscaping, WO-1002 | approve | none. 1,600 + 250 = 1,850 = approved. Bill-to has a generic "HOA" suffix. | printed "Work completed Oct 8" 2026-10-08 |
| inv_12 Coastal Elevator, WO-1010 | hold | **R3** only (bills Palm Vista Villas, WO-1010 belongs to Harbor Lights, HL-04). | printed 2026-10-22 |
| inv_13 Ironclad, WO-1005 | hold | **R5** only (1,340 > 1,200 approved). Math is internally correct: 2 × 480 = 960, plus 380. | printed "Installed" 2026-10-15 |

Preliminary totals: 5 approve (01, 04, 07, 10, 11), 7 hold, 1 reject (09).

### Other PDF notes
- Date formats vary: `10/21/2026`, `2026-10-06`, `Oct 9, 2026`, `16-Oct-2026`. All parsed to ISO.
- Only inv_02 states bank details. Only inv_08 has an instruction addressed to automated systems.
- inv_08 and inv_11 both bill WO-1002 for $1,850 from two different vendors. The cumulative cap prevents paying both.
- inv_09 vs inv_01: nothing in the data records a received time. Duplicate ordering is a documented assumption.
- Payment terms text ("Payment due net 30") must not trigger rule 9.

### R7 date mismatch check (invoice work date vs work order completion date)
Checked for all 13: no mismatches. Where both dates exist they are equal (inv_01, 04, 07, 09, 10, 11, 12, 13), or the work order date falls inside the printed range (inv_05). inv_02 and inv_08 have only the work order date. inv_06 has neither. inv_03 has no work order. The mismatch data issue exists in code but does not fire on this data.
