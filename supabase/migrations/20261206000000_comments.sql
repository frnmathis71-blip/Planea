-- =============================================================================
-- Planea — étape 8 : commentaires, @mentions, notifications
-- =============================================================================

-- Un commentaire ne se modifie pas après coup (on le supprime et on réécrit) :
-- ainsi les mentions, et les notifications qu'elles ont créées, restent cohérentes.
revoke update on public.comments from authenticated;
drop policy if exists "comments: modification par l'auteur" on public.comments;

-- -----------------------------------------------------------------------------
-- Avant l'enregistrement : mentions nettoyées
-- -----------------------------------------------------------------------------
create or replace function public.prepare_comment()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.body := btrim(new.body);
  if new.body = '' then
    raise exception 'Le commentaire est vide.' using errcode = 'P0001';
  end if;
  new.created_at := now();
  -- on ne garde que des membres du projet, sans doublon et sans l'auteur
  new.mentions := coalesce(array(
    select distinct m.user_id
    from unnest(new.mentions) as u(id)
    join public.project_members m on m.user_id = u.id and m.project_id = new.project_id
    where m.user_id is distinct from new.author_id
  ), '{}');
  return new;
end;
$$;

create trigger comments_prepare
  before insert on public.comments
  for each row execute function public.prepare_comment();

-- -----------------------------------------------------------------------------
-- Après l'enregistrement : notifications
--   * chaque personne mentionnée ;
--   * le responsable de la tâche, s'il n'est ni l'auteur ni déjà mentionné.
-- Le navigateur ne peut pas créer de notification lui-même (insert révoqué).
-- -----------------------------------------------------------------------------
create or replace function public.notify_comment()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  t record;
  author_name text;
  base jsonb;
begin
  select tk.title, tk.assignee_id, p.name as project_name
    into t
  from public.tasks tk
  join public.projects p on p.id = tk.project_id
  where tk.id = new.task_id;

  select pseudo into author_name from public.profiles where id = new.author_id;

  base := jsonb_build_object(
    'project_id', new.project_id,
    'project_name', t.project_name,
    'task_id', new.task_id,
    'task_title', t.title,
    'comment_id', new.id,
    'author_id', new.author_id,
    'author_name', coalesce(author_name, 'Quelqu''un'),
    'excerpt', left(new.body, 140)
  );

  insert into public.notifications (recipient_id, type, link, payload)
  select u.id, 'mention', '/projets/' || new.project_id || '?tache=' || new.task_id, base
  from unnest(new.mentions) as u(id);

  if t.assignee_id is not null
     and t.assignee_id is distinct from new.author_id
     and not (t.assignee_id = any (new.mentions))
     and exists (select 1 from public.project_members m where m.project_id = new.project_id and m.user_id = t.assignee_id) then
    insert into public.notifications (recipient_id, type, link, payload)
    values (t.assignee_id, 'comment', '/projets/' || new.project_id || '?tache=' || new.task_id, base);
  end if;

  return null;
end;
$$;

create trigger comments_notify
  after insert on public.comments
  for each row execute function public.notify_comment();

-- Les commentaires arrivent en direct chez les autres membres, par le canal du projet
create trigger comments_broadcast
  after insert or delete on public.comments
  for each row execute function public.broadcast_project_change();

alter publication supabase_realtime drop table public.comments;

revoke execute on function public.prepare_comment(), public.notify_comment() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Notifications : on garde les 200 plus récentes par personne
-- -----------------------------------------------------------------------------
create or replace function public.trim_notifications()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.notifications
  where recipient_id = new.recipient_id
    and id in (
      select id from public.notifications
      where recipient_id = new.recipient_id
      order by created_at desc
      offset 200
    );
  return null;
end;
$$;

create trigger notifications_trim
  after insert on public.notifications
  for each row execute function public.trim_notifications();

revoke execute on function public.trim_notifications() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Notifications en direct : canal privé « user:<id> » de chaque personne
-- -----------------------------------------------------------------------------
create or replace function public.broadcast_notification()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform realtime.broadcast_changes('user:' || new.recipient_id::text, 'INSERT', 'INSERT', tg_table_name, tg_table_schema, new, null);
  return null;
end;
$$;

create trigger notifications_broadcast
  after insert on public.notifications
  for each row execute function public.broadcast_notification();

revoke execute on function public.broadcast_notification() from public, anon, authenticated;

alter publication supabase_realtime drop table public.notifications;

create policy "realtime: chacun écoute ses notifications" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'user:' || (select auth.uid())::text
  );
