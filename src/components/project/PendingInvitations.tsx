import { useEffect, useState } from 'react'
import type { Invitation } from '../../lib/database.types'
import { formatDate, frenchError, roleLabels } from '../../lib/format'
import { sendInvitation } from '../../lib/invitations'
import { supabase } from '../../lib/supabase'
import { Alert } from '../ui'

/** Invitations par e-mail en attente (visibles par le propriétaire et les administrateurs). */
export function PendingInvitations({ projectId, refreshKey }: { projectId: string; refreshKey: number }) {
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    supabase
      .from('invitations')
      .select('*')
      .eq('project_id', projectId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(frenchError(error.message))
        setInvitations(data ?? [])
      })
    return () => {
      cancelled = true
    }
  }, [projectId, refreshKey, reloadKey])

  async function cancel(inv: Invitation) {
    setBusy(inv.id)
    setError(null)
    setNotice(null)
    const { error } = await supabase.from('invitations').update({ status: 'cancelled' }).eq('id', inv.id)
    setBusy(null)
    if (error) return setError(frenchError(error.message))
    setReloadKey((k) => k + 1)
  }

  async function resend(inv: Invitation) {
    if (inv.role === 'owner') return
    setBusy(inv.id)
    setError(null)
    setNotice(null)
    try {
      const res = await sendInvitation(projectId, inv.email, inv.role)
      setNotice(res.email_sent ? `Invitation renvoyée à ${inv.email}.` : `Nouvelle invitation créée, mais l’e-mail n’est pas parti. Lien : ${res.link}`)
      setReloadKey((k) => k + 1)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  if (invitations.length === 0 && !error) return null

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-slate-700 dark:text-slate-300">Invitations en attente ({invitations.length})</h3>
      {error && <Alert>{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}
      <ul className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
        {invitations.map((inv) => {
          const expired = new Date(inv.expires_at) < new Date()
          return (
            <li key={inv.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <span className="min-w-0 flex-1 truncate">{inv.email}</span>
              <span className="text-xs text-slate-500">
                {roleLabels[inv.role]} · {expired ? <span className="text-amber-700 dark:text-amber-400">expirée</span> : `jusqu’au ${formatDate(inv.expires_at)}`}
              </span>
              <span className="flex gap-1">
                <button type="button" onClick={() => resend(inv)} disabled={busy === inv.id} className="rounded-md px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50 disabled:opacity-50 dark:hover:bg-brand-700/20">
                  Renvoyer
                </button>
                <button type="button" onClick={() => cancel(inv)} disabled={busy === inv.id} className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/50">
                  Annuler
                </button>
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
