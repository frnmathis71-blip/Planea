import { useState, type FormEvent } from 'react'
import type { ProjectRole } from '../../lib/database.types'
import { roleLabels } from '../../lib/format'
import { copyToClipboard, sendInvitation } from '../../lib/invitations'
import { Alert, Button, Field } from '../ui'

type InvitableRole = Exclude<ProjectRole, 'owner'>

const roleHelp: Record<InvitableRole, string> = {
  admin: 'Crée et supprime des tâches, invite et retire des membres.',
  member: 'Modifie les tâches, coche, commente, dépose des fichiers.',
  viewer: 'Consulte et commente, sans rien modifier.',
}

export function InviteForm({ projectId, myRole, onInvited }: { projectId: string; myRole: ProjectRole; onInvited: () => void }) {
  const roles: InvitableRole[] = myRole === 'owner' ? ['admin', 'member', 'viewer'] : ['member', 'viewer']
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<InvitableRole>('member')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ email: string; sent: boolean; link: string } | null>(null)
  const [copied, setCopied] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    setResult(null)
    setCopied(false)
    try {
      const res = await sendInvitation(projectId, email, role)
      setResult({ email: email.trim().toLowerCase(), sent: res.email_sent, link: res.link })
      setEmail('')
      onInvited()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl bg-white p-4 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field
          label="Inviter par e-mail"
          type="email"
          required
          autoComplete="off"
          placeholder="prenom@exemple.fr"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="flex-1"
        />
        <div>
          <label htmlFor="invite-role" className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
            Rôle
          </label>
          <select
            id="invite-role"
            value={role}
            onChange={(e) => setRole(e.target.value as InvitableRole)}
            className="block min-h-10 w-full rounded-lg border-0 bg-white py-2 pr-8 pl-3 text-base ring-1 ring-slate-300 sm:w-40 sm:text-sm dark:bg-slate-900 dark:ring-slate-700"
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" loading={loading}>
          Inviter
        </Button>
      </div>
      <p className="text-xs text-slate-500">{roleHelp[role]}</p>
      {error && <Alert>{error}</Alert>}
      {result &&
        (result.sent ? (
          <Alert kind="success">Invitation envoyée à {result.email}.</Alert>
        ) : (
          <Alert kind="info">
            <p>
              L’invitation pour {result.email} est créée, mais l’e-mail n’a pas pu partir. Transmets-lui ce lien :
            </p>
            <div className="mt-2 flex gap-2">
              <input readOnly value={result.link} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded bg-white/70 px-2 py-1 text-xs dark:bg-slate-900/70" aria-label="Lien d’invitation" />
              <button
                type="button"
                className="text-xs font-medium underline"
                onClick={async () => setCopied(await copyToClipboard(result.link))}
              >
                {copied ? 'Copié ✓' : 'Copier'}
              </button>
            </div>
          </Alert>
        ))}
    </form>
  )
}
