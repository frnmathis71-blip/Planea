// Duplication d'une tâche ou d'une phase entière (avec ses sous-tâches et les
// dépendances internes à la phase).

import type { Task } from '../lib/database.types'
import type { Dependency } from './mapping'
import { sortTasks } from './mapping'

export type CopyPlan = {
  /** Lignes à créer, parents avant enfants ; la première est la racine. */
  tasks: (Task & { source_id: string })[]
  deps: Dependency[]
}

export function duplicateTree(rows: Task[], deps: Dependency[], rootId: string, newId: () => string): CopyPlan | null {
  const root = rows.find((r) => r.id === rootId)
  if (!root) return null
  const ids = new Map<string, string>()
  const out: CopyPlan['tasks'] = []

  const visit = (row: Task, parent: string | null) => {
    const id = newId()
    ids.set(row.id, id)
    out.push({
      ...row,
      id,
      source_id: row.id,
      parent_id: parent,
      title: row.id === rootId ? `${row.title} (copie)` : row.title,
      progress: 0,
    })
    for (const child of sortTasks(rows.filter((r) => r.parent_id === row.id))) visit(child, id)
  }
  visit(root, root.parent_id)

  const copiedDeps = deps
    .filter((d) => ids.has(d.source_id) && ids.has(d.target_id))
    .map((d) => ({ source_id: ids.get(d.source_id)!, target_id: ids.get(d.target_id)! }))
  return { tasks: out, deps: copiedDeps }
}
