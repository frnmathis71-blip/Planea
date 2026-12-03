// Mise en page du Gantt imprimable (PDF, image PNG).
// Ce module ne dessine rien : il calcule une liste de formes (en millimètres)
// que pdf.ts et png.ts rejouent, chacun avec son moteur de dessin.

import { addDays, diffDays, parseDay } from '../gantt/dates'
import { formatDate } from '../lib/format'
import type { ExportRow } from './model'

export type Align = 'left' | 'center' | 'right'
export type Op =
  | { t: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; lw?: number; r?: number }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; lw: number; dash?: number[] }
  | { t: 'poly'; pts: [number, number][]; fill?: string; stroke?: string; lw?: number }
  | { t: 'text'; x: number; y: number; s: string; size: number; color: string; bold?: boolean; align?: Align }

export type Page = { ops: Op[] }
/** Largeur d'un texte en mm, pour une taille en points. */
export type Measure = (s: string, sizePt: number, bold: boolean) => number
export type Scale = 'day' | 'week' | 'month'

export type ChartOptions = {
  title: string
  /** sous-titre (période, avancement, date d'export) */
  subtitle: string
  today: string
  /** dimensions de la page en mm ; sans hauteur, une seule page aussi haute que nécessaire */
  width: number
  height?: number
  measure: Measure
}

export const colors = {
  text: '#0f172a',
  muted: '#64748b',
  grid: '#e2e8f0',
  gridStrong: '#cbd5e1',
  weekend: '#f1f5f9',
  headerBg: '#f8fafc',
  bar: '#c7d2fe',
  barDone: '#4f46e5',
  phase: '#334155',
  milestone: '#c026d3',
  link: '#94a3b8',
  today: '#ef4444',
}

const MARGIN = 10
const HEADER = 20
const FOOTER = 8
const SCALE_ROW = 5
const ROW = 6
const FONT = 7
const TABLE_COLS = [
  { key: 'number', label: 'N°', w: 9, align: 'left' },
  { key: 'title', label: 'Tâche', w: 58, align: 'left' },
  { key: 'start', label: 'Début', w: 15, align: 'center' },
  { key: 'end', label: 'Fin', w: 15, align: 'center' },
  { key: 'assignee', label: 'Responsable', w: 22, align: 'left' },
  { key: 'progress', label: '%', w: 10, align: 'right' },
] as const
const TABLE_W = TABLE_COLS.reduce((s, c) => s + c.w, 0)

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const MONTHS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

