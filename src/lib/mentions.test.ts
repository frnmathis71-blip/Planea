import { describe, expect, it } from 'vitest'
import { timeAgo } from './format'
import { findMentions, insertMention, mentionAt, splitMentions } from './mentions'

const members = [
  { id: 'lea', name: 'Léa' },
  { id: 'leam', name: 'Léa Martin' },
  { id: 'tom', name: 'Tom' },
  { id: 'ines', name: 'Inès' },
]

describe('findMentions', () => {
  it('trouve les membres mentionnés, sans doublon', () => {
    expect(findMentions('@Tom et @Inès, vous validez ? @Tom', members)).toEqual(['tom', 'ines'])
  })
  it('préfère le pseudo le plus long', () => {
    expect(findMentions('Merci @Léa Martin !', members)).toEqual(['leam'])
    expect(findMentions('Merci @Léa !', members)).toEqual(['lea'])
  })
  it('ignore la casse mais pas un mot plus long', () => {
    expect(findMentions('@tom', members)).toEqual(['tom'])
    expect(findMentions('@Tomate', members)).toEqual([])
  })
  it('ignore les adresses e-mail', () => {
    expect(findMentions('écris à tom@Tom.fr', members)).toEqual([])
  })
})

describe('splitMentions', () => {
  it('découpe le texte autour des mentions', () => {
    expect(splitMentions('Ok @Inès.', members)).toEqual([{ text: 'Ok ' }, { text: '@Inès', userId: 'ines' }, { text: '.' }])
  })
})

describe('mentionAt', () => {
  it('propose les membres pendant la saisie, sans tenir compte des accents', () => {
    const q = mentionAt('Bonjour @le', 11, members)
    expect(q?.start).toBe(8)
    expect(q?.matches.map((m) => m.id)).toEqual(['lea', 'leam'])
  })
  it('propose aussi sur le nom de famille', () => {
    expect(mentionAt('@Mar', 4, members)?.matches.map((m) => m.id)).toEqual(['leam'])
  })
  it('tout le monde juste après « @ »', () => {
    expect(mentionAt('@', 1, members)?.matches).toHaveLength(4)
  })
  it('rien hors d’une mention', () => {
    expect(mentionAt('Bonjour', 7, members)).toBeNull()
    expect(mentionAt('tom@x', 5, members)).toBeNull()
    expect(mentionAt('@Léa tu valides', 15, members)).toBeNull()
  })
})

describe('insertMention', () => {
  it('remplace la saisie par le pseudo complet', () => {
    const text = 'Salut @lé, ça va'
    const q = mentionAt(text, 9, members)!
    expect(insertMention(text, q, 9, members[1])).toEqual({ text: 'Salut @Léa Martin, ça va', caret: 17 })
  })
  it('ajoute une espace en fin de texte', () => {
    const q = mentionAt('@to', 3, members)!
    expect(insertMention('@to', q, 3, members[2])).toEqual({ text: '@Tom ', caret: 5 })
  })
})

describe('timeAgo', () => {
  const now = new Date('2026-12-03T12:00:00Z')
  it('formule relative en français', () => {
    expect(timeAgo('2026-12-03T11:59:40Z', now)).toBe('à l’instant')
    expect(timeAgo('2026-12-03T11:55:00Z', now)).toBe('il y a 5 minutes')
    expect(timeAgo('2026-12-02T12:00:00Z', now)).toBe('hier')
    expect(timeAgo('2026-11-01T12:00:00Z', now)).toMatch(/1 nov/)
  })
})
