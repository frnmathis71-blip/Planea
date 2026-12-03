import { describe, expect, it } from 'vitest'
import type { Task } from '../lib/database.types'
import { diffPatch, fromGanttTask, parseLinkId, sortOrderBetween, toGanttTask } from './mapping'

const row = (extra: Partial<Task> = {}): Task => ({
  id: 'a',
  project_id: 'p',
  parent_id: null,
  kind: 'task',
  title: 'Recherche',
  start_date: '2026-12-01',
  end_date: '2026-12-03',
  progress: 40,
  assignee_id: null,
  estimated_hours: null,
  sort_order: 1000,
  planned_start: null,
  planned_end: null,
  created_by: null,
  updated_by: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...extra,
})

describe('mapping base <-> Gantt', () => {
  it('fin incluse en base -> fin exclusive dans le Gantt, et retour identique', () => {
    const g = toGanttTask(row())
    expect(g.end).toEqual(new Date(2026, 11, 4))
    expect(fromGanttTask(g)).toEqual({ title: 'Recherche', kind: 'task', start_date: '2026-12-01', end_date: '2026-12-03', progress: 40, parent_id: null, assignee_id: null })
  })

  it('jalon : début = fin', () => {
    const g = toGanttTask(row({ kind: 'milestone', end_date: '2026-12-01' }))
    expect(g.type).toBe('milestone')
    expect(fromGanttTask(g)).toMatchObject({ kind: 'milestone', start_date: '2026-12-01', end_date: '2026-12-01' })
  })

  it('phase <-> summary, parent conservé', () => {
    expect(toGanttTask(row({ kind: 'phase' })).type).toBe('summary')
    expect(fromGanttTask({ ...toGanttTask(row()), parent: 'ph' }).parent_id).toBe('ph')
  })

  it('ignore l’heure, borne l’avancement et évite une durée nulle', () => {
    const p = fromGanttTask({ text: ' X ', type: 'task', start: new Date(2026, 11, 5, 15, 30), end: new Date(2026, 11, 5, 18), progress: 140 })
    expect(p).toMatchObject({ title: 'X', start_date: '2026-12-05', end_date: '2026-12-05', progress: 100 })
  })

  it('responsable aller-retour, avancement saisi en texte', () => {
    expect(fromGanttTask(toGanttTask(row({ assignee_id: 'u1' }))).assignee_id).toBe('u1')
    expect(fromGanttTask({ ...toGanttTask(row()), progress: '35 %' as unknown as number }).progress).toBe(35)
    expect(fromGanttTask({ ...toGanttTask(row()), progress: 'abc' as unknown as number }).progress).toBe(0)
  })

  it('diffPatch ne renvoie que les champs modifiés', () => {
    expect(diffPatch(row(), { ...fromGanttTask(toGanttTask(row())), progress: 60 })).toEqual({ progress: 60 })
  })

  it('identifiants de lien et ordre fractionnaire', () => {
    expect(parseLinkId('x>y')).toEqual({ source_id: 'x', target_id: 'y' })
    expect(parseLinkId('bad')).toBeNull()
    expect(sortOrderBetween(undefined, undefined)).toBe(1000)
    expect(sortOrderBetween(1000, 2000)).toBe(1500)
    expect(sortOrderBetween(undefined, 1000)).toBe(0)
    expect(sortOrderBetween(3000, undefined)).toBe(4000)
  })
})
