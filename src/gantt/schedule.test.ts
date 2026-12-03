import { describe, expect, it } from 'vitest'
import { checkDependency, shiftSuccessors, type SchedTask } from './schedule'

const t = (id: string, start: string, end: string, extra: Partial<SchedTask> = {}): SchedTask => ({
  id,
  kind: 'task',
  start_date: start,
  end_date: end,
  parent_id: null,
  ...extra,
})

describe('shiftSuccessors', () => {
  it('repousse le successeur au lendemain de la fin, en gardant sa durée', () => {
    const tasks = [t('a', '2026-12-01', '2026-12-05'), t('b', '2026-12-04', '2026-12-06')]
    const out = shiftSuccessors(tasks, [{ source_id: 'a', target_id: 'b' }], ['a'])
    expect(out.get('b')).toEqual({ start_date: '2026-12-06', end_date: '2026-12-08' })
  })

  it('ne touche pas un successeur déjà assez tard, ni ne l’avance', () => {
    const tasks = [t('a', '2026-12-01', '2026-12-02'), t('b', '2026-12-10', '2026-12-11')]
    expect(shiftSuccessors(tasks, [{ source_id: 'a', target_id: 'b' }], ['a']).size).toBe(0)
  })

  it('propage en chaîne et prend la contrainte la plus forte (losange)', () => {
    const tasks = [
      t('a', '2026-12-01', '2026-12-03'),
      t('b', '2026-12-01', '2026-12-01'),
      t('c', '2026-12-01', '2026-12-08'),
      t('d', '2026-12-02', '2026-12-02'),
    ]
    const deps = [
      { source_id: 'a', target_id: 'b' },
      { source_id: 'a', target_id: 'c' },
      { source_id: 'b', target_id: 'd' },
      { source_id: 'c', target_id: 'd' },
    ]
    const out = shiftSuccessors(tasks, deps, ['a'])
    expect(out.get('b')).toEqual({ start_date: '2026-12-04', end_date: '2026-12-04' })
    expect(out.get('c')).toEqual({ start_date: '2026-12-04', end_date: '2026-12-11' })
    expect(out.get('d')).toEqual({ start_date: '2026-12-12', end_date: '2026-12-12' })
  })

  it('un jalon peut tomber le jour de la fin de la tâche', () => {
    const tasks = [t('a', '2026-12-01', '2026-12-05'), t('m', '2026-12-03', '2026-12-03', { kind: 'milestone' })]
    const out = shiftSuccessors(tasks, [{ source_id: 'a', target_id: 'm' }], ['a'])
    expect(out.get('m')).toEqual({ start_date: '2026-12-05', end_date: '2026-12-05' })
  })

  it('une phase repoussée entraîne ses sous-tâches', () => {
    const tasks = [
      t('a', '2026-12-01', '2026-12-05'),
      t('p', '2026-12-03', '2026-12-06', { kind: 'phase' }),
      t('p1', '2026-12-03', '2026-12-04', { parent_id: 'p' }),
    ]
    const out = shiftSuccessors(tasks, [{ source_id: 'a', target_id: 'p' }], ['a'])
    expect(out.get('p')).toEqual({ start_date: '2026-12-06', end_date: '2026-12-09' })
    expect(out.get('p1')).toEqual({ start_date: '2026-12-06', end_date: '2026-12-07' })
  })

  it('traverse les changements de mois et d’heure (fin octobre)', () => {
    const tasks = [t('a', '2026-10-20', '2026-10-31'), t('b', '2026-10-25', '2026-10-26')]
    const out = shiftSuccessors(tasks, [{ source_id: 'a', target_id: 'b' }], ['a'])
    expect(out.get('b')).toEqual({ start_date: '2026-11-01', end_date: '2026-11-02' })
  })
})

describe('checkDependency', () => {
  const tasks = [t('a', '2026-12-01', '2026-12-02'), t('b', '2026-12-03', '2026-12-04'), t('c', '2026-12-05', '2026-12-06'), t('p', '2026-12-01', '2026-12-02', { kind: 'phase' }), t('p1', '2026-12-01', '2026-12-02', { parent_id: 'p' })]
  const deps = [
    { source_id: 'a', target_id: 'b' },
    { source_id: 'b', target_id: 'c' },
  ]
  it('accepte une dépendance valide', () => expect(checkDependency(tasks, deps, 'a', 'c').ok).toBe(true))
  it('refuse une boucle', () => expect(checkDependency(tasks, deps, 'c', 'a').ok).toBe(false))
  it('refuse un doublon', () => expect(checkDependency(tasks, deps, 'a', 'b').ok).toBe(false))
  it('refuse une dépendance vers soi-même', () => expect(checkDependency(tasks, deps, 'a', 'a').ok).toBe(false))
  it('refuse une dépendance entre une phase et ses tâches', () => {
    expect(checkDependency(tasks, deps, 'p', 'p1').ok).toBe(false)
    expect(checkDependency(tasks, deps, 'p1', 'p').ok).toBe(false)
  })
})
