-- failed_rules = rules we checked and that failed. unknown_rules = rules we could not check.
alter table decisions add column unknown_rules integer[] not null default '{}';
