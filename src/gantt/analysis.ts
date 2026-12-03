// Analyse du planning : chemin critique et prévu / réalisé.
// L'affichage passe par des règles CSS ciblant les attributs data-id de SVAR
// (comme les indicateurs de présence) : rien à reconstruire dans le Gantt.

import type { Task } from '../lib/database.types'
import { addDays, diffDays } from './dates'
import type { Dependency } from './mapping'
import { cssString } from './peerStyles'

export type AnalysisTask = Pick<Task, 'id' | 'kind' | 'title' | 'start_date' | 'end_date' | 'progress' | 'parent_id' | 'planned_start' | 'planned_end'>

const duration = (t: AnalysisTask) => (t.kind === 'milestone' ? 0 : diffDays(t.start_date, t.end_date) + 1)
/** Écart minimal entre la fin d'un prédécesseur et le début de son successeur (voir earliestStart). */
const lag = (pred: AnalysisTask, succ: AnalysisTask) => (pred.kind === 'milestone' || succ.kind === 'milestone' ? 0 : 1)

export type CriticalPath = {
  /** dernier jour du projet (fin de la tâche ou du jalon le plus tardif) */
  projectEnd: string | null
  /** marge totale en jours : de combien la tâche peut glisser sans repousser la fin du projet */
  slack: Map<string, number>
  /** tâches et jalons non terminés sans marge */
  critical: Set<string>
  /** dépendances qui « tiennent » le chemin critique (le successeur démarre au plus tôt) */
  criticalLinks: Dependency[]
}

/**
 * Chemin critique par la méthode des dates au plus tard, à partir des dates
 * actuelles du planning : on remonte depuis la fin du projet en suivant les
 * dépendances fin → début et l'appartenance aux phases (une tâche doit finir
 * avant la date au plus tard de sa phase).
 */
export function criticalPath(tasks: AnalysisTask[], deps: Dependency[]): CriticalPath {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const work = tasks.filter((t) => t.kind !== 'phase')
  const projectEnd = work.reduce<string | null>((max, t) => (!max || t.end_date > max ? t.end_date : max), null)
  const empty: CriticalPath = { projectEnd, slack: new Map(), critical: new Set(), criticalLinks: [] }
  if (!projectEnd) return empty

  const successors = new Map<string, AnalysisTask[]>()
  for (const d of deps) {
    const s = byId.get(d.target_id)
    if (s && byId.has(d.source_id)) successors.set(d.source_id, [...(successors.get(d.source_id) ?? []), s])
  }

  const lateFinish = new Map<string, string>()
  const visiting = new Set<string>()
  const lf = (t: AnalysisTask): string => {
    const known = lateFinish.get(t.id)
    if (known) return known
    // boucle (normalement impossible, refusée à la création) : on s'arrête à la fin du projet
    if (visiting.has(t.id)) return projectEnd
    visiting.add(t.id)
    let best = projectEnd
    const parent = t.parent_id ? byId.get(t.parent_id) : undefined
    if (parent) {
      const p = lf(parent)
      if (p < best) best = p
    }
    for (const s of successors.get(t.id) ?? []) {
      const lateStart = addDays(lf(s), -Math.max(0, duration(s) - 1))
      const limit = addDays(lateStart, -lag(t, s))
      if (limit < best) best = limit
    }
    visiting.delete(t.id)
    lateFinish.set(t.id, best)
    return best
  }

  const slack = new Map<string, number>()
  const critical = new Set<string>()
  for (const t of tasks) {
    const s = diffDays(t.end_date, lf(t))
    slack.set(t.id, s)
    if (t.kind !== 'phase' && s <= 0 && t.progress < 100) critical.add(t.id)
  }
  const criticalLinks = deps.filter((d) => {
    const a = byId.get(d.source_id)
    const b = byId.get(d.target_id)
    return !!a && !!b && critical.has(a.id) && critical.has(b.id) && b.start_date <= addDays(a.end_date, lag(a, b))
  })
  return { projectEnd, slack, critical, criticalLinks }
}

export type Variance = {
  /** écart de fin en jours : positif = en retard sur le prévu, négatif = en avance */
  endSlip: Map<string, number>
  plannedEnd: string | null
  currentEnd: string | null
  /** nombre de tâches qui finissent plus tard que prévu */
  slipped: number
}

