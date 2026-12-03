import { useParams } from 'react-router-dom'
import { ProjectGate } from '../components/project/ProjectGate'
import { ProjectHeader } from '../components/project/ProjectHeader'
import { Alert } from '../components/ui'
import { ProjectGantt } from '../gantt/ProjectGantt'
import { useProject } from '../lib/useProject'

export function ProjectPage() {
  const { projectId = '' } = useParams()
  const state = useProject(projectId)

  return (
    <ProjectGate state={state}>
      {(project) => (
        <div className="space-y-4">
          <ProjectHeader project={project} members={state.members} myRole={state.myRole} online={state.realtime.online} status={state.realtime.status} />
          {state.error && <Alert>{state.error}</Alert>}
          {project.description && <p className="max-w-2xl text-sm text-slate-700 dark:text-slate-300">{project.description}</p>}
          {state.members.length > 0 && <ProjectGantt project={project} myRole={state.myRole} members={state.members} realtime={state.realtime} />}
        </div>
      )}
    </ProjectGate>
  )
}
