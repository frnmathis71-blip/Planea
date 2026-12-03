import { describe, expect, it } from 'vitest'
import { bucketOf, groupMyTasks, projectStats, relativeDay, upcomingMilestones, type DashTask } from './dashboard'

const today = '2026-12-10'
let n = 0
const task = (p: Partial<DashTask>): DashTask => ({
  id: `t${++n}`,
  project_id: 'p1',
  kind: 'task',
  title: 'Tâche',
  start_date: today,
  end_date: today,
  progress: 0,
  assignee_id: 'me',
  ...p,
})

describe('bucketOf', () => {
  it('classe selon les dates', () => {
    expect(bucketOf(task({ start_date: '2026-12-01', end_date: '2026-12-09' }), today)).toBe('late')
    expect(bucketOf(task({ start_date: '2026-12-08', end_date: '2026-12-10' }), today)).toBe('ongoing')
    expect(bucketOf(task({ start_date: '2026-12-17', end_date: '2026-12-20' }), today)).toBe('week')
    expect(bucketOf(task({ start_date: '2026-12-18', end_date: '2026-12-20' }), today)).toBe('later')
    expect(bucketOf(task({ start_date: '2027-01-10', end_date: '2027-01-12' }), today)).toBe(null)
  })

  it('ignore les tâches terminées, les phases et les jalons', () => {
    expect(bucketOf(task({ end_date: '2026-12-01', start_date: '2026-12-01', progress: 100 }), today)).toBe(null)
    expect(bucketOf(task({ kind: 'phase' }), today)).toBe(null)
    expect(bucketOf(task({ kind: 'milestone' }), today)).toBe(null)
  })
})

describe('groupMyTasks', () => {
  it('ne garde que mes tâches, les plus urgentes en premier', () => {
    const a = task({ start_date: '2026-12-01', end_date: '2026-12-05' })
    const b = task({ start_date: '2026-12-01', end_date: '2026-12-03' })
    const other = task({ start_date: '2026-12-01', end_date: '2026-12-02', assignee_id: 'lea' })
    const g = groupMyTasks([a, b, other], 'me', today)
    expect(g.late.map((t) => t.id)).toEqual([b.id, a.id])
    expect(g.ongoing).toEqual([])
  })
})

describe('projectStats', () => {
  it('pondère l’avancement par la durée et compte les retards', () => {
    const s = projectStats(
      [
        task({ start_date: '2026-12-01', end_date: '2026-12-10', progress: 100 }), // 10 j, finie
        task({ start_date: '2026-12-11', end_date: '2026-12-20', progress: 0 }), // 10 j, pas commencée
        task({ kind: 'phase', start_date: '2026-12-01', end_date: '2026-12-20' }),
      ],
      today,
    )
    expect(s.progress).toBe(50)
    expect(s.expected).toBe(50)
    expect(s.lateCount).toBe(0)
    expect(s.health).toBe('on_track')
    expect(s.taskCount).toBe(2)
  })

  it('repère un projet en retard ou à la traîne', () => {
    expect(projectStats([task({ start_date: '2026-12-01', end_date: '2026-12-05', progress: 50 })], today).health).toBe('late')
    expect(projectStats([task({ start_date: '2026-12-01', end_date: '2026-12-20', progress: 10 })], today).health).toBe('behind')
    expect(projectStats([task({ progress: 100 })], today).health).toBe('done')
    expect(projectStats([], today).health).toBe('empty')
  })

  it('donne le prochain jalon', () => {
    const passed = task({ kind: 'milestone', start_date: '2026-12-01', end_date: '2026-12-01' })
    const next = task({ kind: 'milestone', start_date: '2026-12-15', end_date: '2026-12-15' })
    const later = task({ kind: 'milestone', start_date: '2026-12-25', end_date: '2026-12-25' })
    expect(projectStats([later, passed, next], today).nextMilestone?.id).toBe(next.id)
  })
})

describe('upcomingMilestones', () => {
  it('liste les jalons des 30 prochains jours', () => {
    const soon = task({ kind: 'milestone', start_date: '2026-12-12', end_date: '2026-12-12' })
    const far = task({ kind: 'milestone', start_date: '2027-02-01', end_date: '2027-02-01' })
    expect(upcomingMilestones([far, soon, task({})], today).map((t) => t.id)).toEqual([soon.id])
  })
})

describe('relativeDay', () => {
  it('formule le décalage en jours', () => {
    expect(relativeDay(today, today)).toBe('aujourd’hui')
    expect(relativeDay('2026-12-11', today)).toBe('demain')
    expect(relativeDay('2026-12-09', today)).toBe('hier')
    expect(relativeDay('2026-12-15', today)).toBe('dans 5 jours')
    expect(relativeDay('2026-12-06', today)).toBe('il y a 4 jours')
  })
})
