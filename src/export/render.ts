// Dessin du Gantt imprimable : PDF (jsPDF, vectoriel, A4 paysage) et image PNG (canvas).

import { jsPDF } from 'jspdf'
import { formatDate } from '../lib/format'
import { layoutChart, type Measure, type Op } from './chart'
import { exportFileName, exportRows, overallProgress, planningSpan, type ExportInput, type ExportRow } from './model'

const PT = 0.3528 // 1 point en mm

/** Titre et sous-titre du rapport. */
export function reportHeader(input: ExportInput, rows: ExportRow[]) {
  const span = planningSpan(input, rows)
  const tasks = rows.filter((r) => r.kind === 'task').length
  const milestones = rows.filter((r) => r.kind === 'milestone').length
  const progress = overallProgress(rows)
  const parts = [
    span ? `Du ${formatDate(span.start)} au ${formatDate(span.end)}` : 'Pas encore de dates',
    `${tasks} tâche${tasks > 1 ? 's' : ''}` + (milestones ? `, ${milestones} jalon${milestones > 1 ? 's' : ''}` : ''),
  ]
  if (progress != null) parts.push(`avancement global ${progress} %`)
  return { title: input.project.name, subtitle: parts.join(' · '), span }
}

// ------------------------------------------------------------------ PDF

/**
 * Les polices standard du PDF ne connaissent que le jeu de caractères
 * Windows-1252 (français compris) : on remplace le reste (flèches, émojis…).
 */
export function pdfSafe(s: string): string {
  return s
    .replace(/[   ]/g, ' ')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/◆\s?/g, '')
    .replace(/[^\x20-\x7E\xA0-\xFFŒœŠšŸŽžƒ–—‘’‚“”„†‡•…‰‹›€™]/gu, '')
}

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function buildPdf(input: ExportInput): jsPDF {
  const rows = exportRows(input)
  const { title, subtitle, span } = reportHeader(input, rows)
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true })
  doc.setProperties({ title: pdfSafe(title), subject: 'Planning', creator: 'Planea' })
  const font = (size: number, bold: boolean) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal')
    doc.setFontSize(size)
  }
  const measure: Measure = (s, size, bold) => {
    font(size, bold)
    return doc.getTextWidth(pdfSafe(s))
  }
  const { width, height } = { width: doc.internal.pageSize.getWidth(), height: doc.internal.pageSize.getHeight() }
  const layout = layoutChart(rows, span ?? { start: input.today, end: input.today }, {
    title: pdfSafe(title),
    subtitle: pdfSafe(subtitle),
    today: input.today,
    width,
    height,
    measure,
  })

  layout.pages.forEach((page, i) => {
    if (i > 0) doc.addPage('a4', 'landscape')
    for (const op of page.ops) drawPdf(doc, op, font)
  })
  return doc
}

function drawPdf(doc: jsPDF, op: Op, font: (size: number, bold: boolean) => void) {
  switch (op.t) {
    case 'rect': {
      if (op.fill) doc.setFillColor(...hex(op.fill))
      if (op.stroke) {
        doc.setDrawColor(...hex(op.stroke))
        doc.setLineWidth(op.lw ?? 0.2)
      }
      const style = op.fill && op.stroke ? 'FD' : op.fill ? 'F' : 'S'
      if (op.r && op.w > 2 * op.r) doc.roundedRect(op.x, op.y, op.w, op.h, op.r, op.r, style)
      else doc.rect(op.x, op.y, op.w, op.h, style)
      return
    }
    case 'line':
      doc.setDrawColor(...hex(op.color))
      doc.setLineWidth(op.lw)
      doc.setLineDashPattern(op.dash ?? [], 0)
      doc.line(op.x1, op.y1, op.x2, op.y2)
      if (op.dash) doc.setLineDashPattern([], 0)
      return
    case 'poly': {
      const [first, ...rest] = op.pts
      const deltas = rest.map((pt, i) => [pt[0] - (i ? rest[i - 1][0] : first[0]), pt[1] - (i ? rest[i - 1][1] : first[1])])
      if (op.fill) doc.setFillColor(...hex(op.fill))
      if (op.stroke) doc.setDrawColor(...hex(op.stroke))
      doc.lines(deltas, first[0], first[1], [1, 1], op.fill ? 'F' : 'S', true)
      return
    }
    case 'text':
      font(op.size, !!op.bold)
      doc.setTextColor(...hex(op.color))
      doc.text(pdfSafe(op.s), op.x, op.y, { align: op.align ?? 'left', baseline: 'middle' })
      return
  }
}

export function downloadPdf(input: ExportInput) {
  buildPdf(input).save(exportFileName(input.project.name, input.today, 'pdf'))
}

// ------------------------------------------------------------------ PNG

const CANVAS_FONT = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

/** Image du planning : une seule grande image, 6 pixels par millimètre (≈ 1 800 px de large). */
export function buildPng(input: ExportInput, pxPerMm = 6): HTMLCanvasElement {
  const rows = exportRows(input)
  const { title, subtitle, span } = reportHeader(input, rows)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas indisponible')
  const font = (size: number, bold: boolean) => {
    ctx.font = `${bold ? 600 : 400} ${size * PT}px ${CANVAS_FONT}`
  }
  const measure: Measure = (s, size, bold) => {
    font(size, bold)
    return ctx.measureText(s).width
  }
  const layout = layoutChart(rows, span ?? { start: input.today, end: input.today }, { title, subtitle, today: input.today, width: 297, measure })
  // la mise en page a mesuré en « mm » à l'échelle 1 : on agrandit tout d'un coup
  canvas.width = Math.round(layout.width * pxPerMm)
  canvas.height = Math.round(layout.height * pxPerMm)
  ctx.scale(pxPerMm, pxPerMm)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, layout.width, layout.height)
  for (const op of layout.pages[0].ops) drawCanvas(ctx, op, font)
  return canvas
}

function drawCanvas(ctx: CanvasRenderingContext2D, op: Op, font: (size: number, bold: boolean) => void) {
  switch (op.t) {
    case 'rect':
      ctx.beginPath()
      if (op.r && op.w > 2 * op.r) ctx.roundRect(op.x, op.y, op.w, op.h, op.r)
      else ctx.rect(op.x, op.y, op.w, op.h)
      if (op.fill) {
        ctx.fillStyle = op.fill
        ctx.fill()
      }
      if (op.stroke) {
        ctx.strokeStyle = op.stroke
        ctx.lineWidth = op.lw ?? 0.2
        ctx.stroke()
      }
      return
    case 'line':
      ctx.beginPath()
      ctx.setLineDash(op.dash ?? [])
      ctx.strokeStyle = op.color
      ctx.lineWidth = op.lw
      ctx.moveTo(op.x1, op.y1)
      ctx.lineTo(op.x2, op.y2)
      ctx.stroke()
      ctx.setLineDash([])
      return
    case 'poly':
      ctx.beginPath()
      op.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.closePath()
      if (op.fill) {
        ctx.fillStyle = op.fill
        ctx.fill()
      }
      if (op.stroke) {
        ctx.strokeStyle = op.stroke
        ctx.lineWidth = op.lw ?? 0.2
        ctx.stroke()
      }
      return
    case 'text':
      font(op.size, !!op.bold)
      ctx.fillStyle = op.color
      ctx.textAlign = op.align ?? 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(op.s, op.x, op.y)
      return
  }
}

export async function downloadPng(input: ExportInput) {
  const canvas = buildPng(input)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Image impossible à créer')
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = exportFileName(input.project.name, input.today, 'png')
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
