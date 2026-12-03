import { useParams } from 'react-router-dom'
import { KanbanBoard } from '../components/kanban/KanbanBoard'
import { ProjectGate } from '../components/project/ProjectGate'
import { ProjectHeader } from '../components/project/ProjectHeader'
import { Alert } from '../components/ui'
import { useProject } from '../lib/useProject'

export function ProjectKanbanPage() {
  const { projectId = '' } = useParams()
  const state = useProject(projectId)

  return (
    <ProjectGate state={state}>
      {(project) => (
        <div className="space-y-4">
          <ProjectHeader project={project} members={state.members} myRole={state.myRole} online={state.realtime.online} status={state.realtime.status} />
          {state.error && <Alert>{state.error}</Alert>}
          {state.members.length > 0 && <KanbanBoard project={project} myRole={state.myRole} members={state.members} realtime={state.realtime} />}
        </div>
      )}
    </ProjectGate>
  )
}
