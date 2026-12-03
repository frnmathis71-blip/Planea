import { Link } from 'react-router-dom'

export function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <Link to="/" className="text-sm text-brand-600 hover:underline">
        ← Retour
      </Link>
      <h1 className="mt-4 text-2xl font-semibold">Politique de confidentialité</h1>
      <div className="mt-6 space-y-4 text-sm leading-6 text-slate-700 dark:text-slate-300">
        <p>
          <strong>Données collectées.</strong> Planea ne collecte que le strict nécessaire : ton adresse e-mail, ton pseudo, ta couleur
          d’affichage et le contenu que tu crées dans tes projets (tâches, commentaires, fichiers).
        </p>
        <p>
          <strong>Hébergement.</strong> Les données sont hébergées dans l’Union européenne (Supabase, région Paris). Les e-mails sont
          envoyés via Brevo.
        </p>
        <p>
          <strong>Visibilité.</strong> Les données d’un projet ne sont visibles que par ses membres. Cet isolement est garanti par la base
          de données elle-même.
        </p>
        <p>
          <strong>Tes droits.</strong> Depuis « Mon profil », tu peux exporter tes données ou supprimer ton compte à tout moment. La
          suppression efface ton compte et les projets dont tu es propriétaire.
        </p>
        <p className="text-slate-500">À compléter avec l’identité du responsable de traitement et un moyen de contact avant la mise en ligne.</p>
      </div>
    </div>
  )
}
