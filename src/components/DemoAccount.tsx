import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { isDemoUser } from '../lib/demo'
import { frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'
import { Alert, Button, Field } from './ui'

/**
 * Transformer le compte de démo (anonyme) en vrai compte, sans rien perdre :
 * 1. le visiteur donne son e-mail et reçoit un lien de confirmation ;
 * 2. revenu par ce lien, il choisit son mot de passe.
 * L'identifiant ne change pas : projets, tâches et commentaires restent à lui.
 */
export function DemoAccount() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const ref = useRef<HTMLElement>(null)
  const verified = params.get('compte') === 'verifie'

  useEffect(() => {
    if (location.hash === '#compte') ref.current?.scrollIntoView({ block: 'start' })
  }, [location.hash])

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null)
  const [done, setDone] = useState(false)

  if (done) return <Alert kind="success">Ton compte est créé. Tu pourras te connecter avec ton e-mail et ce mot de passe.</Alert>
  if (!user || (!isDemoUser(user) && !verified)) return null

  const pending = user.new_email ?? (isDemoUser(user) ? null : user.email)

  async function sendLink(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    const { error } = await supabase.auth.updateUser(
      { email: email.trim().toLowerCase() },
      { emailRedirectTo: `${window.location.origin}/profil?compte=verifie` },
    )
    setBusy(false)
    if (error) return setMessage({ kind: 'error', text: frenchError(error.message) })
    setMessage({ kind: 'success', text: `C’est presque fini : clique sur le lien envoyé à ${email.trim()} pour confirmer ton adresse.` })
  }

  async function choosePassword(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) return setMessage({ kind: 'error', text: frenchError(error.message) })
    setPassword('')
    setDone(true)
    navigate('/profil', { replace: true })
  }

  return (
    <section id="compte" ref={ref} className="scroll-mt-20 space-y-4 rounded-2xl bg-white p-6 ring-2 ring-amber-300 dark:bg-slate-900 dark:ring-amber-700">
      <div>
        <h2 className="font-semibold">{verified ? 'Choisis ton mot de passe' : 'Créer mon compte et garder mon travail'}</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {verified
            ? 'Ton adresse est confirmée. Dernière étape : un mot de passe pour te reconnecter.'
            : 'Ton espace de démo est effacé au bout de 7 jours. Avec un compte, tes projets, tâches et commentaires restent à toi.'}
        </p>
      </div>
      {message && <Alert kind={message.kind}>{message.text}</Alert>}
      {verified ? (
        <form onSubmit={choosePassword} className="space-y-4">
          <Field label="Mot de passe" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
          <Button type="submit" loading={busy}>
            Enregistrer mon mot de passe
          </Button>
        </form>
      ) : (
        <form onSubmit={sendLink} className="space-y-4">
          {pending && !message && <Alert kind="info">Un lien de confirmation a été envoyé à {pending}. Pas reçu ? Tu peux le renvoyer.</Alert>}
          <Field label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" loading={busy}>
            Recevoir le lien de confirmation
          </Button>
        </form>
      )}
    </section>
  )
}
