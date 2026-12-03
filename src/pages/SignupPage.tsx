import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { safeRedirect } from '../lib/redirect'
import { AuthLayout } from '../components/AuthLayout'
import { Alert, Button, Field } from '../components/ui'
import { frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'

export function SignupPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [pseudo, setPseudo] = useState('')
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const redirect = safeRedirect(params.get('redirect'))

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (password.length < 8) return setError('Le mot de passe doit contenir au moins 8 caractères.')
    setLoading(true)
    setError(null)
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { pseudo: pseudo.trim() },
        // après confirmation, l'utilisateur revient directement là où il allait (ex. une invitation)
        emailRedirectTo: `${window.location.origin}${redirect}`,
      },
    })
    setLoading(false)
    if (error) return setError(frenchError(error.message))
    // confirmation d'e-mail désactivée dans Supabase : le compte est actif tout de suite
    if (data.session) return navigate(redirect, { replace: true })
    setSentTo(email.trim())
  }

  if (sentTo) {
    return (
      <AuthLayout title="Vérifie ta boîte mail" subtitle={`Un lien de confirmation a été envoyé à ${sentTo}.`}>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Clique sur le lien pour activer ton compte. Pense à regarder dans les courriers indésirables.
        </p>
        <Link to="/connexion" className="mt-6 inline-block text-sm font-medium text-brand-600 hover:underline">
          Retour à la connexion
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Créer un compte"
      subtitle="Gratuit. Il ne faut qu'un e-mail et un mot de passe."
      footer={
        <>
          Déjà inscrit ?{' '}
          <Link to={`/connexion${params.get('redirect') ? `?redirect=${encodeURIComponent(redirect)}` : ''}`} className="font-medium text-brand-600 hover:underline">
            Se connecter
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Prénom ou pseudo" autoComplete="nickname" required maxLength={40} value={pseudo} onChange={(e) => setPseudo(e.target.value)} />
        <Field label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label="Mot de passe"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          hint="8 caractères minimum"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" loading={loading} className="w-full">
          Créer mon compte
        </Button>
        <p className="text-xs text-slate-500">
          En créant un compte, tu acceptes la{' '}
          <Link to="/confidentialite" className="underline">
            politique de confidentialité
          </Link>
          .
        </p>
      </form>
    </AuthLayout>
  )
}
