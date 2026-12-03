// Données communes aux exports (Excel, PDF, image) : les tâches dans l'ordre du
// planning, numérotées comme un sommaire (1, 1.1, 1.2, 2…), avec le nom du
// responsable et les numéros des tâches dont elles dépendent.

import { diffDays } from '../gantt/dates'
import type { Dependency } from '../gantt/mapping'
import { sortTasks } from '../gantt/mapping'
import type { Project, ProjectRole, Task, TaskKind } from '../lib/database.types'

export type ExportMember = { userId: string; name: string; role: ProjectRole; color: string }

export type ExportInput = {
  project: Pick<Project, 'name' | 'description' | 'start_date' | 'end_date'>
  tasks: Task[]
  deps: Dependency[]
  members: ExportMember[]
  /** nombre de commentaires par tâche */
  commentCounts?: Map<string, number>
  /** date de l'export (YYYY-MM-DD), pour l'en-tête et la ligne « aujourd'hui » */
  today: string
}

export type ExportRow = {
  id: string
  number: string
  depth: number
  title: string
  kind: TaskKind
  start: string
  /** dernier jour inclus */
  end: string
  /** en jours calendaires, 0 pour un jalon */
  duration: number
  progress: number
  assignee: string
  assigneeColor: string | null
  /** numéros des tâches qui doivent finir avant celle-ci */
  predecessors: string[]
  /** identifiants des tâches qui doivent finir avant celle-ci */
  predecessorIds: string[]
  comments: number
}

/** Tâches dans l'ordre du planning (parcours de l'arbre), numérotées. */
export function exportRows(input: ExportInput): ExportRow[] {
  const { tasks, deps, members, commentCounts } = input
  const ids = new Set(tasks.map((t) => t.id))
  const children = new Map<string | null, Task[]>()
  for (const t of sortTasks(tasks)) {
    // parent disparu : la tâche remonte à la racine plutôt que de disparaître de l'export
    const parent = t.parent_id && ids.has(t.parent_id) ? t.parent_id : null
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent)!.push(t)
  }
  const memberOf = new Map(members.map((m) => [m.userId, m]))

  const ordered: { task: Task; number: string; depth: number }[] = []
  const seen = new Set<string>()
  const walk = (parent: string | null, prefix: string, depth: number) => {
    ;(children.get(parent) ?? []).forEach((t, i) => {
      if (seen.has(t.id)) return
      seen.add(t.id)
      const number = prefix ? `${prefix}.${i + 1}` : String(i + 1)
      ordered.push({ task: t, number, depth })
      walk(t.id, number, depth + 1)
    })
  }
  walk(null, '', 0)

  const numberOf = new Map(ordered.map((o) => [o.task.id, o.number]))
  const preds = new Map<string, string[]>()
  for (const d of deps) {
    if (!numberOf.has(d.source_id) || !numberOf.has(d.target_id)) continue
    if (!preds.has(d.target_id)) preds.set(d.target_id, [])
    preds.get(d.target_id)!.push(d.source_id)
  }

  // avancement d'une phase : celui de ses tâches, pondéré par leur durée
  const phaseProgress = new Map<string, number>()
  const sum = (id: string): [number, number] => {
    let done = 0
    let total = 0
    for (const c of children.get(id) ?? []) {
      if (c.kind === 'task') {
        const d = diffDays(c.start_date, c.end_date) + 1
        done += clampProgress(c.progress) * d
        total += d
      } else if (c.kind === 'phase') {
        const [a, b] = sum(c.id)
        done += a
        total += b
      }
    }
    if (total) phaseProgress.set(id, Math.round(done / total))
    return [done, total]
  }
  for (const o of ordered) if (o.task.kind === 'phase' && o.depth === 0) sum(o.task.id)

  return ordered.map(({ task: t, number, depth }) => {
    const m = t.assignee_id ? memberOf.get(t.assignee_id) : undefined
    const predecessorIds = (preds.get(t.id) ?? []).sort((a, b) => compareNumbers(numberOf.get(a)!, numberOf.get(b)!))
    const end = t.kind === 'milestone' ? t.start_date : t.end_date
    return {
      id: t.id,
      number,
      depth,
      title: t.title,
      kind: t.kind,
      start: t.start_date,
      end,
      duration: t.kind === 'milestone' ? 0 : diffDays(t.start_date, end) + 1,
      progress: t.kind === 'phase' ? (phaseProgress.get(t.id) ?? clampProgress(t.progress)) : clampProgress(t.progress),
      assignee: m?.name ?? '',
      assigneeColor: m?.color ?? null,
      predecessors: predecessorIds.map((id) => numberOf.get(id)!),
      predecessorIds,
      comments: commentCounts?.get(t.id) ?? 0,
    }
  })
}

const clampProgress = (p: number | null | undefined) => Math.max(0, Math.min(100, Math.round(p ?? 0)))

/** Compare « 1.10 » et « 1.2 » comme des numéros de sommaire, pas comme du texte. */
export function compareNumbers(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1)
    if (d) return d
  }
  return 0
}

/** Avancement global : moyenne des tâches (hors phases et jalons) pondérée par leur durée. */
export function overallProgress(rows: ExportRow[]): number | null {
  let done = 0
  let total = 0
  for (const r of rows) {
    if (r.kind !== 'task') continue
    done += r.progress * r.duration
    total += r.duration
  }
  return total ? Math.round(done / total) : null
}

/** Période couverte par le planning (ou celle du projet s'il est vide). */
export function planningSpan(input: ExportInput, rows: ExportRow[]): { start: string; end: string } | null {
  let start = ''
  let end = ''
  for (const r of rows) {
    if (!start || r.start < start) start = r.start
    if (!end || r.end > end) end = r.end
  }
  if (start) return { start, end }
  const { start_date, end_date } = input.project
  return start_date ? { start: start_date, end: end_date ?? start_date } : null
}

/** Nom de fichier : « planea-expose-d-histoire-2026-12-03.xlsx ». */
export function exportFileName(projectName: string, today: string, ext: string): string {
  const slug = projectName
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `planea-${slug || 'projet'}-${today}.${ext}`
}
