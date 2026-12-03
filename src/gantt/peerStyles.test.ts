import { describe, expect, it } from 'vitest'
import { cssString, editingLabel, peerStyles } from './peerStyles'

const info: Record<string, { name: string; color: string }> = {
  lea: { name: 'Léa', color: '#10b981' },
  tom: { name: 'Tom', color: '#f59e0b' },
  bad: { name: 'x"}body{display:none}/*', color: 'red;background:url(x)' },
}
const infoOf = (id: string) => info[id]

describe('peerStyles', () => {
  it('affiche « Léa modifie… » et un contour sur la barre', () => {
    const css = peerStyles([{ userId: 'lea', selected: 't1', editing: 't1' }], infoOf)
    expect(css).toContain('.wx-bar[data-id=":t1"]{outline:2px solid #10b981')
    expect(css).toContain('content:"Léa modifie…"')
  })
  it('regroupe plusieurs personnes sur la même tâche', () => {
    const css = peerStyles(
      [
        { userId: 'lea', selected: 't1', editing: 't1' },
        { userId: 'tom', selected: 't1', editing: 't1' },
      ],
      infoOf,
    )
    expect(css).toContain('content:"Léa et Tom modifient…"')
  })
  it('simple sélection : liseré seulement', () => {
    const css = peerStyles([{ userId: 'tom', selected: 't2', editing: null }], infoOf)
    expect(css).toBe('.planea-gantt .wx-row[data-id=":t2"]{box-shadow:inset 3px 0 0 #f59e0b}')
  })
  it('ignore les personnes qui ne sont pas membres', () => {
    expect(peerStyles([{ userId: 'inconnu', selected: 't1', editing: 't1' }], infoOf)).toBe('')
  })
  it('neutralise un pseudo, une couleur ou un identifiant piégés', () => {
    const css = peerStyles([{ userId: 'bad', selected: null, editing: 'a"]{}*{color:red' }], infoOf)
    expect(css).not.toContain('url(')
    expect(css).toContain('#64748b')
    // les guillemets du pseudo et de l'identifiant sont échappés : ils ne ferment rien
    expect(css).toContain('content:"x\\22 }body{display:none}/*')
    expect(css).toContain('[data-id=":a\\22 ]{}*{color:red"]')
    expect(css).not.toMatch(/data-id=":a"/)
  })
})

describe('utilitaires', () => {
  it('cssString échappe guillemets, antislash et retours à la ligne', () => {
    expect(cssString('a"b\\c\nd')).toBe('a\\22 b\\5c c\\a d')
  })
  it('editingLabel accorde le verbe', () => {
    expect(editingLabel(['Léa'])).toBe('Léa modifie…')
    expect(editingLabel(['Léa', 'Tom', 'Inès'])).toBe('Léa, Tom et Inès modifient…')
  })
})
