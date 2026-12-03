import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { DangerZone } from '../components/project/DangerZone'
import { InviteForm } from '../components/project/InviteForm'
import { InviteLinks } from '../components/project/InviteLinks'
import { MembersList } from '../components/project/MembersList'
import { PendingInvitations } from '../components/project/PendingInvitations'
import { ProjectGate } from '../components/project/ProjectGate'
import { ProjectHeader } from '../components/project/ProjectHeader'
import { useAuth } from '../auth/context'
import { Alert } from '../components/ui'
import { isDemoUser } from '../lib/demo'
import { emailEnabled } from '../lib/features'
import { useProject } from '../lib/useProject'

export function ProjectMembersPage() {
  const { projectId = '' } = useParams()
  const state = useProject(projectId)
  const [invitesKey, setInvitesKey] = useState(0)
  const canInvite = state.myRole === 'owner' || state.myRole === 'admin'
  const demo = isDemoUser(useAuth().user)

  return (
    <ProjectGate state={state}>
      {(project) => (
        <div className="space-y-8">
          <ProjectHeader project={project} members={state.members} myRole={state.myRole} online={state.realtime.online} status={state.realtime.status} />
          {state.error && <Alert>{state.error}</Alert>}

          <section className="space-y-4">
            <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">Membres ({state.members.length})</h2>
            {canInvite && demo && (
              <Alert kind="info">En mode démo, les invitations sont désactivées. Crée ton compte (menu en haut à droite, « Mon profil ») pour inviter tes vrais coéquipiers.</Alert>
            )}
            {canInvite && !demo && !project.archived && emailEnabled && (
              <InviteForm projectId={project.id} myRole={state.myRole} onInvited={() => setInvitesKey((k) => k + 1)} />
            )}
            {canInvite && emailEnabled && <PendingInvitations projectId={project.id} refreshKey={invitesKey} />}
            <MembersList projectId={project.id} members={state.members} myRole={state.myRole} onChange={state.reload} />
            {canInvite && !demo && !project.archived && <InviteLinks projectId={project.id} />}
          </section>

          <DangerZone
            project={project}
            members={state.members}
            myRole={state.myRole}
            onProjectChange={state.setProject}
            onMembersChange={state.reload}
          />
        </div>
      )}
    </ProjectGate>
  )
}
