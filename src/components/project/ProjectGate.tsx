import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { ProjectState } from '../../lib/useProject'
import { Spinner } from '../ui'

/** Affiche le chargement ou « introuvable » ; sinon rend le contenu du projet. */
export function ProjectGate({ state, children }: { state: ProjectState; children: (project: NonNullable<ProjectState['project']>) => ReactNode }) {
  if (state.project === undefined) {
    return (
      <div className="flex justify-center py-16 text-brand-600">
        <Spinner />
      </div>
    )
  }
  // RLS : un projet dont je ne suis pas membre est tout simplement introuvable.
  if (state.project === null) {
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
  return <>{children(state.project)}</>
}
