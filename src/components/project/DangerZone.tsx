import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { notifyProjectsChanged } from '../../lib/useMyProjects'
import { useAuth } from '../../auth/context'
import type { Project, ProjectRole } from '../../lib/database.types'
import { frenchError } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import type { MemberWithProfile } from '../../lib/useProject'
import { Alert, Button } from '../ui'

export function DangerZone({
  project,
  members,
  myRole,
  onProjectChange,
  onMembersChange,
}: {
  project: Project
  members: MemberWithProfile[]
  myRole: ProjectRole
  onProjectChange: (p: Project) => void
  onMembersChange: () => void
}) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [newOwner, setNewOwner] = useState('')
  const others = members.filter((m) => m.user_id !== user?.id)
  const canManage = myRole === 'owner' || myRole === 'admin'

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>, after: () => void) {
    setBusy(true)
    setError(null)
    const { error } = await action()
    setBusy(false)
    if (error) return setError(frenchError(error.message))
    notifyProjectsChanged()
    after()
  }

  const toggleArchive = () =>
    run(
      () => supabase.from('projects').update({ archived: !project.archived }).eq('id', project.id),
      () => onProjectChange({ ...project, archived: !project.archived }),
    )

  const transfer = () => {
    const target = others.find((m) => m.user_id === newOwner)
    if (!target) return
    if (!window.confirm(`Transférer la propriété à ${target.profile?.pseudo ?? 'ce membre'} ? Tu deviendras administrateur.`)) return
    void run(
      () => supabase.rpc('transfer_ownership', { p_project: project.id, p_new_owner: target.user_id }),
      () => {
        setNewOwner('')
        onMembersChange()
      },
    )
  }

  const remove = () => {
    if (window.prompt(`Pour supprimer définitivement « ${project.name} » et toutes ses tâches, tape son nom :`) !== project.name) return
    void run(() => supabase.from('projects').delete().eq('id', project.id), () => navigate('/projets', { replace: true }))
  }

  const leave = () => {
    if (!window.confirm(`Quitter « ${project.name} » ?`)) return
    void run(
      () => supabase.from('project_members').delete().eq('project_id', project.id).eq('user_id', user!.id),
      () => navigate('/projets', { replace: true }),
    )
  }

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">Paramètres du projet</h2>
      {error && <Alert>{error}</Alert>}
      <div className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
        {canManage && (
          <Row title={project.archived ? 'Désarchiver le projet' : 'Archiver le projet'} text="Un projet archivé est rangé à part et n’accepte plus de nouveaux membres.">
            <Button variant="secondary" onClick={toggleArchive} disabled={busy}>
              {project.archived ? 'Désarchiver' : 'Archiver'}
            </Button>
          </Row>
        )}
        {myRole === 'owner' && others.length > 0 && (
          <Row title="Transférer la propriété" text="Le nouveau propriétaire aura tous les droits ; tu deviendras administrateur.">
            <div className="flex gap-2">
              <select
                aria-label="Nouveau propriétaire"
                value={newOwner}
                onChange={(e) => setNewOwner(e.target.value)}
                className="min-h-10 rounded-lg border-0 bg-white py-2 pr-8 pl-3 text-base ring-1 ring-slate-300 sm:text-sm dark:bg-slate-900 dark:ring-slate-700"
              >
                <option value="">Choisir…</option>
                {others.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.profile?.pseudo ?? 'Membre'}
                  </option>
                ))}
              </select>
              <Button variant="secondary" onClick={transfer} disabled={busy || !newOwner}>
                Transférer
              </Button>
            </div>
          </Row>
        )}
        {myRole === 'owner' ? (
          <Row title="Supprimer le projet" text="Supprime le projet, ses tâches et ses commentaires pour tous les membres. Irréversible.">
            <Button variant="danger" onClick={remove} disabled={busy}>
              Supprimer
            </Button>
          </Row>
        ) : (
          <Row title="Quitter le projet" text="Tu n’y auras plus accès, sauf nouvelle invitation.">
            <Button variant="secondary" onClick={leave} disabled={busy}>
              Quitter
            </Button>
          </Row>
        )}
      </div>
    </section>
  )
}

function Row({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-slate-500">{text}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}
