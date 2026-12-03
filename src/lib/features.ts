/**
 * Envoi d'e-mails (Brevo branché sur Supabase). Tant qu'il n'est pas prêt,
 * VITE_EMAIL_ENABLED=false masque tout ce qui en dépend : mot de passe oublié,
 * invitations par e-mail, écran « vérifie ta boîte mail ». Il faut alors aussi
 * désactiver « Confirm email » dans Supabase (Authentication → Sign In / Providers → Email).
 */
export const emailEnabled = import.meta.env.VITE_EMAIL_ENABLED !== 'false'
