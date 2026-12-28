-- Schemalagt fakturamejl: ett utkast kan mejlas automatiskt på sitt
-- fakturadatum, även när det inte kommer från återkommande fakturering (0038).
--
-- - invoices.send_on_issue_date: utkastet mejlas av den dagliga körningen
--   (/api/cron/invoices) första gången den går på eller efter issued_at.
--   Flyttas fakturadatumet följer utskicket med.
-- - invoices.scheduled_send_error: varför det senaste schemalagda utskicket
--   misslyckades. Schemat slås då av — det görs inget nytt försök förrän någon
--   har åtgärdat felet och schemalagt fakturan igen.
--
-- Triggern släcker schemat så fort fakturan lämnar utkast, oavsett hur, så att
-- en faktura som återställs till utkast aldrig mejlas av ett gammalt schema.
-- Hela filen är idempotent.

alter table public.invoices
  add column if not exists send_on_issue_date   boolean not null default false,
  add column if not exists scheduled_send_error text;

create index if not exists invoices_scheduled_send_idx
  on public.invoices (issued_at) where send_on_issue_date;

create or replace function public.invoices_clear_schedule() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if NEW.status <> 'draft' then
    NEW.send_on_issue_date := false;
    NEW.scheduled_send_error := null;
  end if;
  return NEW;
end;
$$;

drop trigger if exists invoices_clear_schedule on public.invoices;
create trigger invoices_clear_schedule
  before insert or update on public.invoices
  for each row execute function public.invoices_clear_schedule();
