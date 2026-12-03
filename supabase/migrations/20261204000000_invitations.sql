-- =============================================================================
-- Planea — étape 4 : invitations par e-mail, liens d'invitation, gestion des rôles
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Garde-fous sur les invitations par e-mail
-- -----------------------------------------------------------------------------
create or replace function public.check_invitation()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Quota Brevo gratuit : 300 e-mails/jour pour tout le site. On limite chaque
  -- personne à 30 invitations par 24 h pour qu'un seul compte ne puisse pas l'épuiser.
  if (
    select count(*) from public.invitations
    where invited_by = new.invited_by and created_at > now() - interval '1 day'
  ) >= 30 then
    raise exception 'Limite atteinte : 30 invitations par jour au maximum. Réessaie demain.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.project_members m
    join auth.users u on u.id = m.user_id
    where m.project_id = new.project_id and lower(u.email) = new.email
  ) then
    raise exception 'Cette personne fait déjà partie du projet.' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger invitations_check
  before insert on public.invitations
  for each row execute function public.check_invitation();

-- -----------------------------------------------------------------------------
-- Liens d'invitation partageables (optionnels, avec expiration)
-- -----------------------------------------------------------------------------
create table public.invite_links (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  role        public.project_role not null check (role in ('member', 'viewer')),
  token       text not null unique default encode(gen_random_bytes(18), 'hex'),
  expires_at  timestamptz not null,
  created_by  uuid references public.profiles (id) on delete set null,
  revoked     boolean not null default false,
  created_at  timestamptz not null default now(),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
create index on public.invite_links (project_id);

alter table public.invite_links enable row level security;

revoke update on public.invite_links from authenticated;
grant update (revoked) on public.invite_links to authenticated;
revoke all on public.invite_links from anon;

create policy "invite_links: lecture owner/admin" on public.invite_links
  for select to authenticated
  using (public.has_project_role(project_id, array['owner','admin']::public.project_role[]));
create policy "invite_links: création owner/admin" on public.invite_links
  for insert to authenticated
  with check (
    public.has_project_role(project_id, array['owner','admin']::public.project_role[])
    and created_by = (select auth.uid())
    and revoked = false
  );
create policy "invite_links: révocation owner/admin" on public.invite_links
  for update to authenticated
  using (public.has_project_role(project_id, array['owner','admin']::public.project_role[]))
  with check (revoked = true);

-- Aperçu d'un lien (le visiteur n'est pas encore membre et ne peut pas lire le projet)
create or replace function public.invite_link_preview(p_token text)
returns table (project_name text, role public.project_role, valid boolean)
language sql stable security definer set search_path = ''
as $$
  select p.name, l.role, (not l.revoked and l.expires_at > now() and not p.archived)
  from public.invite_links l
  join public.projects p on p.id = l.project_id
  where l.token = p_token;
$$;

-- Rejoindre un projet grâce à un lien valide
create or replace function public.join_by_link(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  lnk public.invite_links;
begin
  if (select auth.uid()) is null then
    raise exception 'Non connecté';
  end if;

  select l.* into lnk
  from public.invite_links l
  join public.projects p on p.id = l.project_id
  where l.token = p_token and not l.revoked and l.expires_at > now() and not p.archived;

  if not found then
    raise exception 'Lien d''invitation invalide ou expiré';
  end if;

  -- déjà membre : on garde son rôle actuel
  insert into public.project_members (project_id, user_id, role)
  values (lnk.project_id, (select auth.uid()), lnk.role)
  on conflict (project_id, user_id) do nothing;

  return lnk.project_id;
end;
$$;

revoke execute on function public.invite_link_preview(text), public.join_by_link(text) from public, anon;
grant execute on function public.invite_link_preview(text), public.join_by_link(text) to authenticated;

-- Les fonctions de trigger n'ont pas à être appelables via l'API
revoke execute on function public.check_invitation(), public.handle_new_user(), public.handle_new_project(),
  public.touch_task(), public.log_task_change() from public, anon, authenticated;
