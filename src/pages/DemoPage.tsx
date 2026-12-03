import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { AuthLayout } from '../components/AuthLayout'
import { Alert, FullPageSpinner } from '../components/ui'
import { demoEnabled, isDemoUser, startDemo } from '../lib/demo'
import { frenchError } from '../lib/format'

/**
 * Lien direct vers la démo (/demo), à mettre dans un portfolio :
 * crée un espace de démo et ouvre le projet d'exemple, sans inscription.
 */
export function DemoPage() {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)
  // un vrai compte déjà connecté va simplement à ses projets
  const realUser = !!user && !isDemoUser(user)

  useEffect(() => {
    if (loading || realUser || !demoEnabled || started.current) return
    started.current = true
    startDemo()
      .then((id) => navigate(`/projets/${id}`, { replace: true }))
      .catch((e: { message?: string }) => setError(frenchError(e.message ?? 'Erreur inconnue')))
  }, [loading, navigate, realUser])

  if (realUser) return <Navigate to="/projets" replace />
  if (!demoEnabled || error) {
    return (
      <AuthLayout title="Démo indisponible" subtitle="La démo n’est pas accessible pour le moment.">
        {error && <Alert>{error}</Alert>}
        <Link to="/connexion" className="mt-4 inline-block text-sm font-medium text-brand-600 hover:underline">
          Aller à la connexion
        </Link>
      </AuthLayout>
    )
  }
  return <FullPageSpinner />
}
