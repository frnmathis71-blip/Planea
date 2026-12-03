-- =============================================================================
-- Planea — étape 10 : mode démo
--
-- « Essayer la démo » connecte le visiteur en ANONYME (Supabase Auth, connexion
-- anonyme) puis lui crée SA copie d'un espace d'exemple. Chaque visiteur a donc
-- son bac à sable : personne ne peut casser la démo des autres, et aucun mot de
-- passe partagé ne circule.
--
-- Les coéquipiers de la démo (Léa, Hugo, Mme Durand) sont des comptes fictifs
-- sans mot de passe : impossible de s'y connecter.
--
-- À activer dans le tableau de bord : Authentication → Sign In / Providers →
-- « Allow anonymous sign-ins » (et un captcha, recommandé par Supabase).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Correctif : historique des tâches pendant la suppression d'un compte.
-- Supprimer un compte supprime ses projets ET retire son nom des tâches
-- (assignee_id -> null). Ce retrait arrivait parfois après la disparition du
-- projet : l'historique ne pouvait plus être écrit et la suppression échouait.
-- On n'historise donc rien pour un projet qui n'existe plus, quelle que soit l'opération.
-- -----------------------------------------------------------------------------
create or replace function public.log_task_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.projects where id = coalesce(new.project_id, old.project_id)) then
    return null;
  end if;
  insert into public.activity_log (project_id, actor_id, action, entity, entity_id, before, after)
  values (
    coalesce(new.project_id, old.project_id),
    -- auteur, s'il existe encore (pas pendant la suppression de son compte)
    (select p.id from public.profiles p where p.id = (select auth.uid())),
    lower(tg_op),
    'task',
    coalesce(new.id, old.id),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end;
$$;

-- Même cause côté horodatage : à la suppression d'un compte, la base remet
-- created_by / updated_by à null dans les projets des autres, mais touch_task
-- y réécrivait l'identifiant du compte supprimé. On garde désormais le null.
create or replace function public.touch_task()
returns trigger
language plpgsql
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
    -- les dates prévues d'origine ne bougent pas avec la tâche
    new.planned_start := old.planned_start;
    new.planned_end := old.planned_end;
    new.created_by := case when new.created_by is null then null else old.created_by end;
    new.project_id := old.project_id;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Session anonyme ?
-- -----------------------------------------------------------------------------
create or replace function public.is_anonymous()
returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false)
$$;

-- Un compte anonyme n'a pas d'e-mail : pseudo « Visiteur » par défaut
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, pseudo)
  values (
    new.id,
    left(coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'pseudo'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Visiteur'
    ), 40)
  );
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Garde-fous pour les visiteurs anonymes
-- -----------------------------------------------------------------------------
-- Pas d'invitation par e-mail (le service d'envoi ne doit pas servir à du spam)
create policy "invitations: pas pour les visiteurs" on public.invitations
  as restrictive for insert to authenticated
  with check (not public.is_anonymous());

-- Pas de lien d'invitation non plus
create policy "invite_links: pas pour les visiteurs" on public.invite_links
  as restrictive for insert to authenticated
  with check (not public.is_anonymous());

-- Un visiteur ne rejoint pas les vrais projets des autres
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
  if public.is_anonymous() then
    raise exception 'Crée un compte pour rejoindre ce projet (tu es en mode démo).' using errcode = 'P0001';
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

-- Au plus 5 projets par visiteur
create or replace function public.limit_demo_projects()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if public.is_anonymous()
     and (select count(*) from public.projects where owner_id = new.owner_id) >= 5 then
    raise exception 'Mode démo : 5 projets au maximum. Crée un compte pour aller plus loin.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger projects_limit_demo
  before insert on public.projects
  for each row execute function public.limit_demo_projects();

-- -----------------------------------------------------------------------------
-- Coéquipiers fictifs (sans mot de passe, bannis : aucune connexion possible)
-- -----------------------------------------------------------------------------
create or replace function public.demo_bot_ids()
returns uuid[]
language sql immutable
as $$
  select array[
    'de300000-0000-4000-8000-000000000001',  -- Léa
    'de300000-0000-4000-8000-000000000002',  -- Hugo
    'de300000-0000-4000-8000-000000000003'   -- Mme Durand
  ]::uuid[]
$$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, banned_until, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'de300000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'lea@demo.planea.invalid', '', '{"provider":"demo"}', '{"pseudo":"Léa"}', 'infinity', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'de300000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'hugo@demo.planea.invalid', '', '{"provider":"demo"}', '{"pseudo":"Hugo"}', 'infinity', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'de300000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'durand@demo.planea.invalid', '', '{"provider":"demo"}', '{"pseudo":"Mme Durand"}', 'infinity', now(), now())
on conflict (id) do nothing;

