/** N'autorise que les redirections internes (évite les redirections ouvertes). */
export function safeRedirect(value: string | null): string {
  if (value && value.startsWith('/') && !value.startsWith('//')) return value
  return '/tableau-de-bord'
}
