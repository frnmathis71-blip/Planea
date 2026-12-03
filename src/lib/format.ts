import type { ProjectRole } from './database.types'

export const roleLabels: Record<ProjectRole, string> = {
  owner: 'Propriétaire',
  admin: 'Administrateur',
  member: 'Membre',
  viewer: 'Lecteur',
}

const dateFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  return dateFmt.format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso))
}


/** Traduit les messages d'erreur Supabase les plus courants. */
export function frenchError(message: string): string {
  const map: [RegExp, string][] = [
    [/invalid login credentials/i, 'E-mail ou mot de passe incorrect.'],
    [/email not confirmed/i, "Confirme d'abord ton adresse e-mail (vérifie ta boîte de réception)."],
    [/user already registered/i, 'Un compte existe déjà avec cette adresse e-mail.'],
    [/password should be at least/i, 'Le mot de passe doit contenir au moins 8 caractères.'],
    [/rate limit|too many requests/i, 'Trop de tentatives. Réessaie dans quelques minutes.'],
    [/new password should be different/i, "Le nouveau mot de passe doit être différent de l'ancien."],
    [/failed to fetch/i, 'Connexion au serveur impossible. Vérifie ta connexion internet.'],
  ]
  return map.find(([re]) => re.test(message))?.[1] ?? message
}
