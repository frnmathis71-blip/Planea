import { describe, expect, it } from 'vitest'
import { boardColumns, columnOf, progressFor, type KanbanTask } from './kanban'

let n = 0
const task = (p: Partial<KanbanTask>): KanbanTask => ({
  id: `t${++n}`,
  project_id: 'p',
  parent_id: null,
  kind: 'task',
  title: 'T',
  start_date: '2026-12-01',
  end_date: '2026-12-05',
  progress: 0,
  assignee_id: null,
  sort_order: 0,
  ...p,
})

describe('columnOf', () => {
  it('déduit la colonne de l’avancement', () => {
    expect(columnOf(0)).toBe('todo')
    expect(columnOf(1)).toBe('doing')
    expect(columnOf(99)).toBe('doing')
    expect(columnOf(100)).toBe('done')
  })
})

describe('progressFor', () => {
  it('donne l’avancement de la colonne d’arrivée', () => {
    expect(progressFor('todo', 60)).toBe(0)
    expect(progressFor('done', 20)).toBe(100)
    expect(progressFor('doing', 0)).toBe(10)
    expect(progressFor('doing', 100)).toBe(90)
    expect(progressFor('doing', 45)).toBe(45)
  })

  it('reste dans la même colonne quand on recalcule', () => {
    for (const p of [0, 30, 100]) expect(columnOf(progressFor(columnOf(p), p))).toBe(columnOf(p))
  })
})

describe('boardColumns', () => {
  it('range et trie les cartes, sans phases ni jalons', () => {
    const late = task({ start_date: '2026-12-10', end_date: '2026-12-12' })
    const early = task({ start_date: '2026-12-02', end_date: '2026-12-03' })
    const doingSoon = task({ progress: 50, end_date: '2026-12-04' })
    const doingLater = task({ progress: 20, end_date: '2026-12-08' })
    const doneOld = task({ progress: 100, end_date: '2026-11-01' })
    const doneNew = task({ progress: 100, end_date: '2026-12-01' })
    const cols = boardColumns([late, early, doingLater, doingSoon, doneOld, doneNew, task({ kind: 'phase' }), task({ kind: 'milestone' })])
    expect(cols.todo.map((t) => t.id)).toEqual([early.id, late.id])
    expect(cols.doing.map((t) => t.id)).toEqual([doingSoon.id, doingLater.id])
    expect(cols.done.map((t) => t.id)).toEqual([doneNew.id, doneOld.id])
  })

  it('applique le filtre', () => {
    const mine = task({ assignee_id: 'me' })
    expect(boardColumns([mine, task({ assignee_id: 'lea' })], (t) => t.assignee_id === 'me').todo).toEqual([mine])
  })
})
