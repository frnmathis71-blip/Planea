import { describe, expect, it } from 'vitest'
import { parseQuickEntry } from './quickEntry'

// jeudi 3 décembre 2026
const today = '2026-12-03'

describe('parseQuickEntry', () => {
  it('titre seul', () => expect(parseQuickEntry('  Recherche documentaire ', today)).toEqual({ title: 'Recherche documentaire' }))
  it('date et durée collées ou séparées', () => {
    expect(parseQuickEntry('Rédaction 12/12 3j', today)).toEqual({ title: 'Rédaction', start: '2026-12-12', duration: 3 })
    expect(parseQuickEntry('Rédaction 3 jours le 12/12', today)).toEqual({ title: 'Rédaction', start: '2026-12-12', duration: 3 })
  })
  it('semaines', () => expect(parseQuickEntry('Tournage 2 sem', today).duration).toBe(14))
  it('jalon : durée 0', () => expect(parseQuickEntry('Oral 0j 18/12', today)).toEqual({ title: 'Oral', start: '2026-12-18', duration: 0 }))
  it('demain, aujourd’hui, jours de la semaine', () => {
    expect(parseQuickEntry('Réunion demain', today).start).toBe('2026-12-04')
    expect(parseQuickEntry('Point auj', today).start).toBe('2026-12-03')
    expect(parseQuickEntry('Point lundi', today).start).toBe('2026-12-07')
    expect(parseQuickEntry('Point jeudi', today).start).toBe('2026-12-10') // jamais aujourd'hui
  })
  it('date sans année déjà passée depuis longtemps -> l’an prochain', () => {
    expect(parseQuickEntry('Rendu 15/01', today).start).toBe('2027-01-15')
    expect(parseQuickEntry('Bilan 20/11', today).start).toBe('2026-11-20')
    expect(parseQuickEntry('Rendu 15/01/26', today).start).toBe('2026-01-15')
  })
  it('ne prend pas un nombre du titre pour une durée', () => {
    expect(parseQuickEntry('Chapitre 3', today)).toEqual({ title: 'Chapitre 3' })
    expect(parseQuickEntry('3j', today)).toEqual({ title: '3j' })
  })
  it('date invalide ignorée', () => expect(parseQuickEntry('Fête 31/02', today)).toEqual({ title: 'Fête 31/02' }))
})
