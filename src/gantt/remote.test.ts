import { describe, expect, it } from 'vitest'
import type { Task } from '../lib/database.types'
import { diffTask, placementOf, resyncPlan, subtreeOf } from './remote'

const t = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  project_id: 'p',
  parent_id: null,
  kind: 'task',
  title: id,
  start_date: '2026-12-01',
  end_date: '2026-12-02',
  progress: 0,
  assignee_id: null,
  estimated_hours: null,
  sort_order: 1000,
  planned_start: null,
  planned_end: null,
  created_by: null,
  updated_by: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...extra,
})

describe('diffTask', () => {
  it('ignore les champs techniques (écho de sa propre modification)', () => {
    expect(diffTask(t('a'), t('a', { updated_at: '2026-12-03T10:00:00Z', updated_by: 'u2' }))).toEqual({ same: true, display: false, position: false })
  })
  it('repère un changement affiché et un déplacement', () => {
    expect(diffTask(t('a'), t('a', { title: 'Renommée' }))).toMatchObject({ same: false, display: true, position: false })
    expect(diffTask(t('a'), t('a', { sort_order: 1500 }))).toMatchObject({ same: false, display: false, position: true })
    expect(diffTask(t('a'), t('a', { parent_id: 'ph' }))).toMatchObject({ position: true })
  })
  it('considère un responsable absent comme vide', () => {
    expect(diffTask(t('a'), { ...t('a'), assignee_id: undefined as unknown as null }).same).toBe(true)
  })
})

describe('placementOf', () => {
  const rows = [t('ph', { kind: 'phase', sort_order: 1000 }), t('a', { parent_id: 'ph', sort_order: 1000 }), t('b', { parent_id: 'ph', sort_order: 2000 }), t('m', { sort_order: 2000 })]
  const all = () => true

  it('place avant le frère suivant', () => {
    const n = t('n', { parent_id: 'ph', sort_order: 1500 })
    expect(placementOf([...rows, n], n, all)).toEqual({ target: 'b', mode: 'before' })
  })
  it('place après le dernier frère', () => {
    const n = t('n', { parent_id: 'ph', sort_order: 3000 })
    expect(placementOf([...rows, n], n, all)).toEqual({ target: 'b', mode: 'after' })
  })
  it('place comme premier enfant d’une phase vide', () => {
    const ph2 = t('ph2', { kind: 'phase', sort_order: 3000 })
    const n = t('n', { parent_id: 'ph2' })
    expect(placementOf([...rows, ph2, n], n, all)).toEqual({ target: 'ph2', mode: 'child' })
  })
  it('ignore les frères pas encore affichés', () => {
    const n = t('n', { parent_id: 'ph', sort_order: 1500 })
    expect(placementOf([...rows, n], n, (id) => id !== 'b')).toEqual({ target: 'a', mode: 'after' })
  })
  it('refuse si la phase parente est inconnue', () => {
    const n = t('n', { parent_id: 'inconnue' })
    expect(placementOf([...rows, n], n, (id) => id !== 'inconnue')).toBeNull()
  })
  it('tâche seule à la racine : aucune cible', () => {
    const n = t('n')
    expect(placementOf([n], n, all)).toEqual({})
  })
})

describe('subtreeOf', () => {
  it('suit les sous-phases', () => {
    const rows = [t('ph'), t('sub', { parent_id: 'ph' }), t('x', { parent_id: 'sub' }), t('autre')]
    expect([...subtreeOf(rows, 'ph')].sort()).toEqual(['ph', 'sub', 'x'])
  })
})

describe('resyncPlan', () => {
  it('trouve ajouts, modifications, suppressions et dépendances', () => {
    const local = new Map([t('a'), t('b'), t('ph', { kind: 'phase' }), t('c', { parent_id: 'ph' })].map((r) => [r.id, r]))
    const remote = [t('a'), t('b', { title: 'B modifiée' }), t('n', { parent_id: 'ph2' }), t('ph2', { kind: 'phase', sort_order: 5000 })]
    const plan = resyncPlan(local, remote, [{ source_id: 'a', target_id: 'b' }], [{ source_id: 'b', target_id: 'n' }])
    // la phase ph2 passe avant sa tâche n, même si n est triée avant
    expect(plan.upserts.map((r) => r.id)).toEqual(['b', 'ph2', 'n'])
    // c disparaît avec sa phase : seule la racine est listée
    expect(plan.deletes).toEqual(['ph'])
    expect(plan.addDeps).toEqual([{ source_id: 'b', target_id: 'n' }])
    expect(plan.removeDeps).toEqual([{ source_id: 'a', target_id: 'b' }])
  })
  it('rien à faire quand tout est à jour', () => {
    const local = new Map([t('a')].map((r) => [r.id, r]))
    expect(resyncPlan(local, [t('a')], [], [])).toEqual({ upserts: [], deletes: [], addDeps: [], removeDeps: [] })
  })
})
