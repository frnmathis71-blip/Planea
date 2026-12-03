import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { DemoAccount } from '../components/DemoAccount'
import { Alert, Avatar, Button, Field } from '../components/ui'
import { isDemoUser } from '../lib/demo'
import { frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'

const palette = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6', '#64748b']

export function ProfilePage() {
  const { profile } = useAuth()
  // Le formulaire est remonté quand le profil arrive, pour partir des bonnes valeurs.
  return <ProfileForm key={profile?.id ?? 'loading'} />
}

function ProfileForm() {
  const { profile, user, refreshProfile, signOut } = useAuth()
  const navigate = useNavigate()
  const [pseudo, setPseudo] = useState(profile?.pseudo ?? '')
  const [color, setColor] = useState(profile?.color ?? '#6366f1')
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!user) return
    setSaving(true)
    const { error } = await supabase.from('profiles').update({ pseudo: pseudo.trim(), color }).eq('id', user.id)
    setSaving(false)
    if (error) return setMessage({ kind: 'error', text: frenchError(error.message) })
    await refreshProfile()
    setMessage({ kind: 'success', text: 'Profil enregistré.' })
  }

  async function exportData() {
    // Export RGPD : toutes les données lisibles par l'utilisateur (filtrées par RLS)
    const [projects, members, tasks] = await Promise.all([
      supabase.from('projects').select('*'),
      supabase.from('project_members').select('*').eq('user_id', user!.id),
      supabase.from('tasks').select('*').or(`assignee_id.eq.${user!.id},created_by.eq.${user!.id}`),
    ])
    const blob = new Blob(
      [JSON.stringify({ account: { email: user?.email, created_at: user?.created_at }, profile, memberships: members.data, projects: projects.data, tasks: tasks.data }, null, 2)],
      { type: 'application/json' },
    )
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'planea-mes-donnees.json'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function deleteAccount() {
    const ok = window.prompt(
      'Cette action supprime ton compte et tous les projets dont tu es propriétaire. Tape SUPPRIMER pour confirmer.',
    )
    if (ok !== 'SUPPRIMER') return
    setDeleting(true)
    const { error } = await supabase.rpc('delete_my_account')
    setDeleting(false)
    if (error) return setMessage({ kind: 'error', text: frenchError(error.message) })
    await signOut()
    navigate('/connexion', { replace: true })
  }

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <h1 className="text-2xl font-semibold tracking-tight">Mon profil</h1>
      <DemoAccount />

      <form onSubmit={save} className="space-y-5 rounded-2xl bg-white p-6 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
        {message && <Alert kind={message.kind}>{message.text}</Alert>}
        <div className="flex items-center gap-4">
          <Avatar name={pseudo || '?'} color={color} size="lg" />
          <div className="text-sm text-slate-500">{isDemoUser(user) ? 'Compte de démo' : user?.email}</div>
        </div>
        <Field label="Prénom ou pseudo" required maxLength={40} value={pseudo} onChange={(e) => setPseudo(e.target.value)} />
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-300">Ma couleur dans le Gantt</legend>
          <div className="flex flex-wrap gap-2">
            {palette.map((c) => (
              <label key={c} className="cursor-pointer">
                <input type="radio" name="color" value={c} checked={color === c} onChange={() => setColor(c)} className="peer sr-only" />
                <span
                  className="block size-9 rounded-full ring-offset-2 peer-checked:ring-2 peer-checked:ring-slate-900 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 dark:ring-offset-slate-900 dark:peer-checked:ring-white"
                  style={{ backgroundColor: c }}
                />
                <span className="sr-only">{c}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" loading={saving}>
          Enregistrer
        </Button>
      </form>

      <section className="space-y-3 rounded-2xl bg-white p-6 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
        <h2 className="font-semibold">Mes données</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">Télécharge une copie de tes données ou supprime définitivement ton compte.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={exportData}>
            Exporter mes données
          </Button>
          <Button variant="danger" onClick={deleteAccount} loading={deleting}>
            Supprimer mon compte
          </Button>
        </div>
      </section>
    </div>
  )
}
