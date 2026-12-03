// Calculs du tableau de bord multi-projets (sans dépendance à React ni à Supabase).
// Toutes les dates sont des jours calendaires ISO (YYYY-MM-DD), fin incluse.

import { addDays, diffDays } from '../gantt/dates'
import type { Task } from './database.types'

export type DashTask = Pick<Task, 'id' | 'project_id' | 'kind' | 'title' | 'start_date' | 'end_date' | 'progress' | 'assignee_id'>

export type Bucket = 'late' | 'ongoing' | 'week' | 'later'

export const bucketLabels: Record<Bucket, string> = {
  late: 'En retard',
  ongoing: 'En cours',
  week: 'Cette semaine',
  later: 'Plus tard',
}

/** Horizon des tâches à venir affichées (jours). */
export const LATER_HORIZON = 30

/**
 * Classe une tâche à faire :
 *  - en retard : la date de fin est passée et elle n'est pas terminée ;
 *  - en cours : elle a commencé et se termine aujourd'hui ou plus tard ;
 *  - cette semaine : elle commence dans les 7 prochains jours ;
 *  - plus tard : elle commence dans les 30 prochains jours.
 * Les phases, les jalons et les tâches terminées ne sont pas classés.
 */
export function bucketOf(t: DashTask, today: string): Bucket | null {
  if (t.kind !== 'task' || t.progress >= 100) return null
  if (t.end_date < today) return 'late'
  if (t.start_date <= today) return 'ongoing'
  if (t.start_date <= addDays(today, 7)) return 'week'
  if (t.start_date <= addDays(today, LATER_HORIZON)) return 'later'
  return null
}

/** Mes tâches à faire, regroupées et triées (les plus urgentes d'abord). */
export function groupMyTasks<T extends DashTask>(tasks: T[], me: string, today: string): Record<Bucket, T[]> {
  const groups: Record<Bucket, T[]> = { late: [], ongoing: [], week: [], later: [] }
  for (const t of tasks) {
    if (t.assignee_id !== me) continue
    const b = bucketOf(t, today)
    if (b) groups[b].push(t)
  }
  groups.late.sort((a, b) => a.end_date.localeCompare(b.end_date))
  groups.ongoing.sort((a, b) => a.end_date.localeCompare(b.end_date))
  groups.week.sort((a, b) => a.start_date.localeCompare(b.start_date))
  groups.later.sort((a, b) => a.start_date.localeCompare(b.start_date))
  return groups
}

/** Durée en jours, fin incluse (au moins 1). */
const duration = (t: DashTask) => Math.max(1, diffDays(t.start_date, t.end_date) + 1)

export type ProjectHealth = 'done' | 'late' | 'behind' | 'on_track' | 'empty'

export type ProjectStats = {
  /** Avancement réel, pondéré par la durée des tâches (0 à 100). */
  progress: number
  /** Avancement attendu aujourd'hui si chaque tâche avançait au rythme prévu (0 à 100). */
  expected: number
  taskCount: number
  lateCount: number
  nextMilestone: DashTask | null
  health: ProjectHealth
}

/**
 * Statistiques d'un projet à partir de ses tâches (phases ignorées : leurs dates
 * découlent de leurs tâches). Un écart de plus de 10 points entre l'avancement
 * réel et l'avancement attendu marque le projet « à la traîne ».
 */
export function projectStats(tasks: DashTask[], today: string): ProjectStats {
  const work = tasks.filter((t) => t.kind === 'task')
  let total = 0
  let done = 0
  let expected = 0
  let lateCount = 0
  for (const t of work) {
    const d = duration(t)
    total += d
    done += (d * Math.min(100, Math.max(0, t.progress))) / 100
    // part de la tâche qui devrait être faite aujourd'hui (journée en cours comprise)
    const elapsed = Math.min(d, Math.max(0, diffDays(t.start_date, today) + 1))
    expected += elapsed
    if (t.end_date < today && t.progress < 100) lateCount++
  }
  const nextMilestone =
    tasks
      .filter((t) => t.kind === 'milestone' && t.start_date >= today)
      .sort((a, b) => a.start_date.localeCompare(b.start_date))[0] ?? null

  const progress = total ? Math.round((done / total) * 100) : 0
  const expectedPct = total ? Math.round((expected / total) * 100) : 0
  const health: ProjectHealth =
    work.length === 0 ? 'empty' : progress >= 100 ? 'done' : lateCount > 0 ? 'late' : progress < expectedPct - 10 ? 'behind' : 'on_track'

  return { progress, expected: expectedPct, taskCount: work.length, lateCount, nextMilestone, health }
}

/** Jalons des `days` prochains jours, tous projets confondus, par date. */
export function upcomingMilestones<T extends DashTask>(tasks: T[], today: string, days = LATER_HORIZON): T[] {
  const limit = addDays(today, days)
  return tasks
    .filter((t) => t.kind === 'milestone' && t.start_date >= today && t.start_date <= limit)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
}

/** « aujourd'hui », « demain », « dans 3 jours », « hier », « il y a 4 jours ». */
export function relativeDay(iso: string, today: string): string {
  const n = diffDays(today, iso)
  if (n === 0) return 'aujourd’hui'
  if (n === 1) return 'demain'
  if (n === -1) return 'hier'
  return n > 0 ? `dans ${n} jours` : `il y a ${-n} jours`
}
