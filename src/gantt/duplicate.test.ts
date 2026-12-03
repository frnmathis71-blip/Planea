import { describe, expect, it } from 'vitest'
import type { Task } from '../lib/database.types'
import { duplicateTree } from './duplicate'

const row = (id: string, parent_id: string | null, sort_order: number, extra: Partial<Task> = {}): Task => ({
  id, parent_id, sort_order, project_id: 'p', kind: 'task', title: id.toUpperCase(), start_date: '2026-12-01', end_date: '2026-12-02',
  progress: 50, assignee_id: 'u1', estimated_hours: null, planned_start: null, planned_end: null, created_by: null, updated_by: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...extra,
})

describe('duplicateTree', () => {
  const rows = [
    row('ph', null, 1000, { kind: 'phase' }),
    row('b', 'ph', 2000),
    row('a', 'ph', 1000),
    row('sub', 'a', 1000),
    row('other', null, 2000),
  ]
  const deps = [
    { source_id: 'a', target_id: 'b' },
    { source_id: 'b', target_id: 'other' }, // sort de la phase : pas copiée
  ]
  let n = 0
  const plan = duplicateTree(rows, deps, 'ph', () => `n${++n}`)!

  it('copie la phase et ses descendants, parents d’abord, dans l’ordre', () => {
    expect(plan.tasks.map((t) => [t.source_id, t.id, t.parent_id])).toEqual([
      ['ph', 'n1', null],
      ['a', 'n2', 'n1'],
      ['sub', 'n3', 'n2'],
      ['b', 'n4', 'n1'],
    ])
  })
  it('renomme la racine, remet l’avancement à zéro, garde le responsable', () => {
    expect(plan.tasks[0].title).toBe('PH (copie)')
    expect(plan.tasks[1].title).toBe('A')
    expect(plan.tasks.every((t) => t.progress === 0 && t.assignee_id === 'u1')).toBe(true)
  })
  it('ne recopie que les dépendances internes', () => expect(plan.deps).toEqual([{ source_id: 'n2', target_id: 'n4' }]))
  it('tâche inconnue -> null', () => expect(duplicateTree(rows, deps, 'zzz', () => 'x')).toBeNull())
})
