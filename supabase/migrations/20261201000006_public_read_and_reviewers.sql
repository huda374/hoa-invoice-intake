-- The review app is readable without logging in, but only one named reviewer account can release or reject.

-- 1. Who may release or reject. Public sign-ups (if the project allows them) do NOT make someone a reviewer.
create table reviewers (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table reviewers enable row level security;
create policy "reviewers see themselves" on reviewers for select to authenticated using (user_id = auth.uid());

-- 2. Public read of the tables the app shows (never the data_issues, aliases or reviewers tables).
do $$
declare t text;
begin
  foreach t in array array['associations', 'vendors', 'work_orders', 'invoices', 'invoice_line_items',
                           'extractions', 'rule_results', 'decisions', 'review_actions'] loop
    execute format('create policy "public read" on public.%I for select to anon using (true)', t);
  end loop;
end $$;

-- 3. Release / reject: a listed reviewer, as themselves, on a HELD invoice, once. The database enforces this,
--    so text on an invoice or a bug in the app cannot un-hold an auto-approved or rejected invoice.
drop policy "reviewers add own actions" on review_actions;
create policy "reviewers act on held invoices once" on review_actions
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from reviewers r where r.user_id = auth.uid())
    and exists (select 1 from decisions d where d.invoice_id = review_actions.invoice_id and d.decision = 'hold')
    and not exists (select 1 from review_actions a where a.invoice_id = review_actions.invoice_id)
  );