/** Comparaison avec les dates prévues d'origine (enregistrées à la création de chaque tâche). */
export function planVariance(tasks: AnalysisTask[]): Variance {
  const endSlip = new Map<string, number>()
  let plannedEnd: string | null = null
  let currentEnd: string | null = null
  let slipped = 0
  for (const t of tasks) {
    if (t.kind === 'phase') continue
    if (!currentEnd || t.end_date > currentEnd) currentEnd = t.end_date
    if (!t.planned_end) continue
    if (!plannedEnd || t.planned_end > plannedEnd) plannedEnd = t.planned_end
    const slip = diffDays(t.planned_end, t.end_date)
    endSlip.set(t.id, slip)
    if (slip > 0) slipped++
  }
  return { endSlip, plannedEnd, currentEnd, slipped }
}

export function formatDays(n: number, signed = false): string {
  const sign = signed ? (n > 0 ? '+' : n < 0 ? '−' : '') : ''
  return `${sign}${Math.abs(n)} j`
}

const RED = '#dc2626'
const RED_DARK = '#991b1b'

/** Règles CSS : barres et liens critiques en rouge, colonne « Marge ». */
export function criticalStyles(cp: CriticalPath, tasks: AnalysisTask[]): string {
  const rules: string[] = []
  const bar = (id: string) => `.planea-gantt .wx-bar[data-id=":${cssString(id)}"]`
  const cell = (id: string, col: string) => `.planea-gantt .wx-row[data-id=":${cssString(id)}"] .wx-cell[data-col-id=":${col}"]::after`
  for (const id of cp.critical) {
    rules.push(`${bar(id)}{opacity:1;--wx-gantt-task-color:${RED};--wx-gantt-task-fill-color:${RED_DARK};--wx-gantt-milestone-color:${RED};--wx-gantt-task-border:1px solid ${RED_DARK}}`)
  }
  for (const d of cp.criticalLinks) {
    rules.push(`.planea-gantt .wx-line[data-link-id=":${cssString(`${d.source_id}>${d.target_id}`)}"]>.wx-line-draw{stroke:${RED};stroke-width:2.5}`)
  }
  for (const t of tasks) {
    if (t.kind === 'phase') continue
    const s = cp.slack.get(t.id)
    if (s === undefined) continue
    const text = t.progress >= 100 ? 'finie' : formatDays(Math.max(0, s))
    const color = t.progress < 100 && s <= 0 ? `;color:${RED};font-weight:600` : ''
    rules.push(`${cell(t.id, 'slack')}{content:"${cssString(text)}"${color}}`)
  }
  return rules.join('\n')
}

/**
 * Règles CSS du prévu / réalisé : sous chaque barre déplacée, un trait gris aux
 * dates prévues (positionné en % de la barre, donc juste à tous les zooms), et
 * la colonne « Écart ».
 */
export function varianceStyles(v: Variance, tasks: AnalysisTask[]): string {
  const rules: string[] = []
  for (const t of tasks) {
    const slip = v.endSlip.get(t.id)
    if (slip === undefined || !t.planned_start || !t.planned_end) continue
    const id = cssString(t.id)
    const color = slip > 0 ? `;color:${RED};font-weight:600` : slip < 0 ? ';color:#059669;font-weight:600' : ''
    rules.push(`.planea-gantt .wx-row[data-id=":${id}"] .wx-cell[data-col-id=":slip"]::after{content:"${slip === 0 ? '=' : formatDays(slip, true)}"${color}}`)
    if (t.kind !== 'task' || (t.planned_start === t.start_date && t.planned_end === t.end_date)) continue
    const d = duration(t)
    const left = (diffDays(t.start_date, t.planned_start) / d) * 100
    const width = ((diffDays(t.planned_start, t.planned_end) + 1) / d) * 100
    rules.push(`.planea-gantt .wx-bar.wx-task[data-id=":${id}"]::after{content:"";left:${left.toFixed(2)}%;width:${width.toFixed(2)}%}`)
    if (slip > 0) rules.push(`.planea-gantt .wx-bar.wx-task[data-id=":${id}"]{--wx-gantt-task-color:#f59e0b;--wx-gantt-task-fill-color:#b45309}`)
  }
  return rules.join('\n')
}
