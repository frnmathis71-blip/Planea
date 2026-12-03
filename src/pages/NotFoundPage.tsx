import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 text-center">
      <p className="text-5xl font-bold text-brand-600">404</p>
      <h1 className="mt-4 text-xl font-semibold">Page introuvable</h1>
      <Link to="/" className="mt-6 text-sm font-medium text-brand-600 hover:underline">
        Retour à l’accueil
      </Link>
    </div>
  )
}
