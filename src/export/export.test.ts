import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import type { Task } from '../lib/database.types'
import { fit, layoutChart, pickScale, type Measure } from './chart'
import { buildWorkbook, excelDay } from './excel'
import { compareNumbers, exportFileName, exportRows, overallProgress, planningSpan, type ExportInput } from './model'
import { pdfSafe, reportHeader } from './render'

const base = {
  project_id: 'p',
  estimated_hours: null,
  planned_start: null,
  planned_end: null,
  created_by: null,
  updated_by: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  assignee_id: null,
  progress: 0,
}
const task = (t: Partial<Task> & Pick<Task, 'id' | 'title' | 'kind' | 'start_date' | 'end_date' | 'sort_order'>): Task =>
  ({ ...base, parent_id: null, ...t }) as Task

const input: ExportInput = {
  project: { name: 'Exposé d’histoire', description: 'Oral de fin d’année', start_date: '2026-12-01', end_date: '2027-01-10' },
  tasks: [
    task({ id: 'm1', title: 'Oral', kind: 'milestone', start_date: '2026-12-20', end_date: '2026-12-20', sort_order: 2000 }),
    task({ id: 'ph', title: 'Préparation', kind: 'phase', start_date: '2026-12-02', end_date: '2026-12-09', sort_order: 1000 }),
    task({ id: 't2', title: 'Plan détaillé', kind: 'task', start_date: '2026-12-06', end_date: '2026-12-09', sort_order: 2000, parent_id: 'ph', progress: 0 }),
    task({ id: 't1', title: 'Recherche', kind: 'task', start_date: '2026-12-02', end_date: '2026-12-05', sort_order: 1000, parent_id: 'ph', progress: 50, assignee_id: 'u1' }),
    task({ id: 'orphan', title: 'Sans parent', kind: 'task', start_date: '2026-12-10', end_date: '2026-12-10', sort_order: 500, parent_id: 'gone' }),
  ],
  deps: [
    { source_id: 't1', target_id: 't2' },
    { source_id: 't2', target_id: 'm1' },
    { source_id: 'gone', target_id: 'm1' },
  ],
  members: [{ userId: 'u1', name: 'Léa', role: 'member', color: '#10b981' }],
  commentCounts: new Map([['t1', 3]]),
  today: '2026-12-03',
}

describe('exportRows', () => {
  const rows = exportRows(input)
  it('suit l’arbre du planning et numérote comme un sommaire', () => {
    expect(rows.map((r) => `${r.number} ${r.title}`)).toEqual(['1 Sans parent', '2 Préparation', '2.1 Recherche', '2.2 Plan détaillé', '3 Oral'])
    expect(rows.map((r) => r.depth)).toEqual([0, 0, 1, 1, 0])
  })
  it('calcule durée, responsable, prédécesseurs et commentaires', () => {
    const t1 = rows.find((r) => r.id === 't1')!
    expect(t1).toMatchObject({ duration: 4, assignee: 'Léa', progress: 50, comments: 3, predecessors: [] })
    expect(rows.find((r) => r.id === 't2')!.predecessors).toEqual(['2.1'])
    // phase : avancement de ses tâches pondéré par leur durée (4 j à 50 %, 4 j à 0 %)
    expect(rows.find((r) => r.id === 'ph')!.progress).toBe(25)
    // dépendance vers une tâche disparue : ignorée
    expect(rows.find((r) => r.id === 'm1')).toMatchObject({ duration: 0, predecessors: ['2.2'] })
  })
  it('avancement global pondéré par la durée, période couverte', () => {
    // Recherche 4 j à 50 %, Plan 4 j à 0 %, Sans parent 1 j à 0 % -> 200 / 9
    expect(overallProgress(rows)).toBe(22)
    expect(planningSpan(input, rows)).toEqual({ start: '2026-12-02', end: '2026-12-20' })
    expect(planningSpan({ ...input, tasks: [] }, [])).toEqual({ start: '2026-12-01', end: '2027-01-10' })
    expect(overallProgress([])).toBeNull()
  })
  it('compare les numéros de sommaire', () => {
    expect(['1.10', '1.2', '2', '1'].sort(compareNumbers)).toEqual(['1', '1.2', '1.10', '2'])
  })
})

describe('fichiers', () => {
  it('nom de fichier lisible', () => {
    expect(exportFileName('Exposé d’histoire !', '2026-12-03', 'pdf')).toBe('planea-expose-d-histoire-2026-12-03.pdf')
    expect(exportFileName('✨', '2026-12-03', 'xlsx')).toBe('planea-projet-2026-12-03.xlsx')
  })
  it('caractères compatibles avec les polices du PDF', () => {
    expect(pdfSafe('Léa → Zoé ◆ Oral 🎤 l’été… 3 %')).toBe('Léa -> Zoé Oral  l’été… 3 %')
  })
  it('en-tête du rapport', () => {
    expect(reportHeader(input, exportRows(input)).subtitle).toMatch(/^Du 2 déc\. 2026 au 20 déc\. 2026 · 3 tâches, 1 jalon · avancement global 22 %$/)
  })
})

