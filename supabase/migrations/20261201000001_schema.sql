-- Schema for vendor invoice intake (Option B).
-- Money is integer cents. Missing values are NULL (never 0 or ''). Enums are CHECK constraints.

create table associations (
  hoa_code            text primary key,
  name                text not null,
  name_norm           text not null,
  city                text not null,
  units               integer check (units > 0),
  manager_limit_cents bigint check (manager_limit_cents >= 0)  -- NULL = unknown (not 0, not unlimited)
);

create table association_streets (
  hoa_code text not null references associations(hoa_code),
  street   text not null,
  primary key (hoa_code, street)
);

create table vendors (
  vendor_id         text primary key,            -- canonical id (lowest source id in a merged group)
  canonical_name    text not null,
  trade             text,
  phone_e164        text check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email             text check (email = lower(email)),
  serves_all_oc     boolean,                     -- NULL = unknown
  service_cities    text[],                      -- NULL = unknown or unresolved conflict
  insurance_expires date                         -- NULL = unknown
);

-- One row per raw vendors.csv row, so no raw value is lost when records are merged.
create table vendor_source_records (
  source_vendor_id      text primary key,
  vendor_id             text not null references vendors(vendor_id),
  raw_name              text not null,
  raw_trade             text,
  raw_phone             text,
  raw_email             text,
  raw_service_cities    text,
  raw_insurance_expires text
);

-- Every name a vendor is known by, normalized. One lookup resolves a name to a vendor.
create table vendor_aliases (
  alias_norm text primary key,
  vendor_id  text not null references vendors(vendor_id),
  raw_name   text not null
);

create table work_orders (
  work_order_id  text primary key,
  hoa_code       text not null references associations(hoa_code),
  vendor_id      text references vendors(vendor_id),   -- NULL if the name could not be resolved
  vendor_name_raw text not null,
  description    text,
  approved_cents bigint check (approved_cents >= 0),
  approved_by_raw text,
  approver_type  text check (approver_type in ('manager', 'board', 'emergency')),
  approved_on    date,
  status         text not null check (status in ('open', 'completed')),
  completed_date date
);

create table invoices (
  id                 bigint generated always as identity primary key,
  file_sha256        text not null unique check (file_sha256 ~ '^[0-9a-f]{64}$'),
  file_name          text not null unique,
  storage_path       text not null,
  -- Extracted header fields, filled in Phase 2. All NULL until then.
  vendor_name_raw    text,
  vendor_phone_raw   text,
  vendor_email_raw   text,
  invoice_number     text,
  invoice_number_norm text,
  invoice_date       date,
  work_order_ref_raw text,
  work_order_id      text references work_orders(work_order_id),
  bill_to_raw        text,
  work_date_start    date,
  work_date_end      date,
  subtotal_cents     bigint check (subtotal_cents >= 0),
  tax_cents          bigint check (tax_cents >= 0),
  total_cents        bigint check (total_cents >= 0),
  notes              text,
  payment_change_requested boolean,
  payment_change_evidence  text
);

create table invoice_line_items (
  invoice_id  bigint not null references invoices(id) on delete cascade,
  line_no     integer not null check (line_no > 0),
  description text,
  qty         numeric check (qty >= 0),
  unit_cents  bigint check (unit_cents >= 0),
  line_cents  bigint check (line_cents >= 0),
  primary key (invoice_id, line_no)
);

create table extractions (
  id             bigint generated always as identity primary key,
  invoice_id     bigint not null references invoices(id) on delete cascade,
  file_sha256    text not null,
  prompt_version text not null,
  model_id       text,
  raw_json       jsonb,
  status         text not null check (status in ('ok', 'schema_failed', 'api_unavailable')),
  error          text,
  created_at     timestamptz not null default now(),
  unique (file_sha256, prompt_version)
);

create table rule_results (
  invoice_id bigint not null references invoices(id) on delete cascade,
  rule_no    integer not null check (rule_no between 1 and 10),
  outcome    text not null check (outcome in ('pass', 'fail', 'unknown')),
  detail     text not null,
  primary key (invoice_id, rule_no)
);

create table decisions (
  invoice_id            bigint primary key references invoices(id) on delete cascade,
  decision              text not null check (decision in ('approve', 'hold', 'reject')),
  reason                text not null,
  matched_work_order_id text references work_orders(work_order_id),
  failed_rules          integer[] not null default '{}',
  decided_at            timestamptz not null default now()
);

create table review_actions (
  id         bigint generated always as identity primary key,
  invoice_id bigint not null references invoices(id) on delete cascade,
  user_id    uuid not null references auth.users(id),
  user_email text not null,
  action     text not null check (action in ('release', 'reject')),
  note       text not null check (length(btrim(note)) > 0),
  created_at timestamptz not null default now()
);

create table data_issues (
  id           bigint generated always as identity primary key,
  source_file  text not null,
  row_ref      text not null,
  field        text not null default '',
  kind         text not null,
  detail       text not null,
  action_taken text not null,
  status       text not null default 'handled' check (status in ('handled', 'unresolved')),
  unique (source_file, row_ref, field, kind)   -- natural key, makes ingestion idempotent
);

-- Row level security on every table.
-- Reviewers (authenticated) can read everything and add review_actions as themselves.
-- All other writes use the service role key, which bypasses RLS and is never shipped to the browser.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "reviewers read" on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;

create policy "reviewers add own actions" on review_actions
  for insert to authenticated with check (user_id = auth.uid());

-- Private bucket for the invoice PDFs, keyed by sha256.
insert into storage.buckets (id, name, public)
values ('invoices', 'invoices', false)
on conflict (id) do nothing;

create policy "reviewers read invoice pdfs" on storage.objects
  for select to authenticated using (bucket_id = 'invoices');
