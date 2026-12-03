import { describe, expect, it } from 'vitest'
import { criticalPath, criticalStyles, formatDays, planVariance, varianceStyles, type AnalysisTask } from './analysis'

const t = (id: string, start: string, end: string, p: Partial<AnalysisTask> = {}): AnalysisTask => ({
  id,
  kind: 'task',
  title: id,
  start_date: start,
  end_date: end,
  progress: 0,
  parent_id: null,
  planned_start: start,
  planned_end: end,
  ...p,
})
const dep = (source_id: string, target_id: string) => ({ source_id, target_id })

describe('criticalPath', () => {
  // A (1-3) → B (4-8) → M (jalon le 8)
  //        ↘ C (4-5)  (3 jours de marge)
  const tasks = [
    t('A', '2026-12-01', '2026-12-03'),
    t('B', '2026-12-04', '2026-12-08'),
    t('C', '2026-12-04', '2026-12-05'),
    t('M', '2026-12-08', '2026-12-08', { kind: 'milestone' }),
  ]
  const deps = [dep('A', 'B'), dep('A', 'C'), dep('B', 'M')]

  it('trouve les tâches sans marge', () => {
    const cp = criticalPath(tasks, deps)
    expect(cp.projectEnd).toBe('2026-12-08')
    expect([...cp.critical].sort()).toEqual(['A', 'B', 'M'])
    expect(cp.slack.get('C')).toBe(3)
    expect(cp.criticalLinks).toEqual([dep('A', 'B'), dep('B', 'M')])
  })

  it('une tâche sans dépendance n’est critique que si elle finit le projet', () => {
    const cp = criticalPath([t('X', '2026-12-01', '2026-12-10'), t('Y', '2026-12-01', '2026-12-04')], [])
    expect([...cp.critical]).toEqual(['X'])
    expect(cp.slack.get('Y')).toBe(6)
  })

  it('ne marque pas les tâches terminées ni les phases', () => {
    const cp = criticalPath(
      [t('P', '2026-12-01', '2026-12-05', { kind: 'phase' }), t('A', '2026-12-01', '2026-12-05', { parent_id: 'P', progress: 100 })],
      [],
    )
    expect(cp.critical.size).toBe(0)
  })

  it('tient compte d’une dépendance qui part d’une phase', () => {
    // la phase P (1-5) précède D (6-10) : sa sous-tâche qui finit le 5 est critique
    const cp = criticalPath(
      [
        t('P', '2026-12-01', '2026-12-05', { kind: 'phase' }),
        t('A', '2026-12-01', '2026-12-05', { parent_id: 'P' }),
        t('B', '2026-12-01', '2026-12-02', { parent_id: 'P' }),
        t('D', '2026-12-06', '2026-12-10'),
      ],
      [dep('P', 'D')],
    )
    expect([...cp.critical].sort()).toEqual(['A', 'D'])
    expect(cp.slack.get('B')).toBe(3)
  })

  it('un écart dans la chaîne donne de la marge en amont', () => {
    const cp = criticalPath([t('A', '2026-12-01', '2026-12-02'), t('B', '2026-12-05', '2026-12-06')], [dep('A', 'B')])
    expect(cp.slack.get('A')).toBe(2)
    expect([...cp.critical]).toEqual(['B'])
    expect(cp.criticalLinks).toEqual([])
  })

  it('projet vide', () => {
    expect(criticalPath([], []).projectEnd).toBe(null)
  })
})

describe('planVariance', () => {
  it('compare aux dates prévues', () => {
    const v = planVariance([
      t('A', '2026-12-03', '2026-12-06', { planned_start: '2026-12-01', planned_end: '2026-12-04' }),
      t('B', '2026-12-01', '2026-12-02', { planned_start: '2026-12-01', planned_end: '2026-12-03' }),
      t('P', '2026-12-01', '2026-12-09', { kind: 'phase', planned_end: '2026-12-01' }),
    ])
    expect(v.endSlip.get('A')).toBe(2)
    expect(v.endSlip.get('B')).toBe(-1)
    expect(v.endSlip.has('P')).toBe(false)
    expect(v.slipped).toBe(1)
    expect(v.plannedEnd).toBe('2026-12-04')
    expect(v.currentEnd).toBe('2026-12-06')
  })
})

describe('styles', () => {
  it('place le trait prévu en % de la barre', () => {
    const task = t('A', '2026-12-03', '2026-12-06', { planned_start: '2026-12-01', planned_end: '2026-12-04' })
    const css = varianceStyles(planVariance([task]), [task])
    // barre de 4 jours, prévu 2 jours plus tôt, 4 jours
    expect(css).toContain('::after{content:"";left:-50.00%;width:100.00%}')
    expect(css).toContain('content:"+2 j"')
  })

  it('colore les tâches critiques et écrit la marge', () => {
    const tasks = [t('A', '2026-12-01', '2026-12-02'), t('B', '2026-12-01', '2026-12-05')]
    const css = criticalStyles(criticalPath(tasks, []), tasks)
    expect(css).toContain('[data-id=":B"]{opacity:1')
    expect(css).toContain('content:"3 j"')
  })

  it('formatDays', () => {
    expect(formatDays(3, true)).toBe('+3 j')
    expect(formatDays(-2, true)).toBe('−2 j')
    expect(formatDays(0)).toBe('0 j')
  })
})