describe('Excel', () => {
  const wb = buildWorkbook(input, [{ task_id: 't1', author: 'Léa', created_at: '2026-12-02T10:30:00Z', body: 'Sources trouvées' }])
  // aller-retour par le format de fichier réel
  const back = XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array', cellNF: true })
  it('trois feuilles', () => {
    expect(back.SheetNames).toEqual(['Planning', 'Projet', 'Commentaires'])
  })
  it('planning avec vraies dates et pourcentages', () => {
    const ws = back.Sheets.Planning
    expect(ws.A1.v).toBe('N°')
    expect(ws.B4.v).toBe('    Recherche')
    expect(ws.D4).toMatchObject({ t: 'n', v: excelDay('2026-12-02') })
    expect(ws.D4.z).toBe('dd/mm/yyyy')
    expect(ws.H4).toMatchObject({ v: 0.5 })
    expect(ws.I5.v).toBe('2.1')
    expect(ws.J4.v).toBe(3)
    expect(ws['!autofilter']?.ref).toBe('A1:J6')
  })
  it('numéro de série Excel', () => {
    expect(excelDay('1900-03-01')).toBe(61)
    expect(excelDay('2026-12-03')).toBe(46359)
  })
  it('feuille projet et commentaires', () => {
    const rows = XLSX.utils.sheet_to_json<string[]>(back.Sheets.Projet, { header: 1 })
    expect(rows[0]).toEqual(['Projet', 'Exposé d’histoire'])
    expect(rows.at(-1)).toEqual(['Léa', 'Membre'])
    expect(back.Sheets.Commentaires.E2.v).toBe('Sources trouvées')
  })
  it('pas de feuille Commentaires sans commentaire', () => {
    expect(buildWorkbook(input).SheetNames).toEqual(['Planning', 'Projet'])
  })
})

describe('Gantt imprimable', () => {
  // police fictive : 0,2 mm par caractère et par point
  const measure: Measure = (s, size) => s.length * size * 0.06
  it('choisit l’échelle selon la place', () => {
    expect(pickScale('2026-12-02', '2026-12-20', 150).scale).toBe('day')
    const w = pickScale('2026-12-02', '2027-03-20', 150)
    expect(w).toMatchObject({ scale: 'week', from: '2026-11-30' })
    expect(new Date(`${w.to}T00:00`).getDay()).toBe(0)
    expect(pickScale('2026-01-15', '2028-06-02', 150)).toEqual({ scale: 'month', from: '2026-01-01', to: '2028-06-30' })
  })
  it('coupe les textes trop longs', () => {
    expect(fit('Recherche documentaire', 100, 10, false, measure)).toBe('Recherche documentaire')
    expect(fit('Recherche documentaire', 6, 10, false, measure)).toBe('Recherche…')
    expect(fit('Recherche', 0.1, 10, false, measure)).toBe('')
  })
  it('pagine et dessine barres, jalons, phases, dépendances', () => {
    const many: ExportInput = {
      ...input,
      tasks: Array.from({ length: 40 }, (_, i) =>
        task({ id: `t${i}`, title: `Tâche ${i}`, kind: 'task', start_date: '2026-12-02', end_date: '2026-12-04', sort_order: i }),
      ),
      deps: [{ source_id: 't0', target_id: 't1' }, { source_id: 't1', target_id: 't39' }],
    }
    const rows = exportRows(many)
    const out = layoutChart(rows, { start: '2026-12-02', end: '2026-12-04' }, { title: 'T', subtitle: 'S', today: '2026-12-03', width: 297, height: 210, measure })
    expect(out.pages.length).toBe(2)
    const texts = (p: number) => out.pages[p].ops.flatMap((o) => (o.t === 'text' ? [o.s] : []))
    expect(texts(0)).toContain('Page 1 / 2')
    expect(texts(1)).toContain('Tâche 39')
    // t0 -> t1 sur la page 1 (flèche), t1 -> t39 coupée entre deux pages : pas de flèche
    const arrows = (p: number) => out.pages[p].ops.filter((o) => o.t === 'poly').length
    expect(arrows(0)).toBe(1)
    expect(arrows(1)).toBe(0)
    // ligne « aujourd'hui » en pointillés
    expect(out.pages[0].ops.some((o) => o.t === 'line' && o.dash)).toBe(true)
  })
  it('une seule page pour l’image', () => {
    const rows = exportRows(input)
    const out = layoutChart(rows, { start: '2026-12-02', end: '2026-12-20' }, { title: 'T', subtitle: 'S', today: '2026-12-03', width: 297, measure })
    expect(out.pages.length).toBe(1)
    expect(out.height).toBeGreaterThan(40)
    // jalon (losange) + 2 pointes de phase + 2 flèches
    expect(out.pages[0].ops.filter((o) => o.t === 'poly').length).toBe(5)
  })
})
