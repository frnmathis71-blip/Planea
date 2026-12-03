// Vue Kanban : les colonnes découlent de l'avancement des tâches (aucun champ en plus
// en base), le Gantt et le Kanban restent donc toujours d'accord.

import type { Task } from './database.types'

export type Column = 'todo' | 'doing' | 'done'

export const columns: { id: Column; label: string }[] = [
  { id: 'todo', label: 'À faire' },
  { id: 'doing', label: 'En cours' },
  { id: 'done', label: 'Terminé' },
]

export type KanbanTask = Pick<Task, 'id' | 'project_id' | 'parent_id' | 'kind' | 'title' | 'start_date' | 'end_date' | 'progress' | 'assignee_id' | 'sort_order'>

export function columnOf(progress: number): Column {
  if (progress >= 100) return 'done'
  if (progress <= 0) return 'todo'
  return 'doing'
}

/**
 * Avancement après déplacement d'une carte. Dans « En cours », on garde
 * l'avancement s'il y était déjà ; sinon 10 % en venant de « À faire » et
 * 90 % en revenant de « Terminé ».
 */
export function progressFor(column: Column, current: number): number {
  if (column === 'todo') return 0
  if (column === 'done') return 100
  return Math.min(90, Math.max(10, current))
}

/** Seules les vraies tâches vont sur le tableau (ni phases ni jalons). */
export const onBoard = (t: KanbanTask) => t.kind === 'task'

/**
 * Cartes de chaque colonne : « À faire » par date de début, « En cours » par
 * échéance, « Terminé » les plus récentes (date de fin) en premier.
 */
export function boardColumns<T extends KanbanTask>(tasks: Iterable<T>, filter: (t: T) => boolean = () => true): Record<Column, T[]> {
  const out: Record<Column, T[]> = { todo: [], doing: [], done: [] }
  for (const t of tasks) if (onBoard(t) && filter(t)) out[columnOf(t.progress)].push(t)
  const byStart = (a: T, b: T) => a.start_date.localeCompare(b.start_date) || a.sort_order - b.sort_order
  out.todo.sort(byStart)
  out.doing.sort((a, b) => a.end_date.localeCompare(b.end_date) || byStart(a, b))
  out.done.sort((a, b) => b.end_date.localeCompare(a.end_date) || byStart(a, b))
  return out
}
