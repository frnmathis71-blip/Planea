// Edge Function « send-invitation »
//
// Crée (ou renouvelle) une invitation par e-mail et envoie le message via Brevo.
// La fonction agit avec le jeton de l'utilisateur qui l'appelle : ce sont donc
// les règles RLS qui décident s'il a le droit d'inviter. Aucune clé service_role
// n'est nécessaire ici.
//
// Secrets à définir (supabase secrets set ...) :
//   BREVO_API_KEY      clé API Brevo (SMTP & API > Clés API)
//   MAIL_FROM          adresse d'expédition validée dans Brevo
//   SITE_URL           ex. https://planea.mondomaine.fr
//   ALLOWED_ORIGINS    ex. https://planea.mondomaine.fr,http://localhost:5173

import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { corsHeaders } from '../_shared/cors.ts'
import { renderInvitationEmail, roleLabel } from '../_shared/invitation-email.ts'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ROLES = new Set(['admin', 'member', 'viewer'])

Deno.serve(async (req) => {
  const cors = corsHeaders(req)
  const reply = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'Méthode non autorisée' })

  const authorization = req.headers.get('Authorization')
  if (!authorization) return reply(401, { error: 'Non connecté' })

  let body: { project_id?: unknown; email?: unknown; role?: unknown }
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Requête invalide' })
  }

  const projectId = typeof body.project_id === 'string' ? body.project_id : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const role = typeof body.role === 'string' ? body.role : ''
  if (!projectId || !EMAIL_RE.test(email) || email.length > 254) return reply(400, { error: 'Adresse e-mail invalide' })
  if (!ROLES.has(role)) return reply(400, { error: 'Rôle invalide' })

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError || !userData.user) return reply(401, { error: 'Session expirée, reconnecte-toi' })
  const me = userData.user
  // visiteur du mode démo (connexion anonyme) : pas d'envoi d'e-mail
  if (me.is_anonymous) return reply(403, { error: 'Crée un compte pour inviter des membres (tu es en mode démo).' })

  if (me.email?.toLowerCase() === email) return reply(400, { error: 'Tu ne peux pas t’inviter toi-même' })

  // RLS : le projet n'est lisible que si je suis membre
  const [{ data: project }, { data: profile }] = await Promise.all([
    supabase.from('projects').select('id, name, archived').eq('id', projectId).maybeSingle(),
    supabase.from('profiles').select('pseudo').eq('id', me.id).maybeSingle(),
  ])
  if (!project) return reply(404, { error: 'Projet introuvable' })
  if (project.archived) return reply(400, { error: 'Ce projet est archivé' })

  // Renvoyer une invitation = annuler l'ancienne puis en créer une nouvelle (nouveau jeton, nouvelle échéance)
  await supabase
    .from('invitations')
    .update({ status: 'cancelled' })
    .eq('project_id', projectId)
    .eq('email', email)
    .eq('status', 'pending')

  const { data: invitation, error: insertError } = await supabase
    .from('invitations')
    .insert({ project_id: projectId, email, role, invited_by: me.id })
    .select('id, token, expires_at')
    .single()

  if (insertError || !invitation) {
    const message = insertError?.message ?? ''
    if (/row-level security/i.test(message)) {
      return reply(403, { error: role === 'admin' ? 'Seul le propriétaire peut inviter un administrateur' : 'Tu n’as pas le droit d’inviter dans ce projet' })
    }
    // messages explicites levés par le trigger check_invitation
    if (insertError?.code === 'P0001') return reply(400, { error: message })
    console.error('insert invitation', insertError)
    return reply(500, { error: 'Impossible de créer l’invitation' })
  }

  const siteUrl = (Deno.env.get('SITE_URL') ?? 'http://localhost:5173').replace(/\/$/, '')
  const link = `${siteUrl}/invitation/${invitation.token}?email=${encodeURIComponent(email)}`
  const mail = renderInvitationEmail({
    projectName: project.name,
    inviterName: profile?.pseudo ?? me.email ?? 'Un membre',
    roleLabel: roleLabel(role),
    link,
    expiresAt: new Date(invitation.expires_at),
  })

  const apiKey = Deno.env.get('BREVO_API_KEY')
  const from = Deno.env.get('MAIL_FROM')
  let emailSent = false
  if (apiKey && from) {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'Planea', email: from },
        to: [{ email }],
        subject: mail.subject,
        htmlContent: mail.html,
        textContent: mail.text,
        tags: ['invitation'],
      }),
    })
    emailSent = res.ok
    if (!res.ok) console.error('Brevo', res.status, await res.text())
  } else {
    console.warn('BREVO_API_KEY ou MAIL_FROM manquant : e-mail non envoyé')
  }

  // L'invitation existe même si l'e-mail est parti en erreur : on renvoie le lien
  // pour que la personne qui invite puisse le transmettre elle-même.
  return reply(200, { invitation_id: invitation.id, email_sent: emailSent, link })
})
