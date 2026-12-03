// Planification : décalage automatique des tâches qui dépendent d'une tâche
// déplacée (dépendance « fin → début »), et contrôle des dépendances.

import type { TaskKind } from '../lib/database.types'
import { addDays, diffDays } from './dates'
import type { Dependency } from './mapping'

export type SchedTask = {
  id: string
  kind: TaskKind
  start_date: string
  end_date: string
  parent_id: string | null
}

export type Shift = { start_date: string; end_date: string }

/** Première date possible pour le successeur d'une dépendance fin → début. */
export function earliestStart(pred: SchedTask, succ: SchedTask): string {
  // un jalon peut tomber le jour même où la tâche se termine, et une tâche
  // peut démarrer le jour d'un jalon ; sinon on commence le lendemain.
  if (pred.kind === 'milestone' || succ.kind === 'milestone') return pred.end_date
  return addDays(pred.end_date, 1)
}

function descendants(tasks: Map<string, SchedTask>, id: string): SchedTask[] {
  const out: SchedTask[] = []
  const walk = (parent: string) => {
    for (const t of tasks.values()) {
      if (t.parent_id === parent) {
        out.push(t)
        walk(t.id)
      }
    }
  }
  walk(id)
  return out
}

/**
 * Repousse les successeurs des tâches `changedIds` (et leurs propres successeurs)
 * pour qu'aucune dépendance ne soit violée. Les tâches ne sont jamais avancées,
 * seulement repoussées, en conservant leur durée. Une phase repoussée entraîne
 * ses sous-tâches. Renvoie uniquement les tâches à modifier.
 */
export function shiftSuccessors(
  input: SchedTask[],
  deps: Dependency[],
  changedIds: string[],
): Map<string, Shift> {
  const tasks = new Map(input.map((t) => [t.id, { ...t }]))
  const shifts = new Map<string, Shift>()
  const queue = [...changedIds]
  let guard = (deps.length + 1) * (tasks.size + 1) * 2

  const move = (t: SchedTask, delta: number) => {
    t.start_date = addDays(t.start_date, delta)
    t.end_date = addDays(t.end_date, delta)
    shifts.set(t.id, { start_date: t.start_date, end_date: t.end_date })
  }

  while (queue.length && guard-- > 0) {
    const id = queue.shift()!
    const pred = tasks.get(id)
    if (!pred) continue
    for (const dep of deps) {
      if (dep.source_id !== id) continue
      const succ = tasks.get(dep.target_id)
      if (!succ) continue
      const delta = diffDays(succ.start_date, earliestStart(pred, succ))
      if (delta <= 0) continue
      move(succ, delta)
      queue.push(succ.id)
      if (succ.kind === 'phase') {
        for (const child of descendants(tasks, succ.id)) {
          move(child, delta)
          queue.push(child.id)
        }
      }
    }
  }
  return shifts
}

export type LinkCheck = { ok: true } | { ok: false; reason: string }

/** Vérifie qu'une nouvelle dépendance source → cible est acceptable. */
export function checkDependency(
  tasks: SchedTask[],
  deps: Dependency[],
  source: string,
  target: string,
): LinkCheck {
  if (source === target) return { ok: false, reason: 'Une tâche ne peut pas dépendre d’elle-même.' }
  if (deps.some((d) => d.source_id === source && d.target_id === target)) {
    return { ok: false, reason: 'Cette dépendance existe déjà.' }
  }
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const isAncestor = (anc: string, id: string) => {
    let cur = byId.get(id)?.parent_id
    while (cur) {
      if (cur === anc) return true
      cur = byId.get(cur)?.parent_id ?? null
    }
    return false
  }
  if (isAncestor(source, target) || isAncestor(target, source)) {
    return { ok: false, reason: 'Une phase ne peut pas dépendre de ses propres tâches.' }
  }
  // cycle : la cible mène-t-elle déjà à la source ?
  const seen = new Set<string>()
  const stack = [target]
  while (stack.length) {
    const cur = stack.pop()!
    if (cur === source) return { ok: false, reason: 'Cette dépendance créerait une boucle.' }
    if (seen.has(cur)) continue
    seen.add(cur)
    for (const d of deps) if (d.source_id === cur) stack.push(d.target_id)
  }
  return { ok: true }
}
