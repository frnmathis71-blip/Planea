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

const rtf = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' })
const shortFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

/** « à l’instant », « il y a 5 min », « hier », puis la date. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const diff = (now.getTime() - new Date(iso).getTime()) / 1000
  if (diff < 45) return 'à l’instant'
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute')
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour')
  if (diff < 7 * 86400) return rtf.format(-Math.round(diff / 86400), 'day')
  return shortFmt.format(new Date(iso))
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
    [/anonymous sign-ins are disabled/i, 'La démo n’est pas activée sur ce serveur.'],
    [/failed to fetch/i, 'Connexion au serveur impossible. Vérifie ta connexion internet.'],
  ]
  return map.find(([re]) => re.test(message))?.[1] ?? message
}
