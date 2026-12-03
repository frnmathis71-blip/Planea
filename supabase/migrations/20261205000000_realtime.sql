-- =============================================================================
-- Planea — étape 7 : temps réel entre membres + présence
-- =============================================================================
--
-- Chaque projet a un canal Realtime **privé** nommé « project:<id> ».
--   * La base y diffuse elle-même les changements (tâches, dépendances, membres,
--     projet) grâce à realtime.broadcast_changes. Contrairement à l'écoute
--     directe des tables (postgres_changes), une suppression n'est envoyée
--     qu'aux membres du projet, avec la ligne complète.
--   * Les navigateurs y publient leur présence (qui est connecté, quelle tâche
--     chacun regarde ou modifie).
-- Les règles RLS de realtime.messages décident qui peut écouter et publier.

-- -----------------------------------------------------------------------------
-- Diffusion des changements
-- -----------------------------------------------------------------------------
create or replace function public.broadcast_project_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  pid uuid;
begin
  if tg_table_name = 'projects' then
    pid := coalesce(new.id, old.id);
  else
    pid := coalesce(new.project_id, old.project_id);
  end if;

  -- suppression du projet entier : ses membres n'ont plus rien à recevoir
  if tg_op = 'DELETE' and tg_table_name <> 'projects'
     and not exists (select 1 from public.projects where id = pid) then
    return null;
  end if;

  perform realtime.broadcast_changes(
    'project:' || pid::text,  -- canal
    tg_op,                    -- nom de l'événement : INSERT, UPDATE, DELETE
    tg_op,
    tg_table_name,
    tg_table_schema,
    new,
    old
  );
  return null;
end;
$$;

revoke execute on function public.broadcast_project_change() from public, anon, authenticated;

create trigger tasks_broadcast
  after insert or update or delete on public.tasks
  for each row execute function public.broadcast_project_change();

create trigger task_dependencies_broadcast
  after insert or delete on public.task_dependencies
  for each row execute function public.broadcast_project_change();

create trigger project_members_broadcast
  after insert or update or delete on public.project_members
  for each row execute function public.broadcast_project_change();

create trigger projects_broadcast
  after update or delete on public.projects
  for each row execute function public.broadcast_project_change();

-- Les tâches sont désormais diffusées par le déclencheur ci-dessus : inutile de
-- les garder dans la publication des « postgres_changes ».
alter publication supabase_realtime drop table public.tasks, public.task_dependencies, public.project_members;

-- -----------------------------------------------------------------------------
-- Qui peut utiliser le canal d'un projet
-- -----------------------------------------------------------------------------
create or replace function public.can_use_project_topic(p_topic text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_topic like 'project:%' and exists (
    select 1 from public.project_members m
    where m.user_id = (select auth.uid())
      and m.project_id::text = substr(p_topic, length('project:') + 1)
  );
$$;

revoke execute on function public.can_use_project_topic(text) from public, anon;
grant execute on function public.can_use_project_topic(text) to authenticated;

-- Écouter : changements diffusés par la base et présence des autres membres
create policy "realtime: les membres écoutent leur projet" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and public.can_use_project_topic((select realtime.topic()))
  );

-- Publier : uniquement sa présence. Les navigateurs ne peuvent pas envoyer de
-- « broadcast », donc pas de faux événements de modification.
create policy "realtime: les membres publient leur présence" on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and public.can_use_project_topic((select realtime.topic()))
  );
