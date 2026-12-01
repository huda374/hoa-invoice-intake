# Notes to carry into the README (Phase 5)

## Known limitations (README limitations list)
- The text-layer cross-check covers invoice number, total and dates only. Vendor, work order reference and bill-to rely on the LLM reading and are then checked against the work order by rules 1-3.
- A PDF with no text layer cannot be cross-checked. It relies on the LLM reading plus the rule 6 math check. (All 13 PDFs in this data pack have a text layer.)
