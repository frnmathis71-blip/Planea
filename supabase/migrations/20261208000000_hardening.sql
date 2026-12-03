-- =============================================================================
-- Planea — durcissement signalé par le Security Advisor de Supabase
-- =============================================================================

-- search_path figé sur les fonctions qui n'en avaient pas
alter function public.my_email() set search_path = '';
alter function public.touch_task() set search_path = '';
alter function public.demo_bot_ids() set search_path = '';

-- Les fonctions d'aide des règles RLS n'ont pas à être appelables sans connexion
revoke execute on function public.my_project_role(uuid), public.is_project_member(uuid),
  public.has_project_role(uuid, public.project_role[]), public.shares_project_with(uuid)
  from public, anon;
grant execute on function public.my_project_role(uuid), public.is_project_member(uuid),
  public.has_project_role(uuid, public.project_role[]), public.shares_project_with(uuid)
  to authenticated;