const ymd = (iso: string) => iso.split('-').map(Number) as [number, number, number]
const weekday = (iso: string) => parseDay(iso).getDay() // 0 = dimanche
const shortDay = (iso: string) => {
  const [y, m, d] = ymd(iso)
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${String(y).slice(2)}`
}

/** Échelle et bornes de la frise selon la place disponible. */
export function pickScale(start: string, end: string, chartWidth: number): { scale: Scale; from: string; to: string } {
  const days = diffDays(start, end) + 1
  const perDay = chartWidth / (days + 2)
  if (perDay >= 4.5) return { scale: 'day', from: addDays(start, -1), to: addDays(end, 1) }
  if (perDay >= 0.9) {
    // semaines entières, du lundi au dimanche
    const from = addDays(start, -((weekday(start) + 6) % 7))
    const to = addDays(end, (7 - weekday(end)) % 7)
    return { scale: 'week', from, to }
  }
  const [ys, ms] = ymd(start)
  const [ye, me] = ymd(end)
  const from = `${ys}-${String(ms).padStart(2, '0')}-01`
  const last = new Date(ye, me, 0).getDate()
  return { scale: 'month', from, to: `${ye}-${String(me).padStart(2, '0')}-${last}` }
}

/** Coupe un texte trop long avec « … ». */
export function fit(s: string, maxW: number, size: number, bold: boolean, measure: Measure): string {
  if (measure(s, size, bold) <= maxW) return s
  let lo = 0
  let hi = s.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (measure(s.slice(0, mid).trimEnd() + '…', size, bold) <= maxW) lo = mid
    else hi = mid - 1
  }
  return lo ? s.slice(0, lo).trimEnd() + '…' : ''
}

export function layoutChart(rows: ExportRow[], span: { start: string; end: string }, o: ChartOptions): { width: number; height: number; pages: Page[]; scale: Scale } {
  const chartX = MARGIN + TABLE_W
  const chartW = o.width - MARGIN - chartX
  const { scale, from, to } = pickScale(span.start, span.end, chartW)
  const totalDays = diffDays(from, to) + 1
  const perDay = chartW / totalDays
  const xOf = (iso: string) => chartX + diffDays(from, iso) * perDay

  const top = MARGIN + HEADER
  const bodyTop = top + SCALE_ROW * 2
  const perPage = o.height ? Math.max(1, Math.floor((o.height - bodyTop - MARGIN - FOOTER) / ROW)) : Math.max(1, rows.length)
  const pageCount = Math.max(1, Math.ceil(rows.length / perPage))
  const height = o.height ?? bodyTop + Math.max(1, rows.length) * ROW + FOOTER + MARGIN
  const rowIndex = new Map(rows.map((r, i) => [r.id, i]))

  const pages: Page[] = []
  for (let p = 0; p < pageCount; p++) {
    const ops: Op[] = []
    const pageRows = rows.slice(p * perPage, (p + 1) * perPage)
    const bodyH = Math.max(1, pageRows.length) * ROW
    const bottom = bodyTop + bodyH
    const yOf = (i: number) => bodyTop + (i - p * perPage) * ROW

    // ---------------------------------------------------------- en-tête
    ops.push({ t: 'text', x: MARGIN, y: MARGIN + 4, s: o.title, size: 15, color: colors.text, bold: true })
    ops.push({ t: 'text', x: MARGIN, y: MARGIN + 11, s: o.subtitle, size: 8.5, color: colors.muted })

    // ---------------------------------------------------------- fond de la frise
    ops.push({ t: 'rect', x: MARGIN, y: top, w: o.width - 2 * MARGIN, h: SCALE_ROW * 2, fill: colors.headerBg })
    if (scale === 'day') {
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const wd = weekday(d)
        if (wd === 0 || wd === 6) ops.push({ t: 'rect', x: xOf(d), y: top + SCALE_ROW, w: perDay, h: bottom - top - SCALE_ROW, fill: colors.weekend })
      }
    }

    // ---------------------------------------------------------- graduations
    const cellLabel = (x0: number, x1: number, y: number, s: string, bold = false) => {
      const w = x1 - x0
      const label = fit(s, w - 1, FONT - 0.5, bold, o.measure)
      if (label) ops.push({ t: 'text', x: (x0 + x1) / 2, y, s: label, size: FONT - 0.5, color: colors.muted, align: 'center', bold })
    }
    const yTop = top + SCALE_ROW / 2
    const yBottom = top + SCALE_ROW * 1.5
    if (scale === 'month') {
      // en haut les années, en bas les mois
      for (let d = from; d <= to; ) {
        const [y, m] = ymd(d)
        const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
        const x0 = xOf(d)
        const x1 = xOf(next > to ? addDays(to, 1) : next)
        cellLabel(x0, x1, yBottom, MONTHS[m - 1])
        ops.push({ t: 'line', x1: x0, y1: top + SCALE_ROW, x2: x0, y2: bottom, color: colors.grid, lw: 0.2 })
        d = next
      }
      for (let d = from; d <= to; ) {
        const [y] = ymd(d)
        const next = `${y + 1}-01-01`
        const x0 = xOf(d)
        const x1 = xOf(next > to ? addDays(to, 1) : next)
        cellLabel(x0, x1, yTop, String(y), true)
        ops.push({ t: 'line', x1: x0, y1: top, x2: x0, y2: bottom, color: colors.gridStrong, lw: 0.25 })
        d = next
      }
    } else {
      // en haut les mois, en bas les jours ou les lundis
      for (let d = from; d <= to; ) {
        const [y, m] = ymd(d)
        const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
        const x0 = xOf(d)
        const x1 = xOf(next > to ? addDays(to, 1) : next)
        const long = `${MONTHS_LONG[m - 1]} ${y}`
        cellLabel(x0, x1, yTop, o.measure(long, FONT - 0.5, true) < x1 - x0 - 1 ? long : MONTHS[m - 1], true)
        ops.push({ t: 'line', x1: x0, y1: top, x2: x0, y2: top + SCALE_ROW, color: colors.gridStrong, lw: 0.25 })
        d = next
      }
      const step = scale === 'day' ? 1 : 7
      for (let d = from; d <= to; d = addDays(d, step)) {
        const x0 = xOf(d)
        cellLabel(x0, x0 + perDay * step, yBottom, String(ymd(d)[2]))
        ops.push({ t: 'line', x1: x0, y1: top + SCALE_ROW, x2: x0, y2: bottom, color: colors.grid, lw: 0.15 })
      }
    }
    ops.push({ t: 'line', x1: chartX + chartW, y1: top, x2: chartX + chartW, y2: bottom, color: colors.grid, lw: 0.15 })

    // ---------------------------------------------------------- tableau : en-têtes
    let cx = MARGIN
    for (const c of TABLE_COLS) {
      const tx = c.align === 'left' ? cx + 1 : c.align === 'right' ? cx + c.w - 1 : cx + c.w / 2
      ops.push({ t: 'text', x: tx, y: top + SCALE_ROW, s: c.label, size: FONT, color: colors.muted, bold: true, align: c.align })
      cx += c.w
    }

    // ---------------------------------------------------------- lignes
    pageRows.forEach((r, k) => {
      const y = yOf(p * perPage + k)
      const mid = y + ROW / 2
      ops.push({ t: 'line', x1: MARGIN, y1: y + ROW, x2: o.width - MARGIN, y2: y + ROW, color: colors.grid, lw: 0.15 })
      const bold = r.kind === 'phase'
      let x = MARGIN
      for (const c of TABLE_COLS) {
        let s = ''
        let pad = 1
        if (c.key === 'number') s = r.number
        else if (c.key === 'title') {
          pad = 1 + r.depth * 3
          s = r.title
        } else if (c.key === 'start') s = shortDay(r.start)
        else if (c.key === 'end') s = r.kind === 'milestone' ? '' : shortDay(r.end)
        else if (c.key === 'assignee') s = r.assignee
        else if (c.key === 'progress') s = r.kind === 'milestone' ? '' : `${r.progress} %`
        const max = c.w - pad - 1
        const text = fit(s, max, FONT, bold, o.measure)
        if (text) {
          const tx = c.align === 'left' ? x + pad : c.align === 'right' ? x + c.w - 1 : x + c.w / 2
          ops.push({ t: 'text', x: tx, y: mid, s: text, size: FONT, color: c.key === 'number' ? colors.muted : colors.text, bold, align: c.align })
        }
        x += c.w
      }

      // barres
      const x0 = xOf(r.start)
      const x1 = xOf(addDays(r.end, 1))
      if (r.kind === 'milestone') {
        const cxm = x0 + Math.min(perDay, 4) / 2
        const s = 1.8
        ops.push({ t: 'poly', pts: [[cxm, mid - s], [cxm + s, mid], [cxm, mid + s], [cxm - s, mid]], fill: colors.milestone })
        const label = fit(r.title, chartX + chartW - cxm - s - 3.5, FONT - 1, false, o.measure)
        if (label) ops.push({ t: 'text', x: cxm + s + 2.4, y: mid, s: label, size: FONT - 1, color: colors.muted })
      } else if (r.kind === 'phase') {
        const h = 1.8
        ops.push({ t: 'rect', x: x0, y: mid - h / 2, w: Math.max(0.6, x1 - x0), h, fill: colors.phase })
        const e = Math.min(1.6, (x1 - x0) / 2)
        ops.push({ t: 'poly', pts: [[x0, mid + h / 2], [x0 + e, mid + h / 2], [x0, mid + h / 2 + 1.4]], fill: colors.phase })
        ops.push({ t: 'poly', pts: [[x1, mid + h / 2], [x1 - e, mid + h / 2], [x1, mid + h / 2 + 1.4]], fill: colors.phase })
      } else {
        const h = ROW - 2.4
        const w = Math.max(0.6, x1 - x0)
        ops.push({ t: 'rect', x: x0, y: mid - h / 2, w, h, fill: colors.bar, r: 0.6 })
        if (r.progress > 0) ops.push({ t: 'rect', x: x0, y: mid - h / 2, w: (w * r.progress) / 100, h, fill: colors.barDone, r: 0.6 })
        if (r.assignee) {
          // après le coude des flèches de dépendance
          const label = fit(r.assignee, chartX + chartW - x1 - 3.5, FONT - 1, false, o.measure)
          if (label) ops.push({ t: 'text', x: x1 + 2.8, y: mid, s: label, size: FONT - 1, color: colors.muted })
        }
      }
    })

    // ---------------------------------------------------------- dépendances (sur la même page)
    for (const r of pageRows) {
      const ti = rowIndex.get(r.id)!
      for (const sid of r.predecessorIds) {
        const si = rowIndex.get(sid)
        if (si == null || Math.floor(si / perPage) !== p) continue
        const src = rows[si]
        const sx = src.kind === 'milestone' ? xOf(src.start) + Math.min(perDay, 4) / 2 + 1.8 : xOf(addDays(src.end, 1))
        const sy = yOf(si) + ROW / 2
        const tx = r.kind === 'milestone' ? xOf(r.start) + Math.min(perDay, 4) / 2 - 1.8 : xOf(r.start)
        const ty = yOf(ti) + ROW / 2
        const pts: [number, number][] =
          tx - sx >= 3
            ? [[sx, sy], [sx + 1.5, sy], [sx + 1.5, ty], [tx, ty]]
            : [[sx, sy], [sx + 1.5, sy], [sx + 1.5, ty - ROW / 2 * Math.sign(ty - sy || 1)], [tx - 1.5, ty - ROW / 2 * Math.sign(ty - sy || 1)], [tx - 1.5, ty], [tx, ty]]
        for (let i = 1; i < pts.length; i++)
          ops.push({ t: 'line', x1: pts[i - 1][0], y1: pts[i - 1][1], x2: pts[i][0], y2: pts[i][1], color: colors.link, lw: 0.25 })
        ops.push({ t: 'poly', pts: [[tx, ty], [tx - 1.2, ty - 0.7], [tx - 1.2, ty + 0.7]], fill: colors.link })
      }
    }

    // ---------------------------------------------------------- aujourd'hui
    if (o.today >= from && o.today <= to) {
      const x = xOf(o.today) + (scale === 'day' ? perDay / 2 : 0)
      ops.push({ t: 'line', x1: x, y1: bodyTop, x2: x, y2: bottom, color: colors.today, lw: 0.3, dash: [1, 0.8] })
    }

    // ---------------------------------------------------------- séparation tableau / frise et cadre
    ops.push({ t: 'line', x1: chartX, y1: top, x2: chartX, y2: bottom, color: colors.gridStrong, lw: 0.3 })
    ops.push({ t: 'line', x1: MARGIN, y1: bodyTop, x2: o.width - MARGIN, y2: bodyTop, color: colors.gridStrong, lw: 0.3 })
    ops.push({ t: 'rect', x: MARGIN, y: top, w: o.width - 2 * MARGIN, h: bottom - top, stroke: colors.gridStrong, lw: 0.3 })
    if (!rows.length) ops.push({ t: 'text', x: MARGIN + TABLE_W / 2, y: bodyTop + ROW / 2, s: 'Aucune tâche', size: FONT, color: colors.muted, align: 'center' })

    // ---------------------------------------------------------- pied de page
    const fy = height - MARGIN + 2
    ops.push({ t: 'text', x: MARGIN, y: fy, s: `Planea · exporté le ${formatDate(o.today)}`, size: 7, color: colors.muted })
    if (pageCount > 1) ops.push({ t: 'text', x: o.width - MARGIN, y: fy, s: `Page ${p + 1} / ${pageCount}`, size: 7, color: colors.muted, align: 'right' })

    pages.push({ ops })
  }
  return { width: o.width, height, pages, scale }
}
