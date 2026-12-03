import { useParams } from 'react-router-dom'
import { ProjectGate } from '../components/project/ProjectGate'
import { ProjectHeader } from '../components/project/ProjectHeader'
import { Alert } from '../components/ui'
import { useProject } from '../lib/useProject'

export function ProjectPage() {
  const { projectId = '' } = useParams()
  const state = useProject(projectId)

  return (
    <ProjectGate state={state}>
      {(project) => (
        <div className="space-y-6">
          <ProjectHeader project={project} members={state.members} myRole={state.myRole} />
          {state.error && <Alert>{state.error}</Alert>}
          {project.description && <p className="max-w-2xl text-sm text-slate-700 dark:text-slate-300">{project.description}</p>}
          <section className="flex min-h-72 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
            <p className="font-medium">Le diagramme de Gantt arrive ici.</p>
            <p className="mt-1 text-sm text-slate-500">Étape 5 de la feuille de route : barres, dépendances, jalons et avancement.</p>
          </section>
        </div>
      )}
    </ProjectGate>
  )
}
