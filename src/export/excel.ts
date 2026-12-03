// Export Excel (SheetJS) : généré dans le navigateur, sans serveur.
// Les dates sont de vraies dates Excel (triables, utilisables dans des formules).

import * as XLSX from 'xlsx'
import { roleLabels } from '../lib/format'
import { exportFileName, exportRows, overallProgress, planningSpan, type ExportInput } from './model'

export type ExportComment = { task_id: string; author: string; created_at: string; body: string }

const kindLabels = { task: 'Tâche', phase: 'Phase', milestone: 'Jalon' } as const
const DATE = 'dd/mm/yyyy'
const DATETIME = 'dd/mm/yyyy hh:mm'

/** « 2026-12-03 » -> numéro de série Excel, sans décalage de fuseau horaire. */
export function excelDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000 + 25_569
}

/** Horodatage -> numéro de série Excel, à l'heure locale de la personne qui exporte. */
function excelDateTime(iso: string): number {
  const t = new Date(iso)
  return (t.getTime() - t.getTimezoneOffset() * 60_000) / 86_400_000 + 25_569
}

type Cell = string | number | { v: number; z: string } | null

function sheet(rows: Cell[][], widths: number[]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows.map((r) => r.map((c) => (c && typeof c === 'object' ? null : c))))
  rows.forEach((r, ri) =>
    r.forEach((c, ci) => {
      if (c && typeof c === 'object') ws[XLSX.utils.encode_cell({ r: ri, c: ci })] = { t: 'n', v: c.v, z: c.z }
    }),
  )
  ws['!cols'] = widths.map((wch) => ({ wch }))
  return ws
}

export function buildWorkbook(input: ExportInput, comments: ExportComment[] = []): XLSX.WorkBook {
  const rows = exportRows(input)
  const wb = XLSX.utils.book_new()

  // ------------------------------------------------------------ Planning
  const header = ['N°', 'Tâche', 'Type', 'Début', 'Fin', 'Durée (j)', 'Responsable', 'Avancement', 'Prédécesseurs', 'Commentaires']
  const planning: Cell[][] = [
    header,
    ...rows.map((r) => [
      r.number,
      '    '.repeat(r.depth) + r.title,
      kindLabels[r.kind],
      { v: excelDay(r.start), z: DATE },
      { v: excelDay(r.end), z: DATE },
      r.duration,
      r.assignee,
      r.kind === 'milestone' ? '' : { v: r.progress / 100, z: '0%' },
      r.predecessors.join(', '),
      r.comments,
    ]),
  ]
  const ws = sheet(planning, [7, Math.min(60, Math.max(24, ...rows.map((r) => r.title.length + 4 * r.depth + 2))), 9, 12, 12, 10, 18, 12, 14, 13])
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(1, rows.length), c: header.length - 1 } }) }
  XLSX.utils.book_append_sheet(wb, ws, 'Planning')

  // ------------------------------------------------------------ Projet
  const span = planningSpan(input, rows)
  const progress = overallProgress(rows)
  const info: Cell[][] = [
    ['Projet', input.project.name],
    ['Description', input.project.description || ''],
    ['Début', span ? { v: excelDay(span.start), z: DATE } : ''],
    ['Fin', span ? { v: excelDay(span.end), z: DATE } : ''],
    ['Avancement global', progress == null ? '' : { v: progress / 100, z: '0%' }],
    ['Tâches', rows.filter((r) => r.kind === 'task').length],
    ['Jalons', rows.filter((r) => r.kind === 'milestone').length],
    ['Exporté le', { v: excelDay(input.today), z: DATE }],
    [],
    ['Membre', 'Rôle'],
    ...input.members.map((m) => [m.name, roleLabels[m.role]]),
  ]
  XLSX.utils.book_append_sheet(wb, sheet(info, [20, 50]), 'Projet')

  // ------------------------------------------------------------ Commentaires
  if (comments.length) {
    const byId = new Map(rows.map((r) => [r.id, r]))
    const list: Cell[][] = [
      ['N°', 'Tâche', 'Auteur', 'Date', 'Commentaire'],
      ...comments
        .filter((c) => byId.has(c.task_id))
        .map((c) => {
          const r = byId.get(c.task_id)!
          return [r.number, r.title, c.author, { v: excelDateTime(c.created_at), z: DATETIME }, c.body]
        }),
    ]
    XLSX.utils.book_append_sheet(wb, sheet(list, [7, 30, 16, 17, 80]), 'Commentaires')
  }

  wb.Props = { Title: input.project.name, Author: 'Planea', CreatedDate: new Date() }
  return wb
}

/** Construit le classeur et le fait télécharger. */
export function downloadExcel(input: ExportInput, comments: ExportComment[] = []) {
  XLSX.writeFile(buildWorkbook(input, comments), exportFileName(input.project.name, input.today, 'xlsx'), { compression: true })
}
