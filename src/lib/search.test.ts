import { describe, expect, it } from 'vitest'
import { escapeLike, matchScore, normalize } from './search'

describe('recherche', () => {
  it('ignore accents et casse', () => {
    expect(normalize('  Rénovation ÉTÉ ')).toBe('renovation ete')
    expect(matchScore('Rénovation cuisine', 'renov')).toBe(0)
  })

  it('classe début, début de mot, puis le reste', () => {
    expect(matchScore('Site web', 'site')).toBe(0)
    expect(matchScore('Refonte du site', 'site')).toBe(1)
    expect(matchScore('Prérequis', 'requis')).toBe(2)
  })

  it('exige tous les mots', () => {
    expect(matchScore('Lancement produit', 'produit lanc')).toBe(1)
    expect(matchScore('Lancement produit', 'produit vente')).toBe(null)
  })

  it('échappe les jokers SQL', () => {
    expect(escapeLike('50%_a\\b')).toBe('50\\%\\_a\\\\b')
  })
})
