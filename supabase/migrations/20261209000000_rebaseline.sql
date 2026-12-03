-- =============================================================================
-- Planea — prévu / réalisé : nouvelle référence de dates prévues
--
-- Les dates prévues (planned_start / planned_end) sont figées à la création de
-- chaque tâche : touch_task les protège à chaque modification. Le propriétaire
-- ou un administrateur peut prendre le planning actuel comme nouvelle référence
-- (par exemple après une replanification validée avec le client ou le prof).
-- =============================================================================

create or replace function public.touch_task()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  -- auteur de la modification, s'il existe encore (pas pendant la suppression de son compte)
  new.updated_by := (select p.id from public.profiles p where p.id = (select auth.uid()));
  if tg_op = 'INSERT' then
    new.created_by := new.updated_by;
    new.planned_start := coalesce(new.planned_start, new.start_date);
    new.planned_end := coalesce(new.planned_end, new.end_date);
  else
    -- les dates prévues ne bougent pas avec la tâche, sauf nouvelle référence
    -- demandée par rebaseline_project (réglage local à la transaction)
    if coalesce(current_setting('planea.rebaseline', true), '') <> 'on' then
      new.planned_start := old.planned_start;
      new.planned_end := old.planned_end;
    end if;
    new.created_by := case when new.created_by is null then null else old.created_by end;
    new.project_id := old.project_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.touch_task() from public, anon, authenticated;

create or replace function public.rebaseline_project(p_project uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  n integer;
begin
  if not public.has_project_role(p_project, array['owner','admin']::public.project_role[]) then
    raise exception 'Seuls le propriétaire et les administrateurs peuvent changer les dates prévues.' using errcode = 'P0001';
  end if;
  perform set_config('planea.rebaseline', 'on', true);
  update public.tasks
  set planned_start = start_date, planned_end = end_date
  where project_id = p_project
    and (planned_start is distinct from start_date or planned_end is distinct from end_date);
  get diagnostics n = row_count;
  perform set_config('planea.rebaseline', 'off', true);
  return n;
end;
$$;

revoke execute on function public.rebaseline_project(uuid) from public, anon;
grant execute on function public.rebaseline_project(uuid) to authenticated;
