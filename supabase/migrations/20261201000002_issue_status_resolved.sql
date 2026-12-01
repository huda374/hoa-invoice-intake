-- data_issues.status gains 'resolved': a conflict that was found and settled by a decision.
alter table data_issues drop constraint data_issues_status_check;
alter table data_issues add constraint data_issues_status_check
  check (status in ('handled', 'resolved', 'unresolved'));