update public.profiles set color = '#10b981' where id = 'de300000-0000-4000-8000-000000000001';
update public.profiles set color = '#f59e0b' where id = 'de300000-0000-4000-8000-000000000002';
update public.profiles set color = '#ef4444' where id = 'de300000-0000-4000-8000-000000000003';

-- -----------------------------------------------------------------------------
-- Espace de démo du visiteur
-- Dates calculées à partir d'aujourd'hui : la démo a toujours l'air « en cours ».
-- -----------------------------------------------------------------------------
create or replace function public.create_demo_workspace()
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  me_name text;
  d0 date := current_date;
  lea constant uuid := 'de300000-0000-4000-8000-000000000001';
  hugo constant uuid := 'de300000-0000-4000-8000-000000000002';
  durand constant uuid := 'de300000-0000-4000-8000-000000000003';
  p1 uuid := gen_random_uuid();
  p2 uuid := gen_random_uuid();
  -- tâches du projet 1
  ph1 uuid := gen_random_uuid(); t11 uuid := gen_random_uuid(); t12 uuid := gen_random_uuid(); t13 uuid := gen_random_uuid(); m11 uuid := gen_random_uuid();
  ph2 uuid := gen_random_uuid(); t21 uuid := gen_random_uuid(); t22 uuid := gen_random_uuid(); t23 uuid := gen_random_uuid(); t24 uuid := gen_random_uuid();
  ph3 uuid := gen_random_uuid(); t31 uuid := gen_random_uuid(); t32 uuid := gen_random_uuid(); t33 uuid := gen_random_uuid(); m31 uuid := gen_random_uuid();
  m1 uuid := gen_random_uuid();
  -- tâches du projet 2
  q1 uuid := gen_random_uuid(); q11 uuid := gen_random_uuid(); q12 uuid := gen_random_uuid(); q13 uuid := gen_random_uuid(); q2 uuid := gen_random_uuid();
  c uuid;
