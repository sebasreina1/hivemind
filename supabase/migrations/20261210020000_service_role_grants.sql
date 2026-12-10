-- The `embed` Edge Function uses service_role. This project does not auto-grant table
-- privileges to service_role (it had only Dxtm), so embed could not read or write answers.
-- Least privilege: read both tables, write only the embedding column.
grant select on public.rounds, public.answers to service_role;
grant update (embedding) on public.answers to service_role;
