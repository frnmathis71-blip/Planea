// Gabarit de l'e-mail d'invitation. Toutes les valeurs saisies par des
// utilisateurs (nom du projet, pseudo) sont échappées avant d'entrer dans le HTML.

export type InvitationEmail = {
  projectName: string
  inviterName: string
  roleLabel: string
  link: string
  expiresAt: Date
}

const roleLabels: Record<string, string> = {
  admin: 'administrateur',
  member: 'membre',
  viewer: 'lecteur',
}

export function roleLabel(role: string): string {
  return roleLabels[role] ?? role
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function renderInvitationEmail(e: InvitationEmail) {
  const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' }).format(e.expiresAt)
  const subject = `${e.inviterName} t'invite sur le projet « ${e.projectName} »`

  const text = [
    `Bonjour,`,
    ``,
    `${e.inviterName} t'invite à rejoindre le projet « ${e.projectName} » sur Planea, en tant que ${e.roleLabel}.`,
    ``,
    `Pour accepter, ouvre ce lien : ${e.link}`,
    ``,
    `Si tu n'as pas encore de compte, tu pourras en créer un en quelques secondes avec cette adresse e-mail.`,
    `Le lien est valable jusqu'au ${date}.`,
    ``,
    `Si tu ne connais pas cette personne, ignore simplement ce message.`,
  ].join('\n')

  const html = `<!doctype html>
<html lang="fr">
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border-radius:16px;padding:32px" cellspacing="0" cellpadding="0">
        <tr><td style="font-size:20px;font-weight:600;color:#4f46e5;padding-bottom:24px">Planea</td></tr>
        <tr><td style="font-size:16px;line-height:24px">
          <strong>${escapeHtml(e.inviterName)}</strong> t'invite à rejoindre le projet
          <strong>« ${escapeHtml(e.projectName)} »</strong> en tant que ${escapeHtml(e.roleLabel)}.
        </td></tr>
        <tr><td style="padding:28px 0">
          <a href="${escapeHtml(e.link)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:8px">Rejoindre le projet</a>
        </td></tr>
        <tr><td style="font-size:14px;line-height:20px;color:#475569">
          Pas encore de compte ? Tu pourras en créer un en quelques secondes avec cette adresse e-mail.<br>
          Le lien est valable jusqu'au ${escapeHtml(date)}.
        </td></tr>
        <tr><td style="font-size:12px;line-height:18px;color:#94a3b8;padding-top:24px">
          Si tu ne connais pas cette personne, ignore simplement ce message.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  return { subject, text, html }
}
