import { Link, NavLink } from 'react-router-dom'
import type { Project, ProjectRole } from '../../lib/database.types'
import { formatDate, roleLabels } from '../../lib/format'
import type { MemberWithProfile } from '../../lib/useProject'
import type { Peer, RealtimeStatus } from '../../lib/useProjectRealtime'
import { Avatar } from '../ui'

export function ProjectHeader({
  project,
  members,
  myRole,
  online = [],
  status,
}: {
  project: Project
  members: MemberWithProfile[]
  myRole: ProjectRole
  online?: Peer[]
  status?: RealtimeStatus
}) {
  const onlineIds = new Set(online.map((p) => p.userId))
  // connectés d'abord, puis les autres membres grisés
  const sorted = [...members].sort((a, b) => Number(onlineIds.has(b.user_id)) - Number(onlineIds.has(a.user_id)))
  const onlineCount = members.filter((m) => onlineIds.has(m.user_id)).length

  const tab = ({ isActive }: { isActive: boolean }) =>
    `-mb-px border-b-2 px-1 pb-2 text-sm font-medium ${
      isActive
        ? 'border-brand-600 text-brand-700 dark:text-brand-100'
        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
    }`

  return (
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
        <div className="flex items-center gap-3">
          {status === 'offline' && (
            <span className="text-xs text-amber-700 dark:text-amber-400" role="status">
              Hors ligne : reconnexion…
            </span>
          )}
          {status === 'live' && onlineCount > 0 && (
            <span className="hidden text-xs text-slate-500 sm:inline" role="status">
              {onlineCount} en ligne
            </span>
          )}
          <ul className="flex -space-x-2" aria-label={`${members.length} membres, dont ${onlineCount} en ligne`}>
            {sorted.slice(0, 6).map((m) => {
              const here = onlineIds.has(m.user_id)
              const name = m.profile?.pseudo ?? '?'
              return (
                <li
                  key={m.user_id}
                  className={`relative rounded-full ring-2 ring-slate-50 dark:ring-slate-950 ${here ? '' : 'opacity-40 grayscale'}`}
                  title={`${name} — ${here ? 'en ligne' : 'hors ligne'}`}
                >
                  <Avatar name={name} color={m.profile?.color ?? '#94a3b8'} size="sm" />
                  {here && (
                    <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-emerald-500 ring-2 ring-slate-50 dark:ring-slate-950">
                      <span className="sr-only">en ligne</span>
                    </span>
                  )}
                </li>
              )
            })}
            {members.length > 6 && (
              <li className="inline-flex size-7 items-center justify-center rounded-full bg-slate-200 text-xs font-medium ring-2 ring-slate-50 dark:bg-slate-700 dark:ring-slate-950">
                +{members.length - 6}
              </li>
            )}
          </ul>
        </div>
      </div>
      <nav className="mt-4 flex gap-6 border-b border-slate-200 dark:border-slate-800" aria-label="Sections du projet">
        <NavLink to={`/projets/${project.id}`} end className={tab}>
          Planning
        </NavLink>
        <NavLink to={`/projets/${project.id}/kanban`} className={tab}>
          Kanban
        </NavLink>
        <NavLink to={`/projets/${project.id}/membres`} className={tab}>
          Membres et paramètres
        </NavLink>
      </nav>
    </div>
  )
}