begin
  if me is null then
    raise exception 'Non connecté';
  end if;
  -- déjà un espace : on n'en recrée pas (double clic, retour arrière…)
  select m.project_id into c
  from public.project_members m join public.projects p on p.id = m.project_id
  where m.user_id = me and m.role = 'owner'
  order by p.created_at desc limit 1;
  if c is not null then
    return c;
  end if;

  select pseudo into me_name from public.profiles where id = me;

  -- ------------------------------------------------ projet 1 : le visiteur est propriétaire
  insert into public.projects (id, name, description, start_date, end_date, owner_id)
  values (p1, 'Exposé d’histoire : la révolution industrielle',
          'Dossier écrit et oral de 15 minutes, en groupe de trois. Mme Durand suit l’avancement en lectrice.',
          d0 - 14, d0 + 21, me);
  insert into public.project_members (project_id, user_id, role) values
    (p1, lea, 'admin'), (p1, hugo, 'member'), (p1, durand, 'viewer');

  insert into public.tasks (id, project_id, parent_id, kind, title, start_date, end_date, progress, assignee_id, sort_order) values
    (ph1, p1, null, 'phase',     'Recherche',                                  d0 - 14, d0 - 3,  0,   null,  1000),
    (t11, p1, ph1,  'task',      'Choisir le sujet et la problématique',       d0 - 14, d0 - 12, 100, me,    1000),
    (m11, p1, ph1,  'milestone', 'Problématique validée par Mme Durand',       d0 - 11, d0 - 11, 0,   null,  1500),
    (t12, p1, ph1,  'task',      'Recherche documentaire (Gallica, CDI)',      d0 - 11, d0 - 6,  100, lea,   2000),
    (t13, p1, ph1,  'task',      'Lecture et fiches de synthèse',              d0 - 5,  d0 - 3,  80,  hugo,  3000),
    (ph2, p1, null, 'phase',     'Rédaction',                                  d0 - 2,  d0 + 8,  0,   null,  2000),
    (t21, p1, ph2,  'task',      'Plan détaillé',                              d0 - 2,  d0,      60,  me,    1000),
    (t22, p1, ph2,  'task',      'Partie 1 : machines et énergie',             d0 + 1,  d0 + 5,  0,   lea,   2000),
    (t23, p1, ph2,  'task',      'Partie 2 : la condition ouvrière',           d0 + 1,  d0 + 5,  0,   hugo,  3000),
    (t24, p1, ph2,  'task',      'Introduction et conclusion',                 d0 + 6,  d0 + 8,  0,   me,    4000),
    (ph3, p1, null, 'phase',     'Oral',                                       d0 + 9,  d0 + 18, 0,   null,  3000),
    (t31, p1, ph3,  'task',      'Diaporama',                                  d0 + 9,  d0 + 14, 0,   lea,   1000),
    (t32, p1, ph3,  'task',      'Répétition générale',                        d0 + 15, d0 + 16, 0,   me,    2000),
    (t33, p1, ph3,  'task',      'Impression du dossier',                      d0 + 17, d0 + 17, 0,   hugo,  3000),
    (m31, p1, ph3,  'milestone', 'Rendu du dossier',                           d0 + 18, d0 + 18, 0,   null,  4000),
    (m1,  p1, null, 'milestone', 'Oral devant la classe',                      d0 + 21, d0 + 21, 0,   null,  4000);

  insert into public.task_dependencies (project_id, source_id, target_id) values
    (p1, t11, t12), (p1, t12, t13), (p1, t13, t21), (p1, t21, t22), (p1, t21, t23),
    (p1, t22, t24), (p1, t23, t24), (p1, t24, t31), (p1, t31, t32), (p1, t32, t33),
    (p1, t33, m31), (p1, m31, m1);

  -- commentaires (les notifications partent toutes seules, voir notify_comment)
  insert into public.comments (id, project_id, task_id, author_id, body, mentions) values
    (gen_random_uuid(), p1, t12, lea, 'J’ai trouvé une dizaine de gravures d’usines sur Gallica, je les ai mises dans le dossier partagé.', '{}');
  update public.comments set created_at = now() - interval '6 days 3 hours' where task_id = t12;

  insert into public.comments (id, project_id, task_id, author_id, body, mentions)
  values (gen_random_uuid(), p1, t21, hugo, '@' || me_name || ' je propose de suivre l’ordre chronologique : machines, puis usines, puis vie ouvrière. Tu valides ?', array[me])
  returning id into c;
  update public.comments set created_at = now() - interval '1 day 2 hours' where id = c;
  update public.notifications set created_at = now() - interval '1 day 2 hours' where payload ->> 'comment_id' = c::text;

  insert into public.comments (id, project_id, task_id, author_id, body, mentions)
  values (gen_random_uuid(), p1, t21, durand, 'Pensez à annoncer clairement la problématique dès l’introduction. Le plan me semble bien parti.', '{}')
  returning id into c;
  update public.comments set created_at = now() - interval '2 hours' where id = c;
  update public.notifications set created_at = now() - interval '2 hours' where payload ->> 'comment_id' = c::text;

  insert into public.comments (id, project_id, task_id, author_id, body, mentions) values
    (gen_random_uuid(), p1, t31, lea, '@Hugo tu pourras me passer tes photos de la filature pour le diaporama ?', array[hugo]);
  update public.comments set created_at = now() - interval '5 hours' where task_id = t31;

  -- ------------------------------------------------ projet 2 : le visiteur est simple membre
  insert into public.projects (id, name, description, start_date, end_date, owner_id)
  values (p2, 'Club photo : exposition de fin d’année', 'Sélection, tirages et accrochage des photos du club.', d0 - 20, d0 + 12, lea);
  insert into public.project_members (project_id, user_id, role) values (p2, me, 'member'), (p2, hugo, 'member');
  insert into public.tasks (id, project_id, parent_id, kind, title, start_date, end_date, progress, assignee_id, sort_order) values
    (q1,  p2, null, 'phase',     'Préparation',          d0 - 20, d0 + 5,  0,   null, 1000),
    (q11, p2, q1,   'task',      'Sélection des photos', d0 - 20, d0 - 8,  100, lea,  1000),
    (q12, p2, q1,   'task',      'Tirages',              d0 - 1,  d0 + 2,  30,  me,   2000),
    (q13, p2, q1,   'task',      'Encadrement',          d0 + 3,  d0 + 5,  0,   hugo, 3000),
    (q2,  p2, null, 'milestone', 'Vernissage',           d0 + 12, d0 + 12, 0,   null, 2000);
  insert into public.task_dependencies (project_id, source_id, target_id) values
    (p2, q11, q12), (p2, q12, q13), (p2, q13, q2);

  return p1;
end;
$$;

revoke execute on function public.create_demo_workspace() from public, anon;
grant execute on function public.create_demo_workspace() to authenticated;

-- -----------------------------------------------------------------------------
-- Ménage : visiteurs de plus de 7 jours et projets qui ne comptent plus que
-- des coéquipiers fictifs. Planifié chaque nuit si pg_cron est activé
-- (Database → Extensions → pg_cron), sinon à lancer à la main.
-- -----------------------------------------------------------------------------
create or replace function public.purge_demo()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from auth.users u
  where coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false)
    and u.created_at < now() - interval '7 days';
  delete from public.projects p
  where not exists (
    select 1 from public.project_members m
    where m.project_id = p.id and not (m.user_id = any (public.demo_bot_ids()))
  );
  delete from public.notifications where recipient_id = any (public.demo_bot_ids());
end;
$$;

revoke execute on function public.purge_demo(), public.limit_demo_projects() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('planea-purge-demo', '17 3 * * *', 'select public.purge_demo()');
  end if;
end;
$$;
