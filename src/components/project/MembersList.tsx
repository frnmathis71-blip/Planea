import { useState } from 'react'
import { useAuth } from '../../auth/context'
import type { ProjectRole } from '../../lib/database.types'
import { frenchError, roleLabels } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import type { MemberWithProfile } from '../../lib/useProject'
import { Alert, Avatar } from '../ui'

const assignableRoles: Exclude<ProjectRole, 'owner'>[] = ['admin', 'member', 'viewer']

export function MembersList({
  projectId,
  members,
  myRole,
  onChange,
}: {
  projectId: string
  members: MemberWithProfile[]
  myRole: ProjectRole
  onChange: () => void
}) {
  const { user } = useAuth()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Mêmes règles que la base (RLS) : l'interface ne fait que les refléter.
  const canChangeRole = (m: MemberWithProfile) => myRole === 'owner' && m.role !== 'owner'
  const canRemove = (m: MemberWithProfile) =>
    m.user_id !== user?.id && m.role !== 'owner' && (myRole === 'owner' || (myRole === 'admin' && m.role !== 'admin'))

  async function changeRole(m: MemberWithProfile, role: ProjectRole) {
    setBusy(m.user_id)
    setError(null)
    const { error } = await supabase.from('project_members').update({ role }).eq('project_id', projectId).eq('user_id', m.user_id)
    setBusy(null)
    if (error) return setError(frenchError(error.message))
    onChange()
  }

  async function remove(m: MemberWithProfile) {
    if (!window.confirm(`Retirer ${m.profile?.pseudo ?? 'ce membre'} du projet ?`)) return
    setBusy(m.user_id)
    setError(null)
    const { error, count } = await supabase
      .from('project_members')
      .delete({ count: 'exact' })
      .eq('project_id', projectId)
      .eq('user_id', m.user_id)
    setBusy(null)
    if (error) return setError(frenchError(error.message))
    if (!count) return setError('Tu n’as pas le droit de retirer ce membre.')
    onChange()
  }

  return (
    <div className="space-y-3">
      {error && <Alert>{error}</Alert>}
      <ul className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
        {members.map((m) => (
          <li key={m.user_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <Avatar name={m.profile?.pseudo ?? '?'} color={m.profile?.color ?? '#94a3b8'} size="sm" />
            <span className="min-w-0 flex-1 truncate text-sm">
              {m.profile?.pseudo ?? 'Membre'}
              {m.user_id === user?.id && <span className="text-slate-500"> (toi)</span>}
            </span>
            {canChangeRole(m) ? (
              <select
                aria-label={`Rôle de ${m.profile?.pseudo ?? 'ce membre'}`}
                value={m.role}
                disabled={busy === m.user_id}
                onChange={(e) => changeRole(m, e.target.value as ProjectRole)}
                className="min-h-9 rounded-lg border-0 bg-white py-1 pr-8 pl-2 text-sm ring-1 ring-slate-300 dark:bg-slate-900 dark:ring-slate-700"
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>
                    {roleLabels[r]}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-slate-500">{roleLabels[m.role]}</span>
            )}
            {canRemove(m) && (
              <button
                type="button"
                onClick={() => remove(m)}
                disabled={busy === m.user_id}
                className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/50"
              >
                Retirer
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
