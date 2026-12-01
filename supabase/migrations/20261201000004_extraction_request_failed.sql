-- A request the API rejected (our bug) is recorded separately from a bad model response.
alter table extractions drop constraint extractions_status_check;
alter table extractions add constraint extractions_status_check
  check (status in ('ok', 'schema_failed', 'api_unavailable', 'request_failed'));
