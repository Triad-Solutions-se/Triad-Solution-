-- Projekt: arkivera (återställbart) och radera (permanent).
--
-- Arkivering är en egen tidsstämpel och inte ett statusvärde, så att projektet
-- får tillbaka sin status (Pågår, Idé …) när det återställs.

alter table public.projects
  add column if not exists archived_at timestamptz;

-- Raderar ett projekt i en och samma transaktion.
--   Försvinner: uppgifter (här), samt tidspass, leads, filrader och
--               supermind-trådar (on delete cascade).
--   Behålls:    möten, dokument, fakturor, intäkter, kostnader och
--               återkommande intäkter — de tappar bara projektkopplingen
--               (on delete set null).
-- Returnerar sökvägarna till projektets filer: själva filerna ligger i Storage
-- och måste tas bort via dess API, inte via SQL.
-- security invoker: RLS gäller, bara medlemmar kan radera.
create or replace function public.delete_project(p_project_id uuid)
returns text[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  paths text[];
begin
  select coalesce(array_agg(f.file_path), '{}') into paths
    from public.project_files f
   where f.project_id = p_project_id;

  delete from public.tasks where project_id = p_project_id;
  delete from public.projects where id = p_project_id;
  if not found then
    raise exception 'Projektet finns inte.';
  end if;

  return paths;
end;
$$;
