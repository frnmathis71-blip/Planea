import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { Alert, Spinner } from '../components/ui'
import { parseDay, today as todayIso } from '../gantt/dates'
import {
  bucketLabels,
  groupMyTasks,
  projectStats,
  relativeDay,
  upcomingMilestones,
  type Bucket,
  type DashTask,
  type ProjectHealth,
  type ProjectStats,
} from '../lib/dashboard'
import type { Project, ProjectRole } from '../lib/database.types'
import { formatDate, frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'

type Data = {
  projects: Project[]
  roles: Map<string, ProjectRole>
  tasks: DashTask[]
}

const TASK_COLUMNS = 'id, project_id, kind, title, start_date, end_date, progress, assignee_id'
const longDate = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

export function DashboardPage() {
  const { user, profile } = useAuth()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  // tâches cochées « terminée » depuis cette page (avec leur avancement d'avant, pour annuler)
  const [checked, setChecked] = useState<Map<string, number>>(new Map())
  const today = todayIso()

  const load = useCallback(async () => {
    if (!user) return
    // RLS : seuls les projets dont je suis membre, et leurs tâches, sont renvoyés.
    const [projRes, memRes] = await Promise.all([
      supabase.from('projects').select('*').eq('archived', false).order('created_at', { ascending: false }),
      supabase.from('project_members').select('project_id, role').eq('user_id', user.id),
    ])
    const firstError = projRes.error ?? memRes.error
    if (firstError) return setError(frenchError(firstError.message))
    const projects = projRes.data ?? []
    const taskRes = projects.length
      ? await supabase
          .from('tasks')
          .select(TASK_COLUMNS)
          .in('project_id', projects.map((p) => p.id))
          .neq('kind', 'phase')
          .order('start_date')
      : { data: [], error: null }
    if (taskRes.error) return setError(frenchError(taskRes.error.message))
    setError(null)
    setData({
      projects,
      roles: new Map((memRes.data ?? []).map((m) => [m.project_id, m.role])),
      tasks: (taskRes.data ?? []) as DashTask[],
    })
  }, [user])

  useEffect(() => {
    void load()
    // retour sur l'onglet : on rafraîchit (les coéquipiers ont pu avancer)
    const onVisible = () => document.visibilityState === 'visible' && void load()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  const view = useMemo(() => {
    if (!data || !user) return null
    // une tâche cochée ici reste affichée (barrée) jusqu'au prochain chargement
    const tasks = data.tasks.map((t) => (checked.has(t.id) ? { ...t, progress: checked.get(t.id)! } : t))
    const byProject = new Map<string, DashTask[]>()
    for (const t of data.tasks) byProject.set(t.project_id, [...(byProject.get(t.project_id) ?? []), t])
    return {
      groups: groupMyTasks(tasks, user.id, today),
      stats: data.projects.map((p) => ({ project: p, stats: projectStats(byProject.get(p.id) ?? [], today) })),
      milestones: upcomingMilestones(data.tasks, today, 14),
      names: new Map(data.projects.map((p) => [p.id, p.name])),
    }
  }, [data, user, today, checked])

  async function toggleDone(t: DashTask) {
    const wasChecked = checked.has(t.id)
    const progress = wasChecked ? checked.get(t.id)! : 100
    setChecked((m) => {
      const next = new Map(m)
      if (wasChecked) next.delete(t.id)
      else next.set(t.id, t.progress)
      return next
    })
    const { error } = await supabase.from('tasks').update({ progress }).eq('id', t.id)
    if (error) {
      setError(frenchError(error.message))
      setChecked((m) => {
        const next = new Map(m)
        if (wasChecked) next.set(t.id, progress)
        else next.delete(t.id)
        return next
      })
      return
    }
    // l'avancement enregistré devient la nouvelle référence
    setData((d) => d && { ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, progress: wasChecked ? progress : 100 } : x)) })
  }

  const firstName = profile?.pseudo?.split(/\s+/)[0]

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{firstName ? `Bonjour ${firstName}` : 'Tableau de bord'}</h1>
        <p className="mt-1 text-sm text-slate-500 first-letter:uppercase">{longDate.format(parseDay(today))}</p>
      </div>

      {error && <Alert>{error}</Alert>}

      {!view ? (
        <div className="flex justify-center py-16 text-brand-600">
          <Spinner />
        </div>
      ) : data!.projects.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 px-6 py-16 text-center dark:border-slate-700">
          <h2 className="text-lg font-semibold">Rien à afficher pour l’instant</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600 dark:text-slate-400">
            Le tableau de bord rassemble tes tâches et l’avancement de tous tes projets. Commence par créer un projet ou par en rejoindre un.
          </p>
          <Link to="/projets" className="mt-6 inline-block text-sm font-medium text-brand-600 hover:underline">
            Aller à mes projets →
          </Link>
        </div>
      ) : (
        <>
          <Summary groups={view.groups} milestones={view.milestones.length} />
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <MyTasks
              groups={view.groups}
              names={view.names}
              roles={data!.roles}
              checked={checked}
              today={today}
              onToggle={(t) => void toggleDone(t)}
            />
            <div className="min-w-0 space-y-8">
              <Projects items={view.stats} />
              <Milestones items={view.milestones} names={view.names} today={today} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ chiffres clés

function Summary({ groups, milestones }: { groups: Record<Bucket, DashTask[]>; milestones: number }) {
  const tiles = [
    { label: 'En retard', value: groups.late.length, alert: groups.late.length > 0 },
    { label: 'En cours', value: groups.ongoing.length },
    { label: 'Cette semaine', value: groups.week.length },
    { label: 'Jalons sous 14 jours', value: milestones },
  ]
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map((t) => (
        <div
          key={t.label}
          className={`rounded-xl p-4 ring-1 ${t.alert ? 'bg-red-50 ring-red-200 dark:bg-red-950/40 dark:ring-red-900' : 'bg-white ring-slate-200 dark:bg-slate-900 dark:ring-slate-800'}`}
        >
          <dt className={`text-xs font-medium ${t.alert ? 'text-red-700 dark:text-red-300' : 'text-slate-500'}`}>{t.label}</dt>
          <dd className={`mt-1 text-2xl font-semibold tabular-nums ${t.alert ? 'text-red-700 dark:text-red-300' : ''}`}>{t.value}</dd>
        </div>
      ))}
    </dl>
  )
}

