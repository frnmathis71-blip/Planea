import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1'
import { escapeHtml, renderInvitationEmail, roleLabel } from './invitation-email.ts'

Deno.test('échappe le HTML saisi par les utilisateurs', () => {
  assertEquals(escapeHtml(`<b>"Tom" & 'Léa'</b>`), '&lt;b&gt;&quot;Tom&quot; &amp; &#39;Léa&#39;&lt;/b&gt;')
})

Deno.test("le nom du projet ne peut pas injecter de HTML dans l'e-mail", () => {
  const mail = renderInvitationEmail({
    projectName: '<script>alert(1)</script>',
    inviterName: '<img src=x>',
    roleLabel: roleLabel('member'),
    link: 'https://planea.test/invitation/abc?email=a%40b.fr',
    expiresAt: new Date('2026-12-17T10:00:00Z'),
  })
  assert(!mail.html.includes('<script>'))
  assert(!mail.html.includes('<img'))
  assertStringIncludes(mail.html, '&lt;script&gt;')
  assertStringIncludes(mail.text, 'https://planea.test/invitation/abc?email=a%40b.fr')
  assertStringIncludes(mail.text, 'en tant que membre')
  assertStringIncludes(mail.text, '17 décembre')
})
