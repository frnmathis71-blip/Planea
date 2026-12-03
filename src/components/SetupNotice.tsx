import { AuthLayout } from './AuthLayout'

/** Affiché tant que les variables d'environnement Supabase ne sont pas renseignées. */
export function SetupNotice() {
  return (
    <AuthLayout title="Configuration requise" subtitle="Planea n’est pas encore relié à Supabase.">
      <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700 dark:text-slate-300">
        <li>Copie <code>.env.example</code> en <code>.env.local</code>.</li>
        <li>Renseigne <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code>.</li>
        <li>Relance <code>npm run dev</code>.</li>
      </ol>
    </AuthLayout>
  )
}