// ------------------------------------------------------------------ mes tâches

function MyTasks({
  groups,
  names,
  roles,
  checked,
  today,
  onToggle,
}: {
  groups: Record<Bucket, DashTask[]>
  names: Map<string, string>
  roles: Map<string, ProjectRole>
  checked: Map<string, number>
  today: string
  onToggle: (t: DashTask) => void
}) {
  const order: Bucket[] = ['late', 'ongoing', 'week', 'later']
  const total = order.reduce((n, b) => n + groups[b].length, 0)
  return (
    <section aria-labelledby="my-tasks" className="min-w-0 space-y-4">
      <h2 id="my-tasks" className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
        Mes tâches
      </h2>
      {total === 0 && (
        <p className="rounded-xl bg-white p-4 text-sm text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-800">
          Aucune tâche ne t’est attribuée pour les 30 prochains jours. Dans un projet, choisis-toi comme responsable d’une tâche pour la retrouver ici.
        </p>
      )}
      {order.map(
        (b) =>
          groups[b].length > 0 && (
            <div key={b}>
              <h3 className={`mb-2 text-sm font-medium ${b === 'late' ? 'text-red-700 dark:text-red-300' : 'text-slate-700 dark:text-slate-300'}`}>
                {bucketLabels[b]} <span className="text-slate-400">({groups[b].length})</span>
              </h3>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
                {groups[b].map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    bucket={b}
                    project={names.get(t.project_id) ?? ''}
                    canEdit={roles.get(t.project_id) !== 'viewer'}
                    done={checked.has(t.id)}
                    today={today}
                    onToggle={() => onToggle(t)}
                  />
                ))}
              </ul>
            </div>
          ),
      )}
    </section>
  )
}

