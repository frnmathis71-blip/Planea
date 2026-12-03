-- =============================================================================
-- Planea — schéma initial (MVP) + règles Row Level Security
-- Principe : une ligne n'est visible que si l'utilisateur est membre du projet
-- auquel elle appartient. L'isolement est garanti par la base, pas par l'UI.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Types
-- -----------------------------------------------------------------------------
create type public.project_role as enum ('owner', 'admin', 'member', 'viewer');
create type public.invitation_status as enum ('pending', 'accepted', 'declined', 'cancelled');
create type public.task_kind as enum ('task', 'phase', 'milestone');

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  pseudo      text not null check (char_length(pseudo) between 1 and 40),
  avatar_url  text,
  color       text not null default '#6366f1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at  timestamptz not null default now()
);

create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  description text not null default '',
  start_date  date,
  end_date    date,
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.project_members (
  project_id  uuid not null references public.projects (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  role        public.project_role not null,
  joined_at   timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index on public.project_members (user_id);
-- Un seul propriétaire par projet
create unique index project_single_owner on public.project_members (project_id) where role = 'owner';

create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  email       text not null check (email = lower(email)),
  role        public.project_role not null check (role <> 'owner'),
  token       text not null unique default encode(gen_random_bytes(24), 'hex'),
  status      public.invitation_status not null default 'pending',
  invited_by  uuid references public.profiles (id) on delete set null,
  expires_at  timestamptz not null default now() + interval '14 days',
  created_at  timestamptz not null default now()
);
create index on public.invitations (email) where status = 'pending';
create unique index invitations_one_pending on public.invitations (project_id, email) where status = 'pending';

create table public.tasks (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects (id) on delete cascade,
  parent_id       uuid,
  kind            public.task_kind not null default 'task',
  title           text not null check (char_length(title) between 1 and 200),
  start_date      date not null,
  end_date        date not null,
  progress        smallint not null default 0 check (progress between 0 and 100),
  assignee_id     uuid references public.profiles (id) on delete set null,
  estimated_hours numeric(6,1),
  sort_order      double precision not null default 0,
  planned_start   date,   -- dates prévues d'origine (prévu / réalisé)
  planned_end     date,
  created_by      uuid references public.profiles (id) on delete set null,
  updated_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (end_date >= start_date),
  unique (id, project_id),
  foreign key (parent_id, project_id) references public.tasks (id, project_id) on delete cascade
);
create index on public.tasks (project_id, sort_order);

create table public.task_dependencies (
  project_id  uuid not null,
  source_id   uuid not null,
  target_id   uuid not null,
  type        text not null default 'finish_to_start' check (type = 'finish_to_start'),
  primary key (source_id, target_id),
  check (source_id <> target_id),
  foreign key (source_id, project_id) references public.tasks (id, project_id) on delete cascade,
  foreign key (target_id, project_id) references public.tasks (id, project_id) on delete cascade
);
create index on public.task_dependencies (project_id);

create table public.comments (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null,
  task_id     uuid not null,
  author_id   uuid references public.profiles (id) on delete set null,
  body        text not null check (char_length(body) between 1 and 5000),
  mentions    uuid[] not null default '{}',
  created_at  timestamptz not null default now(),
  foreign key (task_id, project_id) references public.tasks (id, project_id) on delete cascade
);
create index on public.comments (task_id, created_at);

create table public.attachments (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null,
  task_id       uuid not null,
  storage_path  text not null,
  name          text not null,
  author_id     uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (task_id, project_id) references public.tasks (id, project_id) on delete cascade
);

create table public.activity_log (
  id          bigint generated always as identity primary key,
  project_id  uuid not null references public.projects (id) on delete cascade,
  actor_id    uuid references public.profiles (id) on delete set null,
  action      text not null,
  entity      text not null,
  entity_id   uuid,
  before      jsonb,
  after       jsonb,
  created_at  timestamptz not null default now()
);
create index on public.activity_log (project_id, created_at desc);

create table public.notifications (
  id            uuid primary key default gen_random_uuid(),
  recipient_id  uuid not null references public.profiles (id) on delete cascade,
  type          text not null,
  link          text,
  payload       jsonb not null default '{}',
  read          boolean not null default false,
  created_at    timestamptz not null default now()
);
create index on public.notifications (recipient_id, read, created_at desc);

-- -----------------------------------------------------------------------------
-- Fonctions d'aide (security definer : évite la récursion RLS sur project_members)
-- -----------------------------------------------------------------------------
create or replace function public.my_project_role(p_project uuid)
returns public.project_role
language sql stable security definer set search_path = ''
as $$
  select role from public.project_members
  where project_id = p_project and user_id = (select auth.uid());
$$;

create or replace function public.is_project_member(p_project uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.project_members
    where project_id = p_project and user_id = (select auth.uid())
  );
$$;

create or replace function public.has_project_role(p_project uuid, p_roles public.project_role[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.my_project_role(p_project) = any (p_roles), false);
$$;

create or replace function public.shares_project_with(p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.project_members a
    join public.project_members b on a.project_id = b.project_id
    where a.user_id = (select auth.uid()) and b.user_id = p_user
  );
$$;

create or replace function public.my_email()
returns text
language sql stable
as $$ select lower(coalesce((select auth.jwt()) ->> 'email', '')); $$;

-- -----------------------------------------------------------------------------
-- Triggers
-- -----------------------------------------------------------------------------

-- Profil créé automatiquement à l'inscription
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, pseudo)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'pseudo'), ''), split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Le créateur d'un projet en devient propriétaire
create or replace function public.handle_new_project()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.project_members (project_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger on_project_created
  after insert on public.projects
  for each row execute function public.handle_new_project();

-- Horodatage + auteur des modifications de tâches
create or replace function public.touch_task()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  if tg_op = 'INSERT' then
    new.created_by := (select auth.uid());
    new.planned_start := coalesce(new.planned_start, new.start_date);
    new.planned_end := coalesce(new.planned_end, new.end_date);
  else
    -- les dates prévues d'origine ne bougent pas avec la tâche
    new.planned_start := old.planned_start;
    new.planned_end := old.planned_end;
    new.created_by := old.created_by;
    new.project_id := old.project_id;
  end if;
  return new;
end;
$$;

create trigger tasks_touch
  before insert or update on public.tasks
  for each row execute function public.touch_task();

-- Historique des modifications de tâches
create or replace function public.log_task_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- suppression en cascade d'un projet entier : rien à historiser
  if tg_op = 'DELETE' and not exists (select 1 from public.projects where id = old.project_id) then
    return null;
  end if;
  insert into public.activity_log (project_id, actor_id, action, entity, entity_id, before, after)
  values (
    coalesce(new.project_id, old.project_id),
    (select auth.uid()),
    lower(tg_op),
    'task',
    coalesce(new.id, old.id),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end;
$$;

create trigger tasks_log
  after insert or update or delete on public.tasks
  for each row execute function public.log_task_change();

-- -----------------------------------------------------------------------------
-- Fonctions métier (RPC)
-- -----------------------------------------------------------------------------

-- Accepter une invitation (depuis l'espace de l'invité ou le lien reçu par e-mail).
-- L'e-mail de la session doit correspondre à l'e-mail invité.
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  inv public.invitations;
begin
  if (select auth.uid()) is null then
    raise exception 'Non connecté';
  end if;

  select * into inv from public.invitations
  where token = p_token and status = 'pending' and expires_at > now()
  for update;

  if not found then
    raise exception 'Invitation introuvable ou expirée';
  end if;
  if inv.email <> public.my_email() then
    raise exception 'Cette invitation est destinée à une autre adresse e-mail';
  end if;

  insert into public.project_members (project_id, user_id, role)
  values (inv.project_id, (select auth.uid()), inv.role)
  on conflict (project_id, user_id) do nothing;

  update public.invitations set status = 'accepted' where id = inv.id;
  return inv.project_id;
end;
$$;

create or replace function public.decline_invitation(p_invitation uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.invitations
  set status = 'declined'
  where id = p_invitation and status = 'pending' and email = public.my_email();
  if not found then
    raise exception 'Invitation introuvable';
  end if;
end;
$$;

-- Transférer la propriété à un autre membre (l'ancien propriétaire devient admin)
create or replace function public.transfer_ownership(p_project uuid, p_new_owner uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_project_role(p_project, array['owner']::public.project_role[]) then
    raise exception 'Seul le propriétaire peut transférer le projet';
  end if;
  if not exists (select 1 from public.project_members where project_id = p_project and user_id = p_new_owner) then
    raise exception 'Le nouveau propriétaire doit être membre du projet';
  end if;

  update public.project_members set role = 'admin'
  where project_id = p_project and user_id = (select auth.uid());
  update public.project_members set role = 'owner'
  where project_id = p_project and user_id = p_new_owner;
  update public.projects set owner_id = p_new_owner where id = p_project;
end;
$$;

-- Suppression du compte : supprime les projets dont on est propriétaire, puis le compte
create or replace function public.delete_my_account()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'Non connecté';
  end if;
  delete from public.projects where owner_id = me;
  delete from auth.users where id = me;
end;
$$;

-- Invitations en attente de l'utilisateur connecté (avec le nom du projet,
-- qu'il ne peut pas encore lire puisqu'il n'est pas membre)
create or replace function public.my_pending_invitations()
returns table (id uuid, token text, role public.project_role, project_name text, invited_by_pseudo text, expires_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select i.id, i.token, i.role, p.name, pr.pseudo, i.expires_at
  from public.invitations i
  join public.projects p on p.id = i.project_id
  left join public.profiles pr on pr.id = i.invited_by
  where i.status = 'pending' and i.expires_at > now() and i.email = public.my_email()
  order by i.created_at desc;
$$;

-- Aperçu d'une invitation à partir du jeton reçu par e-mail
create or replace function public.invitation_preview(p_token text)
returns table (project_name text, invited_by_pseudo text, role public.project_role, email text, valid boolean)
language sql stable security definer set search_path = ''
as $$
  select p.name, pr.pseudo, i.role, i.email, (i.status = 'pending' and i.expires_at > now())
  from public.invitations i
  join public.projects p on p.id = i.project_id
  left join public.profiles pr on pr.id = i.invited_by
  where i.token = p_token;
$$;

revoke execute on function public.accept_invitation(text), public.decline_invitation(uuid),
  public.transfer_ownership(uuid, uuid), public.delete_my_account(),
  public.my_pending_invitations(), public.invitation_preview(text) from public, anon;
grant execute on function public.accept_invitation(text), public.decline_invitation(uuid),
  public.transfer_ownership(uuid, uuid), public.delete_my_account(),
  public.my_pending_invitations(), public.invitation_preview(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Droits par colonne : empêche par exemple de modifier owner_id directement
-- -----------------------------------------------------------------------------
revoke update on public.projects from authenticated;
grant update (name, description, start_date, end_date, archived) on public.projects to authenticated;

revoke update on public.project_members from authenticated;
grant update (role) on public.project_members to authenticated;

revoke update on public.profiles from authenticated;
grant update (pseudo, avatar_url, color) on public.profiles to authenticated;

revoke update on public.invitations from authenticated;
grant update (status) on public.invitations to authenticated;

revoke insert, update, delete on public.activity_log from authenticated;
revoke insert on public.notifications from authenticated;
revoke update on public.notifications from authenticated;
grant update (read) on public.notifications to authenticated;

-- Aucun accès anonyme aux données
revoke all on all tables in schema public from anon;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.projects          enable row level security;
alter table public.project_members   enable row level security;
alter table public.invitations       enable row level security;
alter table public.tasks             enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.comments          enable row level security;
alter table public.attachments       enable row level security;
alter table public.activity_log      enable row level security;
alter table public.notifications     enable row level security;

-- profiles : soi-même et les coéquipiers
create policy "profiles: lecture soi + coéquipiers" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_project_with(id));
create policy "profiles: modification de son profil" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- projects
create policy "projects: lecture membres" on public.projects
  for select to authenticated
  using (public.is_project_member(id) or owner_id = (select auth.uid()));
create policy "projects: création par soi" on public.projects
  for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "projects: modification owner/admin" on public.projects
  for update to authenticated
  using (public.has_project_role(id, array['owner','admin']::public.project_role[]))
  with check (public.has_project_role(id, array['owner','admin']::public.project_role[]));
create policy "projects: suppression owner" on public.projects
  for delete to authenticated
  using (public.has_project_role(id, array['owner']::public.project_role[]));

-- project_members (les ajouts passent par accept_invitation / triggers)
create policy "members: lecture membres" on public.project_members
  for select to authenticated
  using (public.is_project_member(project_id));
create policy "members: changement de rôle par le propriétaire" on public.project_members
  for update to authenticated
  using (public.has_project_role(project_id, array['owner']::public.project_role[]) and role <> 'owner')
  with check (role <> 'owner');
create policy "members: retrait (admin) ou départ (soi)" on public.project_members
  for delete to authenticated
  using (
    role <> 'owner' and (
      user_id = (select auth.uid())
      or (
        public.has_project_role(project_id, array['owner','admin']::public.project_role[])
        -- un admin ne peut pas retirer un autre admin
        and (role <> 'admin' or public.has_project_role(project_id, array['owner']::public.project_role[]))
      )
    )
  );

-- invitations
create policy "invitations: lecture admin ou invité" on public.invitations
  for select to authenticated
  using (
    public.has_project_role(project_id, array['owner','admin']::public.project_role[])
    or email = public.my_email()
  );
create policy "invitations: création owner/admin" on public.invitations
  for insert to authenticated
  with check (
    public.has_project_role(project_id, array['owner','admin']::public.project_role[])
    and invited_by = (select auth.uid())
    and status = 'pending'
    -- seul le propriétaire peut inviter un administrateur
    and (role <> 'admin' or public.has_project_role(project_id, array['owner']::public.project_role[]))
  );
create policy "invitations: annulation owner/admin" on public.invitations
  for update to authenticated
  using (public.has_project_role(project_id, array['owner','admin']::public.project_role[]) and status = 'pending')
  with check (status = 'cancelled');

-- tasks : lecture tous membres ; création/suppression owner/admin ; modification owner/admin/member
create policy "tasks: lecture" on public.tasks
  for select to authenticated using (public.is_project_member(project_id));
create policy "tasks: création" on public.tasks
  for insert to authenticated
  with check (public.has_project_role(project_id, array['owner','admin']::public.project_role[]));
create policy "tasks: modification" on public.tasks
  for update to authenticated
  using (public.has_project_role(project_id, array['owner','admin','member']::public.project_role[]))
  with check (public.has_project_role(project_id, array['owner','admin','member']::public.project_role[]));
create policy "tasks: suppression" on public.tasks
  for delete to authenticated
  using (public.has_project_role(project_id, array['owner','admin']::public.project_role[]));

-- task_dependencies : éditables par ceux qui peuvent modifier les tâches
create policy "deps: lecture" on public.task_dependencies
  for select to authenticated using (public.is_project_member(project_id));
create policy "deps: écriture" on public.task_dependencies
  for all to authenticated
  using (public.has_project_role(project_id, array['owner','admin','member']::public.project_role[]))
  with check (public.has_project_role(project_id, array['owner','admin','member']::public.project_role[]));

-- comments : tout membre (lecteur compris) peut commenter
create policy "comments: lecture" on public.comments
  for select to authenticated using (public.is_project_member(project_id));
create policy "comments: création" on public.comments
  for insert to authenticated
  with check (public.is_project_member(project_id) and author_id = (select auth.uid()));
create policy "comments: modification par l'auteur" on public.comments
  for update to authenticated
  using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "comments: suppression auteur ou admin" on public.comments
  for delete to authenticated
  using (author_id = (select auth.uid())
         or public.has_project_role(project_id, array['owner','admin']::public.project_role[]));

-- attachments
create policy "attachments: lecture" on public.attachments
  for select to authenticated using (public.is_project_member(project_id));
create policy "attachments: dépôt" on public.attachments
  for insert to authenticated
  with check (public.has_project_role(project_id, array['owner','admin','member']::public.project_role[])
              and author_id = (select auth.uid()));
create policy "attachments: suppression auteur ou admin" on public.attachments
  for delete to authenticated
  using (author_id = (select auth.uid())
         or public.has_project_role(project_id, array['owner','admin']::public.project_role[]));

-- activity_log : lecture seule (écrit par triggers)
create policy "activity: lecture" on public.activity_log
  for select to authenticated using (public.is_project_member(project_id));

-- notifications : uniquement les siennes
create policy "notifications: lecture" on public.notifications
  for select to authenticated using (recipient_id = (select auth.uid()));
create policy "notifications: marquer lu" on public.notifications
  for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));
create policy "notifications: suppression" on public.notifications
  for delete to authenticated using (recipient_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Temps réel
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table
  public.tasks, public.task_dependencies, public.comments, public.project_members, public.notifications;
