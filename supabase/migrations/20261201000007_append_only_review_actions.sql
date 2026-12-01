-- Visitors and the reviewer can read. Only the reviewer can add a history row. Nobody but the service role can change or remove one.
-- Row level security already has no UPDATE or DELETE policy; this removes the table-level rights too (TRUNCATE ignores RLS).
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant insert on review_actions to authenticated;
