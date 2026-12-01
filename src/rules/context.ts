// Builds the lookup tables the rules need, either from the cleaned CSV dataset (tests, offline) or from the database.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Dataset } from '../ingest/dataset'
import { AS_OF } from '../lib/constants'
import type { AssociationRow, Ctx, VendorRow, WorkOrderRow } from './types'

export type BaseCtx = Omit<Ctx, 'allInvoices' | 'priorApproved'>

export function contextFromDataset(d: Dataset, asOf = AS_OF): BaseCtx {
  return {
    asOf,
    associations: new Map(d.associations.map((a) => [a.hoa_code, {
      hoa_code: a.hoa_code, name: a.name, name_norm: a.name_norm, manager_limit_cents: a.manager_limit_cents,
      streets: d.streets.filter((s) => s.hoa_code === a.hoa_code).map((s) => s.street),
    } satisfies AssociationRow])),
    vendors: new Map(d.vendors.map((v) => [v.vendor_id, v satisfies VendorRow])),
    aliasToVendor: new Map(d.aliases.map((a) => [a.alias_norm, a.vendor_id])),
    workOrders: new Map(d.workOrders.map((w) => [w.work_order_id, w satisfies WorkOrderRow])),
  }
}

async function all<T>(db: SupabaseClient, table: string, cols: string): Promise<T[]> {
  const { data, error } = await db.from(table).select(cols)
  if (error) throw new Error(`${table}: ${error.message}`)
  return data as T[]
}

export async function contextFromDb(db: SupabaseClient, asOf = AS_OF): Promise<BaseCtx> {
  const [assocs, streets, vendors, aliases, wos] = await Promise.all([
    all<Omit<AssociationRow, 'streets'>>(db, 'associations', 'hoa_code,name,name_norm,manager_limit_cents'),
    all<{ hoa_code: string; street: string }>(db, 'association_streets', 'hoa_code,street'),
    all<VendorRow>(db, 'vendors', 'vendor_id,canonical_name,phone_e164,email,insurance_expires'),
    all<{ alias_norm: string; vendor_id: string }>(db, 'vendor_aliases', 'alias_norm,vendor_id'),
    all<WorkOrderRow>(db, 'work_orders', 'work_order_id,hoa_code,vendor_id,approved_cents,approver_type,status,completed_date'),
  ])
  return {
    asOf,
    associations: new Map(assocs.map((a) => [a.hoa_code, { ...a, streets: streets.filter((s) => s.hoa_code === a.hoa_code).map((s) => s.street) }])),
    vendors: new Map(vendors.map((v) => [v.vendor_id, v])),
    aliasToVendor: new Map(aliases.map((a) => [a.alias_norm, a.vendor_id])),
    workOrders: new Map(wos.map((w) => [w.work_order_id, w])),
  }
}
