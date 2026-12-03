import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/context'
import type { InviteLink } from '../../lib/database.types'
import { formatDate, frenchError, roleLabels } from '../../lib/format'
import { copyToClipboard, inviteLinkUrl } from '../../lib/invitations'
import { supabase } from '../../lib/supabase'
import { Alert, Button } from '../ui'

const durations = [
  { days: 1, label: '24 heures' },
  { days: 7, label: '7 jours' },
  { days: 30, label: '30 jours' },
]

/** Lien d'invitation partageable (optionnel), avec expiration et révocation. */
export function InviteLinks({ projectId }: { projectId: string }) {
  const { user } = useAuth()
  const [links, setLinks] = useState<InviteLink[]>([])
  const [role, setRole] = useState<'member' | 'viewer'>('member')
  const [days, setDays] = useState(7)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    supabase
      .from('invite_links')
      .select('*')
      .eq('project_id', projectId)
      .eq('revoked', false)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        if (!cancelled) setLinks(data ?? [])
      })
    return () => {
      cancelled = true
    }
  }, [projectId, reloadKey])

  async function create() {
    if (!user) return
    setBusy(true)
    setError(null)
    // marge d'une minute : l'heure du navigateur peut être légèrement en avance sur le serveur
    const expires = new Date(Date.now() + days * 86_400_000 - 60_000).toISOString()
    const { data, error } = await supabase
      .from('invite_links')
      .insert({ project_id: projectId, role, expires_at: expires, created_by: user.id })
      .select('*')
      .single()
    setBusy(false)
    if (error) return setError(frenchError(error.message))
    setCopied((await copyToClipboard(inviteLinkUrl(data.token))) ? data.id : null)
    setReloadKey((k) => k + 1)
  }

  async function revoke(link: InviteLink) {
    setError(null)
    const { error } = await supabase.from('invite_links').update({ revoked: true }).eq('id', link.id)
    if (error) return setError(frenchError(error.message))
    setReloadKey((k) => k + 1)
  }

  const selectCls = 'min-h-10 rounded-lg border-0 bg-white py-2 pr-8 pl-3 text-base ring-1 ring-slate-300 sm:text-sm dark:bg-slate-900 dark:ring-slate-700'

  return (
    <div className="space-y-3 rounded-xl bg-white p-4 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
      <div>
        <h3 className="text-sm font-medium">Lien d’invitation</h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Toute personne connectée qui ouvre ce lien rejoint le projet. Partage-le uniquement avec ton équipe.
        </p>
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap items-end gap-2">
        <select aria-label="Rôle donné par le lien" value={role} onChange={(e) => setRole(e.target.value as 'member' | 'viewer')} className={selectCls}>
          <option value="member">{roleLabels.member}</option>
          <option value="viewer">{roleLabels.viewer}</option>
        </select>
        <select aria-label="Durée de validité" value={days} onChange={(e) => setDays(Number(e.target.value))} className={selectCls}>
          {durations.map((d) => (
            <option key={d.days} value={d.days}>
              Valable {d.label}
            </option>
          ))}
        </select>
        <Button variant="secondary" onClick={create} loading={busy}>
          Créer un lien
        </Button>
      </div>
      {links.length > 0 && (
        <ul className="space-y-2">
          {links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/60">
              <code className="min-w-0 flex-1 truncate">{inviteLinkUrl(l.token)}</code>
              <span className="text-slate-500">
                {roleLabels[l.role]} · jusqu’au {formatDate(l.expires_at)}
              </span>
              <button
                type="button"
                className="font-medium text-brand-600 hover:underline"
                onClick={async () => setCopied((await copyToClipboard(inviteLinkUrl(l.token))) ? l.id : null)}
              >
                {copied === l.id ? 'Copié ✓' : 'Copier'}
              </button>
              <button type="button" className="font-medium text-red-600 hover:underline" onClick={() => revoke(l)}>
                Désactiver
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
