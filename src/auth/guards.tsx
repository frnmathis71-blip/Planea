import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { FullPageSpinner } from '../components/ui'
import { safeRedirect } from '../lib/redirect'
import { useAuth } from './context'

/** Pages réservées aux utilisateurs connectés. */
export function RequireAuth() {
  const { session, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullPageSpinner />
  if (!session) {
    const redirect = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/connexion?redirect=${redirect}`} replace />
  }
  return <Outlet />
}

/** Pages de connexion/inscription : redirige si déjà connecté. */
export function GuestOnly() {
  const { session, loading, recovering } = useAuth()
  const location = useLocation()
  if (loading) return <FullPageSpinner />
  if (session && !recovering) {
    const redirect = new URLSearchParams(location.search).get('redirect')
    return <Navigate to={safeRedirect(redirect)} replace />
  }
  return <Outlet />
}
