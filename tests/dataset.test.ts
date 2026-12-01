import { describe, expect, it } from 'vitest'
import { buildDataset } from '../src/ingest/dataset'

const d = buildDataset('data')

describe('cleaned dataset', () => {
  it('is deterministic', () => {
    expect(buildDataset('data')).toEqual(d)
  })
  it('keeps a missing manager limit as NULL, not 0', () => {
    const limit = (code: string) => d.associations.find((a) => a.hoa_code === code)!.manager_limit_cents
    expect(limit('SM-03')).toBeNull() // N/A
    expect(limit('WB-05')).toBeNull() // blank
    expect(limit('PV-01')).toBe(250000)
  })
  it('keeps missing insurance as NULL', () => {
    expect(d.vendors.find((v) => v.vendor_id === 'V09')!.insurance_expires).toBeNull()
  })
  it('merges the three duplicate vendor groups into canonical vendors with aliases', () => {
    expect(d.vendors).toHaveLength(13)
    expect(d.vendors.map((v) => v.vendor_id)).not.toContain('V02')
    expect(d.vendors.map((v) => v.vendor_id)).not.toContain('V14')
    expect(d.vendors.map((v) => v.vendor_id)).not.toContain('V11')
    const alias = (n: string) => d.aliases.find((a) => a.alias_norm === n)?.vendor_id
    expect(alias('aquapro plumbing inc')).toBe('V01')
    expect(alias('oc pest pros')).toBe('V10')
    expect(alias('bright spark electric')).toBe('V04')
  })
  it('does not merge Greenline Landscaping and Green Line Landscape Co', () => {
    const ids = d.vendors.map((v) => v.vendor_id)
    expect(ids).toContain('V05')
    expect(ids).toContain('V06')
  })
  it('keeps every raw vendor row', () => {
    expect(d.vendorSources).toHaveLength(16)
  })
  it('keeps the union of both Aqua Pro city lists and logs it as resolved', () => {
    expect(d.vendors.find((v) => v.vendor_id === 'V01')!.service_cities).toEqual(['Irvine', 'Tustin', 'Costa Mesa', 'Lake Forest'])
    const conflict = d.issues.find((i) => i.kind === 'merged_vendor_conflict' && i.field === 'service_cities')!
    expect(conflict.status).toBe('resolved')
    expect(conflict.action_taken).toContain('resolved: union of both records')
    expect(conflict.detail).toContain('Lake Forest')
    expect(d.vendorSources.filter((v) => v.vendor_id === 'V01').map((v) => v.raw_service_cities)).toEqual([
      'Irvine; Tustin; Costa Mesa', 'Irvine, Tustin, Costa Mesa, Lake Forest',
    ])
  })
  it('resolves work order vendors, including the duplicated Bright Spark name', () => {
    expect(d.workOrders.find((w) => w.work_order_id === 'WO-1007')!.vendor_id).toBe('V04')
    expect(d.workOrders.find((w) => w.work_order_id === 'WO-1002')!.vendor_id).toBe('V05')
    expect(d.workOrders.every((w) => w.vendor_id !== null)).toBe(true)
  })
  it('parses the work order approver, status and dates', () => {
    const wo = (id: string) => d.workOrders.find((w) => w.work_order_id === id)!
    expect(wo('WO-1004')).toMatchObject({ approver_type: 'board', approved_on: '2026-10-14', approved_cents: 620000, completed_date: '2026-10-20' })
    expect(wo('WO-1001').approver_type).toBe('emergency')
    expect(wo('WO-1002').completed_date).toBe('2026-10-08')
    expect(wo('WO-1009')).toMatchObject({ status: 'open', completed_date: null })
  })
})
