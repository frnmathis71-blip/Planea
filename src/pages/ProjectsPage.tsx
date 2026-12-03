import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { NewProjectDialog } from '../components/NewProjectDialog'
import { Alert, Button, Spinner } from '../components/ui'
import type { Database, Project, ProjectRole } from '../lib/database.types'
import { formatDate, frenchError, roleLabels } from '../lib/format'
import { supabase } from '../lib/supabase'

type PendingInvitation = Database['public']['Functions']['my_pending_invitations']['Returns'][number]
type ProjectCard = Project & { myRole: ProjectRole; memberCount: number }

export function ProjectsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [projects, setProjects] = useState<ProjectCard[] | null>(null)
  const [invitations, setInvitations] = useState<PendingInvitation[]>([])
  const [error, setError] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [creating, setCreating] = useState(false)
  const [busyInvitation, setBusyInvitation] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!user) return
    // Les règles RLS ne renvoient que les projets dont je suis membre.
    const [projRes, memRes, invRes] = await Promise.all([
      supabase.from('projects').select('*').order('created_at', { ascending: false }),
      supabase.from('project_members').select('project_id, user_id, role'),
      supabase.rpc('my_pending_invitations'),
    ])
    const firstError = projRes.error ?? memRes.error ?? invRes.error
    if (firstError) {
      setError(frenchError(firstError.message))
      setProjects([])
      return
    }
    const members = memRes.data ?? []
    setProjects(
      (projRes.data ?? []).map((p) => ({
        ...p,
        myRole: members.find((m) => m.project_id === p.id && m.user_id === user.id)?.role ?? 'viewer',
        memberCount: members.filter((m) => m.project_id === p.id).length,
      })),
    )
    setInvitations(invRes.data ?? [])
  }, [user])

  useEffect(() => {
    void load()
  }, [load])

  async function accept(inv: PendingInvitation) {
    setBusyInvitation(inv.id)
    const { data, error } = await supabase.rpc('accept_invitation', { p_token: inv.token })
    setBusyInvitation(null)
    if (error) return setError(frenchError(error.message))
    navigate(`/projets/${data}`)
  }

  async function decline(inv: PendingInvitation) {
    setBusyInvitation(inv.id)
    const { error } = await supabase.rpc('decline_invitation', { p_invitation: inv.id })
    setBusyInvitation(null)
    if (error) return setError(frenchError(error.message))
    setInvitations((list) => list.filter((i) => i.id !== inv.id))
  }

  const visible = projects?.filter((p) => p.archived === showArchived) ?? []
  const archivedCount = projects?.filter((p) => p.archived).length ?? 0
  const owned = visible.filter((p) => p.myRole === 'owner')
  const joined = visible.filter((p) => p.myRole !== 'owner')

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Mes projets</h1>
        <Button onClick={() => setCreating(true)}>+ Nouveau projet</Button>
      </div>

      {error && <Alert>{error}</Alert>}

      {invitations.length > 0 && (
        <section aria-labelledby="invitations-title" className="space-y-3">
          <h2 id="invitations-title" className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Invitations en attente
          </h2>
          <ul className="space-y-2">
            {invitations.map((inv) => (
              <li
                key={inv.id}
                className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-4 ring-1 ring-brand-100 dark:bg-brand-700/15 dark:ring-brand-700/40"
              >
                <p className="min-w-0 flex-1 text-sm">
                  <strong>{inv.invited_by_pseudo ?? 'Quelqu’un'}</strong> t’invite à rejoindre{' '}
                  <strong>{inv.project_name}</strong> en tant que {roleLabels[inv.role].toLowerCase()}.
                </p>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => decline(inv)} disabled={busyInvitation === inv.id}>
                    Refuser
                  </Button>
                  <Button onClick={() => accept(inv)} loading={busyInvitation === inv.id}>
                    Rejoindre
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {projects === null ? (
        <div className="flex justify-center py-16 text-brand-600">
          <Spinner />
        </div>
      ) : projects.length === 0 ? (
        <EmptyState onCreate={() => setCreating(true)} />
      ) : (
        <>
          <ProjectSection title="Créés par moi" projects={owned} emptyText={showArchived ? 'Aucun projet archivé.' : 'Tu n’as pas encore créé de projet.'} />
          <ProjectSection title="Rejoints" projects={joined} emptyText="Tu n’as rejoint aucun projet pour l’instant." />
          {(archivedCount > 0 || showArchived) && (
            <button type="button" onClick={() => setShowArchived((v) => !v)} className="text-sm text-brand-600 hover:underline">
              {showArchived ? '← Revenir aux projets actifs' : `Voir les projets archivés (${archivedCount})`}
            </button>
          )}
        </>
      )}

      {creating && (
        <NewProjectDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => navigate(`/projets/${id}`)}
        />
      )}
    </div>
  )
}

function ProjectSection({ title, projects, emptyText }: { title: string; projects: ProjectCard[]; emptyText: string }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">{title}</h2>
      {projects.length === 0 ? (
        <p className="text-sm text-slate-500">{emptyText}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <li key={p.id}>
              <Link
                to={`/projets/${p.id}`}
                className="flex h-full flex-col rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 transition hover:shadow-md hover:ring-brand-500/50 dark:bg-slate-900 dark:ring-slate-800"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{p.name}</h3>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {roleLabels[p.myRole]}
                  </span>
                </div>
                {p.description && <p className="mt-1 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">{p.description}</p>}
                <p className="mt-auto pt-4 text-xs text-slate-500">
                  {formatDate(p.start_date)} → {formatDate(p.end_date)} · {p.memberCount} membre{p.memberCount > 1 ? 's' : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-slate-300 px-6 py-16 text-center dark:border-slate-700">
      <h2 className="text-lg font-semibold">Ton premier planning t’attend</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
        Crée un projet, ajoute tes tâches sur le Gantt et invite ton équipe : chacun voit qui fait quoi et pour quand.
      </p>
      <Button className="mt-6" onClick={onCreate}>
        Créer un projet
      </Button>
    </div>
  )
}
