import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { AuthLayout } from '../components/AuthLayout'
import { Alert, Button, Field, FullPageSpinner } from '../components/ui'
import { frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'

export function ResetPasswordPage() {
  const { session, loading: authLoading, clearRecovering } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  if (authLoading) return <FullPageSpinner />

  if (!session) {
    return (
      <AuthLayout title="Lien invalide ou expiré">
        <p className="text-sm text-slate-600 dark:text-slate-400">Demande un nouveau lien de réinitialisation.</p>
        <Link to="/mot-de-passe-oublie" className="mt-4 inline-block text-sm font-medium text-brand-600 hover:underline">
          Recevoir un nouveau lien
        </Link>
      </AuthLayout>
    )
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (password.length < 8) return setError('Le mot de passe doit contenir au moins 8 caractères.')
    if (password !== confirm) return setError('Les deux mots de passe ne correspondent pas.')
    setLoading(true)
    setError(null)
    const { error } = await supabase.auth.updateUser({ password })
    setLoading(false)
    if (error) return setError(frenchError(error.message))
    clearRecovering()
    navigate('/tableau-de-bord', { replace: true })
  }

  return (
    <AuthLayout title="Nouveau mot de passe">
      <form onSubmit={onSubmit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Nouveau mot de passe" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        <Field label="Confirmer" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Button type="submit" loading={loading} className="w-full">
          Enregistrer
        </Button>
      </form>
    </AuthLayout>
  )
}
