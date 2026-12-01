// Reads the raw CSVs and returns cleaned rows plus a list of every data problem found.
// Pure: no database, no clock. Same input files -> same output, which is what makes ingestion idempotent.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'csv-parse/sync'
import {
  blankToNull, canonicalCity, cleanEmail, cleanTrade, parseCityList, parseDate,
  parseMoneyToCents, toE164,
} from '../lib/clean'
import { normalizeAssociationName, normalizeVendorName } from '../lib/names'

export type Issue = {
  source_file: string
  row_ref: string
  field: string
  kind: string
  detail: string
  action_taken: string
  status: 'handled' | 'resolved' | 'unresolved'
}

export type Dataset = {
  associations: { hoa_code: string; name: string; name_norm: string; city: string; units: number | null; manager_limit_cents: number | null }[]
  streets: { hoa_code: string; street: string }[]
  vendors: { vendor_id: string; canonical_name: string; trade: string | null; phone_e164: string | null; email: string | null; serves_all_oc: boolean | null; service_cities: string[] | null; insurance_expires: string | null }[]
  vendorSources: { source_vendor_id: string; vendor_id: string; raw_name: string; raw_trade: string | null; raw_phone: string | null; raw_email: string | null; raw_service_cities: string | null; raw_insurance_expires: string | null }[]
  aliases: { alias_norm: string; vendor_id: string; raw_name: string }[]
  workOrders: { work_order_id: string; hoa_code: string; vendor_id: string | null; vendor_name_raw: string; description: string | null; approved_cents: number | null; approved_by_raw: string | null; approver_type: 'manager' | 'board' | 'emergency' | null; approved_on: string | null; status: 'open' | 'completed'; completed_date: string | null }[]
  issues: Issue[]
}

function readCsv(path: string): Record<string, string>[] {
  return parse(readFileSync(path, 'utf8'), { columns: true, skip_empty_lines: true, trim: false })
}

const isAllOc = (raw: string) => /^all (oc|orange county)$/i.test(raw.trim())

