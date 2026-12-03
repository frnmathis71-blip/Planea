// @mentions dans les commentaires : détection pendant la saisie, insertion,
// et repérage des personnes mentionnées dans un texte.
// Les pseudos peuvent contenir des espaces (« Léa M. ») : on compare donc le
// texte qui suit « @ » avec les pseudos connus, le plus long d'abord.

export type Mentionable = { id: string; name: string }

export type Segment = { text: string; userId?: string }

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr')

/** Un « @ » ne commence une mention qu'en début de texte ou après un espace / une ponctuation ouvrante. */
const canStart = (text: string, at: number) => at === 0 || /[\s([{"'«]/.test(text[at - 1])

/** Une mention se termine en fin de texte, sur un espace ou une ponctuation. */
const canEnd = (text: string, end: number) => end >= text.length || /[\s.,;:!?)\]}"'»…]/.test(text[end])

/** Membre mentionné à la position `at` (qui pointe sur « @ »), le pseudo le plus long l'emportant. */
function matchAt(text: string, at: number, byLength: Mentionable[]): Mentionable | null {
  if (text[at] !== '@' || !canStart(text, at)) return null
  const rest = text.slice(at + 1)
  for (const m of byLength) {
    const n = m.name.length
    if (n && rest.slice(0, n).toLocaleLowerCase('fr') === m.name.toLocaleLowerCase('fr') && canEnd(text, at + 1 + n)) return m
  }
  return null
}

const longestFirst = (members: Mentionable[]) => [...members].filter((m) => m.name.trim()).sort((a, b) => b.name.length - a.name.length)

/** Découpe un texte en morceaux, les mentions portant l'identifiant du membre. */
export function splitMentions(text: string, members: Mentionable[]): Segment[] {
  const byLength = longestFirst(members)
  const out: Segment[] = []
  let buf = ''
  for (let i = 0; i < text.length; ) {
    const m = text[i] === '@' ? matchAt(text, i, byLength) : null
    if (m) {
      if (buf) out.push({ text: buf })
      buf = ''
      out.push({ text: text.slice(i, i + 1 + m.name.length), userId: m.id })
      i += 1 + m.name.length
    } else {
      buf += text[i]
      i++
    }
  }
  if (buf) out.push({ text: buf })
  return out
}

/** Identifiants des membres mentionnés, sans doublon. */
export function findMentions(text: string, members: Mentionable[]): string[] {
  return [...new Set(splitMentions(text, members).flatMap((s) => (s.userId ? [s.userId] : [])))]
}

export type MentionQuery = { start: number; query: string; matches: Mentionable[] }

/**
 * Saisie en cours d'une mention juste avant le curseur (« … @Lé| »).
 * Renvoie les membres proposés, ou null s'il n'y a pas de mention en cours.
 */
export function mentionAt(text: string, caret: number, members: Mentionable[], limit = 6): MentionQuery | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0 || !canStart(text, at)) return null
  const query = before.slice(at + 1)
  if (query.length > 40 || /[\n@]/.test(query)) return null
  const q = fold(query)
  const matches = members.filter((m) => {
    const name = fold(m.name)
    // début du pseudo, ou début d'un de ses mots (« @M » propose « Léa Martin »)
    return name.startsWith(q) || name.split(/\s+/).some((w) => w.startsWith(q))
  })
  // « @Léa tu valides » : plus personne ne correspond, ce n'est plus une mention en cours
  if (!matches.length && /\s/.test(query)) return null
  return { start: at, query, matches: matches.slice(0, limit) }
}

/** Remplace la mention en cours par « @Pseudo » (suivi d'une espace si besoin). */
export function insertMention(text: string, q: MentionQuery, caret: number, member: Mentionable): { text: string; caret: number } {
  const after = text.slice(caret)
  // pas d'espace ajoutée si une ponctuation ou une espace suit déjà
  const inserted = `@${member.name}${/^[\s.,;:!?)\]}»…]/.test(after) ? '' : ' '}`
  return { text: text.slice(0, q.start) + inserted + after, caret: q.start + inserted.length }
}
