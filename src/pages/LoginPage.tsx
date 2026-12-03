import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { demoEnabled, startDemo } from '../lib/demo'
import { emailEnabled } from '../lib/features'
import { safeRedirect } from '../lib/redirect'
import { AuthLayout } from '../components/AuthLayout'
import { Alert, Button, Field } from '../components/ui'
import { frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'

export function LoginPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const redirect = params.get('redirect')
  const [demoLoading, setDemoLoading] = useState(false)

  async function tryDemo() {
    setDemoLoading(true)
    setError(null)
    try {
      const id = await startDemo()
      navigate(`/projets/${id}`, { replace: true })
    } catch (e) {
      setError(frenchError((e as { message?: string }).message ?? 'Erreur inconnue'))
      setDemoLoading(false)
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setLoading(false)
    if (error) return setError(frenchError(error.message))
    navigate(safeRedirect(redirect), { replace: true })
  }

  const suffix = redirect ? `?redirect=${encodeURIComponent(redirect)}` : ''

  return (
    <AuthLayout
      title="Connexion"
      subtitle="Retrouve tes plannings d'équipe."
      footer={
        <>
          Pas encore de compte ?{' '}
          <Link to={`/inscription${suffix}`} className="font-medium text-brand-600 hover:underline">
            Créer un compte
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {params.get('confirme') && <Alert kind="success">Adresse confirmée, tu peux te connecter.</Alert>}
        {error && <Alert>{error}</Alert>}
        <Field label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label="Mot de passe"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {emailEnabled && (
          <div className="text-right text-sm">
            <Link to="/mot-de-passe-oublie" className="text-brand-600 hover:underline">
              Mot de passe oublié ?
            </Link>
          </div>
        )}
        <Button type="submit" loading={loading} className="w-full">
          Se connecter
        </Button>
      </form>
      {demoEnabled && (
        <div className="mt-6 border-t border-slate-200 pt-6 text-center dark:border-slate-800">
          <Button variant="secondary" onClick={tryDemo} loading={demoLoading} className="w-full">
            Essayer la démo, sans inscription
          </Button>
          <p className="mt-2 text-xs text-slate-500">Un projet d’exemple rien que pour toi, gardé 7 jours.</p>
        </div>
      )}
    </AuthLayout>
  )
}
