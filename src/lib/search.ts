// Recherche tolérante : sans accents ni casse, tous les mots doivent apparaître.

export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

/**
 * Score de pertinence (plus petit = meilleur), ou null si ça ne correspond pas.
 * 0 : le texte commence par la recherche ; 1 : un mot commence par un des
 * termes ; 2 : les termes apparaissent quelque part.
 */
export function matchScore(text: string, query: string): number | null {
  const q = normalize(query)
  if (!q) return 2
  const t = normalize(text)
  const terms = q.split(/\s+/)
  if (!terms.every((term) => t.includes(term))) return null
  if (t.startsWith(q)) return 0
  const words = t.split(/[\s\-_'’.,/]+/)
  return terms.some((term) => words.some((w) => w.startsWith(term))) ? 1 : 2
}

/** Échappe les jokers de ILIKE (% et _) pour la recherche côté base. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`)
