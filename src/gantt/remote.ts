// Application des changements faits par les autres membres (temps réel).
// Fonctions pures : elles décident QUOI faire, ProjectGantt l'applique dans SVAR.

import type { Task } from '../lib/database.types'
import { sortTasks, type Dependency } from './mapping'

/** Champs qui changent l'affichage d'une tâche (hors position dans l'arbre). */
const displayFields = ['title', 'kind', 'start_date', 'end_date', 'progress', 'assignee_id'] as const

export type TaskDiff = {
  /** rien n'a changé : écho de sa propre modification, ou doublon */
  same: boolean
  /** nom, dates, avancement, responsable ou type modifiés */
  display: boolean
  /** parent ou ordre modifiés : la ligne doit être déplacée */
  position: boolean
}

export function diffTask(prev: Task, next: Task): TaskDiff {
  const display = displayFields.some((f) => (prev[f] ?? null) !== (next[f] ?? null))
  const position = (prev.parent_id ?? null) !== (next.parent_id ?? null) || prev.sort_order !== next.sort_order
  return { same: !display && !position, display, position }
}

export type Placement = { target?: string; mode?: 'before' | 'after' | 'child' }

/**
 * Où placer `task` dans l'arbre de SVAR, d'après l'ordre de ses frères.
 * `rows` contient déjà la tâche ; `shown` dit si une tâche est déjà dans le Gantt.
 */
export function placementOf(rows: Iterable<Task>, task: Task, shown: (id: string) => boolean): Placement | null {
  const parent = task.parent_id ?? null
  if (parent && !shown(parent)) return null // parent inconnu : il faudra tout recharger
  const siblings = sortTasks([...rows].filter((r) => (r.parent_id ?? null) === parent && (r.id === task.id || shown(r.id))))
  const i = siblings.findIndex((r) => r.id === task.id)
  const next = siblings[i + 1]
  if (next) return { target: next.id, mode: 'before' }
  const prev = siblings[i - 1]
  if (prev) return { target: prev.id, mode: 'after' }
  if (parent) return { target: parent, mode: 'child' }
  return {}
}

/** La tâche et toutes ses sous-tâches. */
export function subtreeOf(rows: Iterable<Task>, rootId: string): Set<string> {
  const list = [...rows]
  const ids = new Set([rootId])
  let grew = true
  while (grew) {
    grew = false
    for (const r of list) {
      if (r.parent_id && ids.has(r.parent_id) && !ids.has(r.id)) {
        ids.add(r.id)
        grew = true
      }
    }
  }
  return ids
}

export type Resync = {
  /** tâches nouvelles ou modifiées, parents avant enfants */
  upserts: Task[]
  /** tâches disparues (racines seulement : les sous-tâches partent avec) */
  deletes: string[]
  addDeps: Dependency[]
  removeDeps: Dependency[]
}

/**
 * Écart entre ce qu'affiche le navigateur et la base (après une coupure réseau,
 * ou à l'ouverture du canal temps réel).
 */
export function resyncPlan(local: Map<string, Task>, remote: Task[], localDeps: Dependency[], remoteDeps: Dependency[]): Resync {
  const remoteById = new Map(remote.map((t) => [t.id, t]))

  // parents d'abord : une sous-tâche ne peut être ajoutée qu'une fois sa phase présente
  const ordered: Task[] = []
  const seen = new Set<string>()
  const visit = (t: Task) => {
    if (seen.has(t.id)) return
    seen.add(t.id)
    const parent = t.parent_id ? remoteById.get(t.parent_id) : undefined
    if (parent) visit(parent)
    ordered.push(t)
  }
  sortTasks(remote).forEach(visit)

  const upserts = ordered.filter((t) => {
    const prev = local.get(t.id)
    return !prev || !diffTask(prev, t).same
  })

  const gone = [...local.keys()].filter((id) => !remoteById.has(id))
  const goneSet = new Set(gone)
  // on ne garde que les racines : supprimer une phase emporte ses tâches
  const deletes = gone.filter((id) => {
    const parent = local.get(id)?.parent_id
    return !parent || !goneSet.has(parent)
  })

  const key = (d: Dependency) => `${d.source_id}>${d.target_id}`
  const localKeys = new Set(localDeps.map(key))
  const remoteKeys = new Set(remoteDeps.map(key))
  return {
    upserts,
    deletes,
    addDeps: remoteDeps.filter((d) => !localKeys.has(key(d))),
    removeDeps: localDeps.filter((d) => !remoteKeys.has(key(d))),
  }
}
