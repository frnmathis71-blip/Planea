import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthLayout } from '../components/AuthLayout'
import { Alert, Button, Field } from '../components/ui'
import { frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reinitialiser`,
    })
    setLoading(false)
    if (error) return setError(frenchError(error.message))
    setSent(true)
  }

  return (
    <AuthLayout
      title="Mot de passe oublié"
      subtitle="On t'envoie un lien pour en choisir un nouveau."
      footer={
        <Link to="/connexion" className="font-medium text-brand-600 hover:underline">
          Retour à la connexion
        </Link>
      }
    >
      {sent ? (
        <Alert kind="success">Si un compte existe pour {email}, un e-mail vient de partir. Le lien est valable une heure.</Alert>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <Field label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" loading={loading} className="w-full">
            Envoyer le lien
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}
