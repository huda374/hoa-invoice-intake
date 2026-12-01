-- Internal tables are for the service role (scripts) only. The app never reads them, so remove the blanket read
-- that signed-in users had, and the direct read of the private PDF bucket (the app uses one-hour signed links instead).
drop policy "reviewers read" on data_issues;
drop policy "reviewers read" on vendor_aliases;
drop policy "reviewers read" on vendor_source_records;
drop policy "reviewers read invoice pdfs" on storage.objects;
