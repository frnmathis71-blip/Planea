import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { Alert, Avatar, Button, Spinner } from '../components/ui'
import type { Profile, Project, ProjectMember } from '../lib/database.types'
import { formatDate, frenchError, roleLabels } from '../lib/format'
import { supabase } from '../lib/supabase'

type MemberRow = ProjectMember & { profile: Profile | undefined }

export function ProjectPage() {
  const { projectId = '' } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [project, setProject] = useState<Project | null | undefined>(undefined)
  const [members, setMembers] = useState<MemberRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [{ data: proj, error: projErr }, { data: mems }] = await Promise.all([
        supabase.from('projects').select('*').eq('id', projectId).maybeSingle(),
        supabase.from('project_members').select('*').eq('project_id', projectId),
      ])
      const ids = (mems ?? []).map((m) => m.user_id)
      const { data: profiles } = ids.length
        ? await supabase.from('profiles').select('*').in('id', ids)
        : { data: [] as Profile[] }
      if (cancelled) return
      if (projErr) setError(frenchError(projErr.message))
      setProject(proj)
      setMembers((mems ?? []).map((m) => ({ ...m, profile: profiles?.find((p) => p.id === m.user_id) })))
    })()
    return () => {
      cancelled = true
    }
  }, [projectId])

  if (project === undefined) {
    return (
      <div className="flex justify-center py-16 text-brand-600">
        <Spinner />
      </div>
    )
  }

  // RLS : un projet dont je ne suis pas membre est tout simplement introuvable.
  if (project === null) {
    return (
      <div className="py-16 text-center">
        <h1 className="text-xl font-semibold">Projet introuvable</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Il n’existe pas, ou tu n’en fais pas partie.</p>
        <Link to="/projets" className="mt-6 inline-block text-sm font-medium text-brand-600 hover:underline">
          ← Mes projets
        </Link>
      </div>
    )
  }

  const myRole = members.find((m) => m.user_id === user?.id)?.role ?? 'viewer'
  const canManage = myRole === 'owner' || myRole === 'admin'

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>, after: () => void) {
    setBusy(true)
    setError(null)
    const { error } = await action()
    setBusy(false)
    if (error) return setError(frenchError(error.message))
    after()
  }

  const toggleArchive = () =>
    run(
      () => supabase.from('projects').update({ archived: !project.archived }).eq('id', project.id),
      () => setProject({ ...project, archived: !project.archived }),
    )

  const remove = () => {
    if (!window.confirm(`Supprimer définitivement « ${project.name} » et toutes ses tâches ?`)) return
    void run(() => supabase.from('projects').delete().eq('id', project.id), () => navigate('/projets'))
  }

  const leave = () => {
    if (!window.confirm(`Quitter « ${project.name} » ?`)) return
    void run(
      () => supabase.from('project_members').delete().eq('project_id', project.id).eq('user_id', user!.id),
      () => navigate('/projets'),
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <Link to="/projets" className="text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
          ← Mes projets
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">
              {project.name}
              {project.archived && <span className="ml-2 align-middle text-sm font-normal text-slate-500">(archivé)</span>}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {formatDate(project.start_date)} → {formatDate(project.end_date)} · ton rôle : {roleLabels[myRole].toLowerCase()}
            </p>
          </div>
          <div className="flex -space-x-2" aria-label="Membres du projet">
            {members.map((m) => (
              <span key={m.user_id} className="rounded-full ring-2 ring-white dark:ring-slate-950">
                <Avatar name={m.profile?.pseudo ?? '?'} color={m.profile?.color ?? '#94a3b8'} size="sm" />
              </span>
            ))}
          </div>
        </div>
        {project.description && <p className="mt-3 max-w-2xl text-sm text-slate-700 dark:text-slate-300">{project.description}</p>}
      </div>

      {error && <Alert>{error}</Alert>}

      <section className="flex min-h-72 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
        <p className="font-medium">Le diagramme de Gantt arrive ici.</p>
        <p className="mt-1 text-sm text-slate-500">Étape 5 de la feuille de route : barres, dépendances, jalons et avancement.</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">Membres ({members.length})</h2>
        <ul className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
          {members.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3 px-4 py-3">
              <Avatar name={m.profile?.pseudo ?? '?'} color={m.profile?.color ?? '#94a3b8'} size="sm" />
              <span className="flex-1 truncate text-sm">
                {m.profile?.pseudo ?? 'Membre'}
                {m.user_id === user?.id && <span className="text-slate-500"> (toi)</span>}
              </span>
              <span className="text-xs text-slate-500">{roleLabels[m.role]}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">Les invitations par e-mail arrivent à l’étape 4.</p>
      </section>

      <section className="flex flex-wrap gap-2 border-t border-slate-200 pt-6 dark:border-slate-800">
        {canManage && (
          <Button variant="secondary" onClick={toggleArchive} disabled={busy}>
            {project.archived ? 'Désarchiver' : 'Archiver'}
          </Button>
        )}
        {myRole === 'owner' ? (
          <Button variant="danger" onClick={remove} disabled={busy}>
            Supprimer le projet
          </Button>
        ) : (
          <Button variant="secondary" onClick={leave} disabled={busy}>
            Quitter le projet
          </Button>
        )}
      </section>
    </div>
  )
}
