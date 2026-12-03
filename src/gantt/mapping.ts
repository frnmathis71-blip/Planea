// Conversion entre les lignes de la base (dates de fin INCLUSES, au format YYYY-MM-DD)
// et les objets de SVAR Gantt (Date JavaScript, fin EXCLUSIVE à minuit le lendemain).

import type { ILink, ITask } from '@svar-ui/react-gantt'
import type { Task, TaskKind } from '../lib/database.types'
import { addDays, formatDay, parseDay, startOfDay } from './dates'

export type Dependency = { source_id: string; target_id: string }

/** Champs d'une tâche que le Gantt peut modifier. */
export type TaskPatch = Pick<Task, 'title' | 'kind' | 'start_date' | 'end_date' | 'progress' | 'parent_id' | 'assignee_id'>

const toSvarType: Record<TaskKind, string> = { task: 'task', phase: 'summary', milestone: 'milestone' }

export function fromSvarType(type: string | undefined): TaskKind {
  if (type === 'summary') return 'phase'
  if (type === 'milestone') return 'milestone'
  return 'task'
}

/** Trie les tâches dans l'ordre d'affichage (ordre manuel, puis date de création). */
export function sortTasks(rows: Task[]): Task[] {
  return [...rows].sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at))
}

export function toGanttTask(row: Task): ITask {
  const start = parseDay(row.start_date)
  return {
    id: row.id,
    text: row.title,
    type: toSvarType[row.kind],
    start,
    end: row.kind === 'milestone' ? start : parseDay(addDays(row.end_date, 1)),
    progress: row.progress,
    parent: row.parent_id ?? 0,
    assignee: row.assignee_id ?? '',
    open: true,
  }
}

export function toGanttTasks(rows: Task[]): ITask[] {
  return sortTasks(rows).map(toGanttTask)
}

export function linkId(sourceId: string, targetId: string): string {
  return `${sourceId}>${targetId}`
}

export function parseLinkId(id: string | number): Dependency | null {
  const [source_id, target_id] = String(id).split('>')
  return source_id && target_id ? { source_id, target_id } : null
}

export function toGanttLinks(deps: Dependency[]): ILink[] {
  return deps.map((d) => ({ id: linkId(d.source_id, d.target_id), source: d.source_id, target: d.target_id, type: 'e2s' }))
}

/** Convertit une tâche SVAR en champs de la base. */
export function fromGanttTask(t: ITask): TaskPatch {
  const kind = fromSvarType(t.type)
  const start = formatDay(startOfDay(t.start ?? new Date()))
  let end = start
  if (kind !== 'milestone' && t.end) {
    // fin exclusive -> dernier jour inclus ; une durée nulle devient une tâche d'un jour
    const lastDay = addDays(formatDay(startOfDay(t.end)), -1)
    end = lastDay < start ? start : lastDay
  }
  const parent = t.parent
  return {
    title: (t.text ?? '').trim() || 'Sans titre',
    kind,
    start_date: start,
    end_date: end,
    // l'avancement peut arriver sous forme de texte depuis le tableau éditable
    progress: Math.max(0, Math.min(100, Math.round(Number.parseFloat(String(t.progress ?? 0)) || 0))),
    parent_id: parent === undefined || parent === null || parent === 0 || parent === '0' ? null : String(parent),
    assignee_id: typeof t.assignee === 'string' && t.assignee ? t.assignee : null,
  }
}

/** Champs réellement modifiés (comparaison avec la ligne connue). */
export function diffPatch(row: Task, patch: TaskPatch): Partial<TaskPatch> {
  const out: Partial<TaskPatch> = {}
  for (const key of Object.keys(patch) as (keyof TaskPatch)[]) {
    if (row[key] !== patch[key]) (out as Record<string, unknown>)[key] = patch[key]
  }
  return out
}

/** Position d'insertion entre deux voisins (ordre fractionnaire, pas de renumérotation). */
export function sortOrderBetween(prev: number | undefined, next: number | undefined): number {
  if (prev === undefined && next === undefined) return 1000
  if (prev === undefined) return next! - 1000
  if (next === undefined) return prev + 1000
  return (prev + next) / 2
}
