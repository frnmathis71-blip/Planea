import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { AuthLayout } from '../components/AuthLayout'
import { Alert, Button, FullPageSpinner } from '../components/ui'
import type { Database } from '../lib/database.types'
import { frenchError, roleLabels } from '../lib/format'
import { supabase } from '../lib/supabase'

type Preview = Database['public']['Functions']['invite_link_preview']['Returns'][number]

/** Lien d'invitation partageable : /rejoindre/:token */
export function JoinLinkPage() {
  const { token = '' } = useParams()
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const [preview, setPreview] = useState<Preview | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!session) return
    supabase.rpc('invite_link_preview', { p_token: token }).then(({ data }) => setPreview(data?.[0] ?? null))
  }, [session, token])

  if (loading) return <FullPageSpinner />

  const here = encodeURIComponent(`/rejoindre/${token}`)
  if (!session) {
    return (
      <AuthLayout title="Tu as été invité sur Planea" subtitle="Connecte-toi ou crée un compte pour rejoindre le projet.">
        <div className="flex flex-col gap-2">
          <Link to={`/inscription?redirect=${here}`} className="rounded-lg bg-brand-600 px-4 py-2 text-center text-sm font-medium text-white hover:bg-brand-700">
            Créer un compte
          </Link>
          <Link to={`/connexion?redirect=${here}`} className="rounded-lg px-4 py-2 text-center text-sm font-medium ring-1 ring-slate-300 hover:bg-slate-50 dark:ring-slate-700 dark:hover:bg-slate-800">
            J’ai déjà un compte
          </Link>
        </div>
      </AuthLayout>
    )
  }

  if (preview === undefined) return <FullPageSpinner />

  if (!preview || !preview.valid) {
    return (
      <AuthLayout title="Lien expiré" subtitle="Ce lien d’invitation n’est plus valable. Demande-en un nouveau à l’équipe du projet.">
        <Link to="/projets" className="text-sm font-medium text-brand-600 hover:underline">
          Aller à mes projets
        </Link>
      </AuthLayout>
    )
  }

  async function join() {
    setBusy(true)
    const { data, error } = await supabase.rpc('join_by_link', { p_token: token })
    setBusy(false)
    if (error) return setError(frenchError(error.message))
    navigate(`/projets/${data}`, { replace: true })
  }

  return (
    <AuthLayout title={`Rejoindre « ${preview.project_name} »`} subtitle={`Tu rejoindras le projet en tant que ${roleLabels[preview.role].toLowerCase()}.`}>
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}
      <Button onClick={join} loading={busy} className="w-full">
        Rejoindre le projet
      </Button>
    </AuthLayout>
  )
}