function TaskRow({
  task,
  bucket,
  project,
  canEdit,
  done,
  today,
  onToggle,
}: {
  task: DashTask
  bucket: Bucket
  project: string
  canEdit: boolean
  done: boolean
  today: string
  onToggle: () => void
}) {
  const when =
    bucket === 'late'
      ? `prévue jusqu’au ${formatDate(task.end_date)} · ${relativeDay(task.end_date, today).replace('il y a', 'retard de')}`
      : bucket === 'ongoing'
        ? `à finir ${task.end_date === today ? 'aujourd’hui' : `le ${formatDate(task.end_date)}`}`
        : `commence ${relativeDay(task.start_date, today)} · ${formatDate(task.start_date)}`
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <input
        type="checkbox"
        checked={done}
        disabled={!canEdit}
        onChange={onToggle}
        aria-label={done ? `Remettre « ${task.title} » à faire` : `Marquer « ${task.title} » comme terminée`}
        title={canEdit ? undefined : 'Tu es lecteur de ce projet'}
        className="mt-0.5 size-5 shrink-0 cursor-pointer rounded accent-brand-600 disabled:cursor-not-allowed disabled:opacity-40"
      />
      <div className="min-w-0 flex-1">
        <Link
          to={`/projets/${task.project_id}?tache=${task.id}`}
          className={`block truncate text-sm font-medium hover:text-brand-600 ${done ? 'text-slate-400 line-through' : ''}`}
        >
          {task.title}
        </Link>
        <p className="mt-0.5 text-xs text-slate-500">
          <span className={bucket === 'late' && !done ? 'text-red-700 dark:text-red-300' : ''}>{done ? 'Terminée' : when.charAt(0).toUpperCase() + when.slice(1)}</span>
          {' · '}
          <span className="font-medium text-slate-600 dark:text-slate-400">{project}</span>
        </p>
      </div>
      {!done && task.progress > 0 && <span className="shrink-0 text-xs text-slate-500 tabular-nums">{task.progress} %</span>}
    </li>
  )
}

// ------------------------------------------------------------------ projets

const healthLabels: Record<ProjectHealth, { label: string; className: string }> = {
  done: { label: 'Terminé', className: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' },
  late: { label: 'Tâches en retard', className: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300' },
  behind: { label: 'À la traîne', className: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200' },
  on_track: { label: 'Dans les temps', className: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' },
  empty: { label: 'Aucune tâche', className: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
}

function Projects({ items }: { items: { project: Project; stats: ProjectStats }[] }) {
  return (
    <section aria-labelledby="projects-progress" className="space-y-3">
      <h2 id="projects-progress" className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
        Mes projets
      </h2>
      <ul className="space-y-3">
        {items.map(({ project, stats }) => {
          const health = healthLabels[stats.health]
          return (
            <li key={project.id}>
              <Link
                to={`/projets/${project.id}`}
                className="block rounded-xl bg-white p-4 ring-1 ring-slate-200 transition hover:ring-brand-500/50 dark:bg-slate-900 dark:ring-slate-800"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="min-w-0 truncate text-sm font-semibold">{project.name}</h3>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${health.className}`}>
                    {stats.health === 'late' ? `${stats.lateCount} en retard` : health.label}
                  </span>
                </div>
                {stats.taskCount > 0 && (
                  <>
                    <ProgressBar value={stats.progress} expected={stats.expected} />
                    <p className="mt-2 text-xs text-slate-500">
                      <span className="font-medium text-slate-700 tabular-nums dark:text-slate-300">{stats.progress} %</span> fait
                      {stats.health !== 'done' && <> · {stats.expected} % attendu aujourd’hui</>}
                      {stats.nextMilestone && (
                        <>
                          <br />
                          Prochain jalon : {stats.nextMilestone.title} ({formatDate(stats.nextMilestone.start_date)})
                        </>
                      )}
                    </p>
                  </>
                )}
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function ProgressBar({ value, expected }: { value: number; expected: number }) {
  return (
    <div
      className="relative mt-3 h-2 rounded-full bg-slate-100 dark:bg-slate-800"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-valuetext={`${value} % fait, ${expected} % attendu`}
    >
      <div className="h-full rounded-full bg-brand-600" style={{ width: `${value}%` }} />
      {/* repère : où le projet devrait en être aujourd'hui */}
      {expected > 0 && expected < 100 && (
        <div className="absolute -top-1 -bottom-1 w-0.5 rounded bg-slate-500 dark:bg-slate-400" style={{ left: `${expected}%` }} aria-hidden="true" />
      )}
    </div>
  )
}

// ------------------------------------------------------------------ jalons

function Milestones({ items, names, today }: { items: DashTask[]; names: Map<string, string>; today: string }) {
  return (
    <section aria-labelledby="milestones" className="space-y-3">
      <h2 id="milestones" className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
        Prochains jalons
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">Aucun jalon dans les 14 prochains jours.</p>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 dark:divide-slate-800 dark:bg-slate-900 dark:ring-slate-800">
          {items.map((m) => (
            <li key={m.id}>
              <Link to={`/projets/${m.project_id}?tache=${m.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <span className="size-2.5 shrink-0 rotate-45 bg-brand-600" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{m.title}</span>
                  <span className="block truncate text-xs text-slate-500">{names.get(m.project_id)}</span>
                </span>
                <span className="shrink-0 text-right text-xs text-slate-500">
                  <span className="block font-medium text-slate-700 dark:text-slate-300">{relativeDay(m.start_date, today)}</span>
                  {formatDate(m.start_date)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
