-- Extraction confidence and the text-layer cross-check result, stored with each extraction.
alter table extractions
  add column confidence text check (confidence in ('high', 'low')),
  add column text_layer boolean,
  add column crosscheck jsonb;
