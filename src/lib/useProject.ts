import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/context'
import type { Profile, Project, ProjectMember, ProjectRole } from './database.types'
import { frenchError } from './format'
import { supabase } from './supabase'
import { useProjectRealtime, type ProjectRealtime } from './useProjectRealtime'

export type MemberWithProfile = ProjectMember & { profile: Profile | undefined }

export type ProjectState = {
  /** undefined = chargement, null = introuvable (ou je ne suis pas membre) */
  project: Project | null | undefined
  members: MemberWithProfile[]
  myRole: ProjectRole
  error: string | null
  reload: () => Promise<void>
  setProject: (p: Project) => void
  /** canal temps réel du projet : présence et changements des autres membres */
  realtime: ProjectRealtime
}

const roleOrder: Record<ProjectRole, number> = { owner: 0, admin: 1, member: 2, viewer: 3 }

export function useProject(projectId: string): ProjectState {
  const { user } = useAuth()
  const [project, setProject] = useState<Project | null | undefined>(undefined)
  const [members, setMembers] = useState<MemberWithProfile[]>([])
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const [{ data: proj, error: projErr }, { data: mems, error: memErr }] = await Promise.all([
      supabase.from('projects').select('*').eq('id', projectId).maybeSingle(),
      supabase.from('project_members').select('*').eq('project_id', projectId),
    ])
    const ids = (mems ?? []).map((m) => m.user_id)
    const { data: profiles } = ids.length ? await supabase.from('profiles').select('*').in('id', ids) : { data: [] as Profile[] }
    const err = projErr ?? memErr
    setError(err ? frenchError(err.message) : null)
    setProject(proj)
    setMembers(
      (mems ?? [])
        .map((m) => ({ ...m, profile: profiles?.find((p) => p.id === m.user_id) }))
        .sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || (a.profile?.pseudo ?? '').localeCompare(b.profile?.pseudo ?? '')),
    )
  }, [projectId])

  useEffect(() => {
    void reload()
  }, [reload])

  // Membres, rôles et projet modifiés par quelqu'un d'autre : on recharge.
  // (Si on vient d'être retiré du projet, le rechargement ne renvoie plus rien.)
  const realtime = useProjectRealtime(projectId)
  const { listen } = realtime
  useEffect(
    () =>
      listen((ev) => {
        if (ev.kind === 'resync' || ev.change.table === 'project_members' || ev.change.table === 'projects') void reload()
      }),
    [listen, reload],
  )

  const myRole = members.find((m) => m.user_id === user?.id)?.role ?? 'viewer'
  return { project, members, myRole, error, reload, setProject, realtime }
}