export function buildDataset(dataDir: string): Dataset {
  const issues: Issue[] = []
  const issue = (i: Omit<Issue, 'status'> & { status?: Issue['status'] }) =>
    issues.push({ status: 'handled', ...i })

  // ---------- associations ----------
  const associations: Dataset['associations'] = []
  const streets: Dataset['streets'] = []
  for (const r of readCsv(join(dataDir, 'shared/associations.csv'))) {
    const code = r.hoa_code!.trim()
    const file = 'associations.csv'
    const limit = parseMoneyToCents(r.manager_approval_limit)
    if (limit === null) {
      issue({ source_file: file, row_ref: code, field: 'manager_approval_limit', kind: 'missing_value',
        detail: `limit is ${JSON.stringify(r.manager_approval_limit)}`,
        action_taken: 'stored NULL (unknown: not 0, not unlimited)' })
    } else if (/[$,]/.test(r.manager_approval_limit!)) {
      issue({ source_file: file, row_ref: code, field: 'manager_approval_limit', kind: 'money_format',
        detail: `raw ${JSON.stringify(r.manager_approval_limit)}`, action_taken: `converted to ${limit} cents` })
    }
    const city = canonicalCity(r.city!)
    if (city !== r.city!.trim()) {
      issue({ source_file: file, row_ref: code, field: 'city', kind: 'city_format',
        detail: `raw ${JSON.stringify(r.city)}`, action_taken: `canonical "${city}"` })
    }
    associations.push({
      hoa_code: code, name: r.association_name!.trim(), name_norm: normalizeAssociationName(r.association_name!),
      city, units: Number(r.units) || null, manager_limit_cents: limit,
    })
    for (const s of r.streets!.split(';').map((x) => x.trim()).filter(Boolean)) {
      streets.push({ hoa_code: code, street: s })
    }
  }
  const assocCodes = new Set(associations.map((a) => a.hoa_code))

  // ---------- vendors: group records that are provably the same company ----------
  type Raw = Record<string, string>
  const vendorRows = readCsv(join(dataDir, 'shared/vendors.csv'))
  const vfile = 'vendors.csv'
  const groups = new Map<string, Raw[]>() // key = phone|email when both exist, else the vendor id
  for (const r of vendorRows) {
    const phone = toE164(r.phone)
    const email = cleanEmail(r.email)
    const key = phone && email ? `${phone}|${email}` : `solo:${r.vendor_id}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }

  const vendors: Dataset['vendors'] = []
  const vendorSources: Dataset['vendorSources'] = []
  const aliases = new Map<string, Dataset['aliases'][number]>()

  const cityKey = (r: Raw) => isAllOc(r.service_cities!) ? 'ALL_OC' : parseCityList(r.service_cities).sort().join('|')

  for (const rows of groups.values()) {
    rows.sort((a, b) => a.vendor_id!.localeCompare(b.vendor_id!))
    const canon = rows[0]!
    const id = canon.vendor_id!
    const others = rows.slice(1)

    for (const o of others) {
      issue({ source_file: vfile, row_ref: o.vendor_id!, field: 'vendor', kind: 'duplicate_vendor_merged',
        detail: `${o.vendor_id} "${o.vendor_name}" has the same phone (${toE164(o.phone)}) and email (${cleanEmail(o.email)}) as ${id} "${canon.vendor_name}"`,
        action_taken: `merged into ${id}; "${o.vendor_name}" kept as an alias; raw row kept in vendor_source_records` })
    }

    // A field that disagrees inside a merged group becomes NULL and is logged as unresolved.
    const agree = <T>(field: string, values: (T | null)[], raw: (r: Raw) => string | null): T | null => {
      const distinct = new Set(values.map((v) => JSON.stringify(v)))
      if (distinct.size <= 1) return values[0] ?? null
      issue({ source_file: vfile, row_ref: id, field, kind: 'merged_vendor_conflict',
        detail: rows.map((r) => `${r.vendor_id}=${JSON.stringify(raw(r))}`).join(' vs '),
        action_taken: `stored NULL on the canonical vendor; both raw values kept in vendor_source_records`, status: 'unresolved' })
      return null
    }

    // Service cities: when merged records list different cities, keep the union of both (user decision).
    // Both raw values stay in vendor_source_records. Not an Option B rule, so it cannot change a decision.
    const cityKeys = rows.filter((r) => blankToNull(r.service_cities)).map((r) => cityKey(r))
    let allOc: boolean | null = null
    let cities: string[] | null = null
    if (cityKeys.length > 0) {
      allOc = cityKeys.includes('ALL_OC')
      if (!allOc) {
        cities = [...new Set(rows.flatMap((r) => parseCityList(r.service_cities)))]
      }
      if (new Set(cityKeys).size > 1) {
        issue({ source_file: vfile, row_ref: id, field: 'service_cities', kind: 'merged_vendor_conflict',
          detail: rows.map((r) => `${r.vendor_id}=${JSON.stringify(r.service_cities ?? null)}`).join(' vs '),
          action_taken: 'resolved: union of both records. Reason: the records are the same company (same phone and email), the union keeps every city either record lists, and service cities are not an Option B rule so no decision depends on it. Both raw values kept in vendor_source_records',
          status: 'resolved' })
      }
    }

    const insurance = agree<string>('insurance_expires', rows.map((r) => parseDate(r.insurance_expires)), (r) => r.insurance_expires ?? null)
    const trade = agree<string>('trade', rows.map((r) => cleanTrade(r.trade)), (r) => r.trade ?? null)

    for (const r of rows) {
      const raw = r.insurance_expires!.trim()
      if (raw === '') {
        issue({ source_file: vfile, row_ref: r.vendor_id!, field: 'insurance_expires', kind: 'missing_value',
          detail: 'insurance expiry is blank', action_taken: 'stored NULL (unknown). Insurance rule will be unknown, never assumed valid' })
      } else if (parseDate(raw) === null) {
        issue({ source_file: vfile, row_ref: r.vendor_id!, field: 'insurance_expires', kind: 'unparseable_date',
          detail: `raw ${JSON.stringify(raw)}`, action_taken: 'stored NULL' })
      } else if (parseDate(raw) !== raw) {
        issue({ source_file: vfile, row_ref: r.vendor_id!, field: 'insurance_expires', kind: 'date_format',
          detail: `raw ${JSON.stringify(raw)}`, action_taken: `ISO ${parseDate(raw)}` })
      }
      const d = parseDate(raw)
      if (d && d < '2026-11-01') {
        issue({ source_file: vfile, row_ref: r.vendor_id!, field: 'insurance_expires', kind: 'insurance_already_expired',
          detail: `insurance expired ${d}, before the as-of date 2026-11-01`, action_taken: 'kept as is. Insurance rule decides per invoice' })
      }
      const email = r.email!.trim()
      if (email !== email.toLowerCase()) {
        issue({ source_file: vfile, row_ref: r.vendor_id!, field: 'email', kind: 'email_case',
          detail: `raw ${JSON.stringify(email)}`, action_taken: 'lowercased' })
      }
      vendorSources.push({
        source_vendor_id: r.vendor_id!, vendor_id: id, raw_name: r.vendor_name!.trim(),
        raw_trade: blankToNull(r.trade), raw_phone: blankToNull(r.phone), raw_email: blankToNull(r.email),
        raw_service_cities: blankToNull(r.service_cities), raw_insurance_expires: blankToNull(r.insurance_expires),
      })
      const alias = normalizeVendorName(r.vendor_name!)
      const existing = aliases.get(alias)
      if (existing && existing.vendor_id !== id) {
        issue({ source_file: vfile, row_ref: r.vendor_id!, field: 'vendor_name', kind: 'alias_collision',
          detail: `alias "${alias}" already points to ${existing.vendor_id}`, action_taken: 'kept the first; needs review', status: 'unresolved' })
      } else if (!existing) {
        aliases.set(alias, { alias_norm: alias, vendor_id: id, raw_name: r.vendor_name!.trim() })
      }
    }

    vendors.push({
      vendor_id: id, canonical_name: canon.vendor_name!.trim(), trade,
      phone_e164: toE164(canon.phone), email: cleanEmail(canon.email),
      serves_all_oc: allOc, service_cities: cities, insurance_expires: insurance,
    })
  }
  vendors.sort((a, b) => a.vendor_id.localeCompare(b.vendor_id))

  issue({ source_file: vfile, row_ref: 'ALL', field: 'phone', kind: 'phone_format',
    detail: 'phones came in 4 formats: (949) 555-0110, 949.555.0110, 714-555-0133, 714 555 0188', action_taken: 'all converted to E.164 (+1XXXXXXXXXX)' })
  issue({ source_file: vfile, row_ref: 'ALL', field: 'trade', kind: 'trade_format',
    detail: 'trade text differs in case and wording between rows (Plumbing/plumbing, Pest Control/Pest control)', action_taken: 'lowercased and trimmed' })

  // Near-duplicate names that are NOT merged. Evidence recorded so the choice is visible.
  const byId = new Map(vendorRows.map((r) => [r.vendor_id!, r]))
  const v5 = byId.get('V05'), v6 = byId.get('V06')
  if (v5 && v6) {
    issue({ source_file: vfile, row_ref: 'V05|V06', field: 'vendor', kind: 'similar_vendors_not_merged',
      detail: `"${v5.vendor_name}" vs "${v6.vendor_name}": different phone (${v5.phone} / ${v6.phone}), email (${v5.email} / ${v6.email}), cities and insurance date`,
      action_taken: 'kept as two different companies. Name similarity is only a hint' })
  }

  // ---------- work orders ----------
  issue({ source_file: 'work_orders.csv', row_ref: 'ALL', field: 'status', kind: 'status_case',
    detail: 'status came as Completed and completed', action_taken: 'lowercased to open / completed' })
  const aliasLookup = (name: string) => aliases.get(normalizeVendorName(name))?.vendor_id ?? null
  const workOrders: Dataset['workOrders'] = []
  const wfile = 'work_orders.csv'
  for (const r of readCsv(join(dataDir, 'option_b_invoices/work_orders.csv'))) {
    const id = r.work_order_id!.trim()
    const vendorId = aliasLookup(r.vendor_name!)
    if (vendorId === null) {
      issue({ source_file: wfile, row_ref: id, field: 'vendor_name', kind: 'unresolved_vendor',
        detail: `"${r.vendor_name}" matches no vendor or alias`, action_taken: 'vendor_id NULL; invoices for this work order will be held', status: 'unresolved' })
    } else if (vendorRows.filter((v) => normalizeVendorName(v.vendor_name!) === normalizeVendorName(r.vendor_name!)).length > 1) {
      issue({ source_file: wfile, row_ref: id, field: 'vendor_name', kind: 'vendor_name_matched_duplicates',
        detail: `"${r.vendor_name}" matches more than one vendors.csv row`, action_taken: `resolved to canonical ${vendorId} after the merge` })
    }

    const approved = parseMoneyToCents(r.approved_amount)
    if (approved === null) {
      issue({ source_file: wfile, row_ref: id, field: 'approved_amount', kind: 'missing_value',
        detail: `raw ${JSON.stringify(r.approved_amount)}`, action_taken: 'stored NULL' })
    } else if (!/^\d+$/.test(r.approved_amount!.trim())) {
      issue({ source_file: wfile, row_ref: id, field: 'approved_amount', kind: 'money_format',
        detail: `raw ${JSON.stringify(r.approved_amount)}`, action_taken: `converted to ${approved} cents` })
    }

    const by = r.approved_by!.trim()
    const lower = by.toLowerCase()
    const approverType = lower.startsWith('manager') ? 'manager' : lower.startsWith('board') ? 'board'
      : lower.startsWith('emergency') ? 'emergency' : null
    const approvedOn = parseDate(by.match(/(\d{4}-\d{2}-\d{2})/)?.[1])
    if (approverType === null) {
      issue({ source_file: wfile, row_ref: id, field: 'approved_by', kind: 'unknown_approver',
        detail: `raw ${JSON.stringify(by)}`, action_taken: 'approver_type NULL', status: 'unresolved' })
    }

    const status = r.status!.trim().toLowerCase()
    if (status !== 'open' && status !== 'completed') throw new Error(`${id}: unknown status ${r.status}`)
    const rawDone = r.completed_date!.trim()
    const done = parseDate(rawDone)
    if (rawDone === '') {
      issue({ source_file: wfile, row_ref: id, field: 'completed_date', kind: 'missing_value',
        detail: `status is "${status}" and completion date is blank`, action_taken: 'stored NULL' })
    } else if (done !== rawDone) {
      issue({ source_file: wfile, row_ref: id, field: 'completed_date', kind: 'date_format',
        detail: `raw ${JSON.stringify(rawDone)}`, action_taken: `ISO ${done}` })
    }
    if (status === 'completed' && done === null) {
      issue({ source_file: wfile, row_ref: id, field: 'completed_date', kind: 'completed_without_date',
        detail: 'status completed but no usable date', action_taken: 'NULL; insurance and work-done rules will not pass', status: 'unresolved' })
    }

    const hoa = r.hoa_code!.trim()
    if (!assocCodes.has(hoa)) throw new Error(`${id}: unknown association ${hoa}`)

    // Note for the audit: a manager-approved amount above the manager limit is judged by rule 5, not here.
    workOrders.push({
      work_order_id: id, hoa_code: hoa, vendor_id: vendorId, vendor_name_raw: r.vendor_name!.trim(),
      description: blankToNull(r.description), approved_cents: approved, approved_by_raw: blankToNull(by),
      approver_type: approverType, approved_on: approvedOn, status, completed_date: done,
    })
    const assoc = associations.find((a) => a.hoa_code === hoa)!
    if (approverType === 'board' && assoc.manager_limit_cents !== null && approved !== null && approved > assoc.manager_limit_cents) {
      issue({ source_file: wfile, row_ref: id, field: 'approved_amount', kind: 'above_manager_limit_board_approved',
        detail: `${approved} cents is above ${hoa} manager limit ${assoc.manager_limit_cents}`, action_taken: 'allowed: board-approved' })
    }
  }

  return { associations, streets, vendors, vendorSources, aliases: [...aliases.values()], workOrders, issues }
}
