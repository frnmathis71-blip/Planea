import { Locale } from '@svar-ui/react-core'
import {
  ContextMenu,
  Editor,
  Gantt,
  Willow,
  WillowDark,
  defaultColumns,
  getEditorItems,
  getMenuOptions,
  type IApi,
  type IColumnConfig,
  type ITask,
} from '@svar-ui/react-gantt'
import '@svar-ui/react-gantt/all.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Spinner } from '../components/ui'
import type { Project, ProjectRole, Task, TaskKind } from '../lib/database.types'
import { frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'
import { useIsDark } from '../lib/useIsDark'
import { addDays, parseDay, today } from './dates'
import './gantt.css'
import './icons/wx-icons.css'
import { ganttWords } from './locale'
import {
  diffPatch,
  fromGanttTask,
  linkId,
  parseLinkId,
  sortOrderBetween,
  toGanttLinks,
  toGanttTasks,
  type Dependency,
} from './mapping'
import { highlightTime, zoomConfig, type Zoom } from './scales'
import { checkDependency, shiftSuccessors, type SchedTask } from './schedule'

/** Tâches du même niveau que `id` (getBranch renvoie la fratrie, pas les enfants). */
function siblingsOf(api: IApi, id: string): ITask[] {
  return api.getStores().data.getState().tasks.getBranch(id) ?? []
}

const isUuid = (id: unknown) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

const svarTypeOf: Record<TaskKind, string> = { task: 'task', milestone: 'milestone', phase: 'summary' }
const newTitles: Record<TaskKind, string> = { task: 'Nouvelle tâche', milestone: 'Nouveau jalon', phase: 'Nouvelle phase' }

export function ProjectGantt({ project, myRole }: { project: Project; myRole: ProjectRole }) {
  const canEdit = myRole !== 'viewer' && !project.archived
  const canCreate = (myRole === 'owner' || myRole === 'admin') && !project.archived
  const dark = useIsDark()

  // Copie à jour des données : SVAR se réinitialise depuis ses props quand une
  // option change (zoom, thème), il faut donc lui redonner l'état courant.
  const rowsRef = useRef(new Map<string, Task>())
  const depsRef = useRef<Dependency[]>([])
  const apiRef = useRef<IApi | null>(null)
  const [api, setApi] = useState<IApi | null>(null)

  const [loaded, setLoaded] = useState(false)
  const [version, setVersion] = useState(0)
  const [zoom, setZoom] = useState<Zoom>(() => (window.innerWidth < 640 ? 'week' : 'day'))
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [taskCount, setTaskCount] = useState(0)
  const pending = useRef(0)

  const load = useCallback(async () => {
    const [tasksRes, depsRes] = await Promise.all([
      supabase.from('tasks').select('*').eq('project_id', project.id),
      supabase.from('task_dependencies').select('source_id, target_id').eq('project_id', project.id),
    ])
    const err = tasksRes.error ?? depsRes.error
    if (err) {
      setError(frenchError(err.message))
      return
    }
    rowsRef.current = new Map((tasksRes.data ?? []).map((t) => [t.id, t]))
    depsRef.current = depsRes.data ?? []
    setTaskCount(rowsRef.current.size)
    setLoaded(true)
    setVersion((v) => v + 1)
  }, [project.id])

  useEffect(() => {
    void load()
  }, [load])

  // ---------------------------------------------------------------- sauvegarde
  const persist = useCallback(
    async (op: () => PromiseLike<{ error: { message: string } | null }>) => {
      pending.current++
      setSaveState('saving')
      const { error } = await op()
      pending.current--
      if (error) {
        setError(frenchError(error.message))
        setSaveState('error')
        // on se resynchronise sur la base pour ne pas afficher un état faux
        await load()
        return false
      }
      if (pending.current === 0) setSaveState('saved')
      return true
    },
    [load],
  )

  const schedTasks = (): SchedTask[] =>
    [...rowsRef.current.values()].map(({ id, kind, start_date, end_date, parent_id }) => ({ id, kind, start_date, end_date, parent_id }))

  /** Repousse les tâches qui dépendent de `id` ; SVAR renvoie ensuite un update-task pour chacune. */
  const cascade = useCallback((id: string) => {
    const api = apiRef.current
    if (!api) return
    const shifts = shiftSuccessors(schedTasks(), depsRef.current, [id])
    for (const [taskId, s] of shifts) {
      const row = rowsRef.current.get(taskId)
      if (!row || row.kind === 'phase') continue // les dates d'une phase découlent de ses tâches
      const start = parseDay(s.start_date)
      const end = row.kind === 'milestone' ? start : parseDay(addDays(s.end_date, 1))
      void api.exec('update-task', { id: taskId, task: { start, end } })
    }
  }, [])

  /** Enregistre l'état d'une tâche tel que SVAR l'affiche. */
  const syncTask = useCallback(
    (id: string) => {
      const api = apiRef.current
      const row = rowsRef.current.get(id)
      if (!api || !row) return
      const svarTask = api.getTask(id)
      if (!svarTask) return
      const changes = diffPatch(row, fromGanttTask(svarTask))
      if (Object.keys(changes).length === 0) return
      rowsRef.current.set(id, { ...row, ...changes })
      void persist(() => supabase.from('tasks').update(changes).eq('id', id))
      if (changes.start_date || changes.end_date) cascade(id)
    },
    [cascade, persist],
  )

  /** Ordre d'affichage + parent après un glisser-déposer dans la liste. */
  const syncPosition = useCallback(
    (id: string) => {
      const api = apiRef.current
      const row = rowsRef.current.get(id)
      if (!api || !row) return
      const svarTask = api.getTask(id)
      const parent = svarTask?.parent ?? 0
      const siblings = siblingsOf(api, id)
      const index = siblings.findIndex((t) => t.id === id)
      const prev = siblings[index - 1] && rowsRef.current.get(String(siblings[index - 1].id))?.sort_order
      const next = siblings[index + 1] && rowsRef.current.get(String(siblings[index + 1].id))?.sort_order
      const parent_id = parent === 0 || parent === '0' ? null : String(parent)
      const sort_order = sortOrderBetween(prev ?? undefined, next ?? undefined)
      if (row.parent_id === parent_id && row.sort_order === sort_order) return
      rowsRef.current.set(id, { ...row, parent_id, sort_order })
      void persist(() => supabase.from('tasks').update({ parent_id, sort_order }).eq('id', id))
    },
    [persist],
  )

  // ---------------------------------------------------------- événements SVAR
  const init = useCallback(
    (api: IApi) => {
      apiRef.current = api
      setApi(api)
      // accès pour les tests navigateur en développement
      if (import.meta.env.DEV) (window as unknown as { __ganttApi: IApi }).__ganttApi = api

      api.on('select-task', (ev) => setSelected(ev.id ? String(ev.id) : null))

      api.intercept('add-task', (ev) => {
        if (!canCreate) return false
        const kind = (ev.task.type === 'summary' ? 'phase' : ev.task.type === 'milestone' ? 'milestone' : 'task') as TaskKind
        const target = ev.target ? api.getTask(ev.target) : null
        const start = ev.task.start ?? target?.start ?? parseDay(today())
        ev.task = {
          ...ev.task,
          // SVAR prend l'identifiant dans la tâche (sinon il crée un « temp://… »
          // que la base refuserait) : on fournit directement l'UUID de la ligne.
          id: isUuid(ev.task.id) ? ev.task.id : crypto.randomUUID(),
          text: ev.task.text || newTitles[kind],
          type: svarTypeOf[kind],
          start,
          end: kind === 'milestone' ? start : (ev.task.end ?? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 2)),
          progress: 0,
        }
      })

      api.on('add-task', (ev) => {
        const id = String(ev.id)
        const svarTask = api.getTask(id)
        if (!svarTask) return
        const patch = fromGanttTask(svarTask)
        const now = new Date().toISOString()
        const row: Task = {
          ...patch,
          id,
          project_id: project.id,
          assignee_id: null,
          estimated_hours: null,
          sort_order: 0,
          planned_start: patch.start_date,
          planned_end: patch.end_date,
          created_by: null,
          updated_by: null,
          created_at: now,
          updated_at: now,
        }
        rowsRef.current.set(id, row)
        setTaskCount(rowsRef.current.size)
        // ordre calculé à partir des voisins dans l'arbre de SVAR
        const siblings = siblingsOf(api, id)
        const index = siblings.findIndex((t) => t.id === id)
        row.sort_order = sortOrderBetween(
          rowsRef.current.get(String(siblings[index - 1]?.id))?.sort_order,
          rowsRef.current.get(String(siblings[index + 1]?.id))?.sort_order,
        )
        void persist(() =>
          supabase.from('tasks').insert({
            id,
            project_id: project.id,
            ...patch,
            sort_order: row.sort_order,
          }),
        )
      })

      api.on('update-task', (ev) => {
        if (ev.inProgress) return
        syncTask(String(ev.id))
      })

      api.on('move-task', (ev) => {
        if (ev.inProgress) return
        syncPosition(String(ev.id))
      })
      api.on('indent-task', (ev) => syncPosition(String(ev.id)))

      api.intercept('delete-task', (ev) => {
        if (!canCreate) {
          setError('Seuls le propriétaire et les administrateurs peuvent supprimer des tâches.')
          return false
        }
        const t = api.getTask(ev.id)
        if (t?.data?.length && !window.confirm(`Supprimer « ${t.text} » et ses ${t.data.length} tâche(s) ?`)) return false
      })

      api.on('delete-task', (ev) => {
        const id = String(ev.id)
        // la base supprime en cascade les sous-tâches et les dépendances
        const removed = new Set([id])
        let grew = true
        while (grew) {
          grew = false
          for (const r of rowsRef.current.values()) {
            if (r.parent_id && removed.has(r.parent_id) && !removed.has(r.id)) {
              removed.add(r.id)
              grew = true
            }
          }
        }
        removed.forEach((r) => rowsRef.current.delete(r))
        setTaskCount(rowsRef.current.size)
        depsRef.current = depsRef.current.filter((d) => !removed.has(d.source_id) && !removed.has(d.target_id))
        void persist(() => supabase.from('tasks').delete().eq('id', id))
      })

      // Dépendances : uniquement « fin → début », sans boucle
      api.intercept('add-link', (ev) => {
        if (!canEdit) return false
        const source = String(ev.link.source)
        const target = String(ev.link.target)
        const check = checkDependency(schedTasks(), depsRef.current, source, target)
        if (!check.ok) {
          setError(check.reason)
          return false
        }
        ev.id = linkId(source, target)
        ev.link = { ...ev.link, type: 'e2s' }
      })

      api.on('add-link', (ev) => {
        const source_id = String(ev.link.source)
        const target_id = String(ev.link.target)
        depsRef.current = [...depsRef.current, { source_id, target_id }]
        void persist(() => supabase.from('task_dependencies').insert({ project_id: project.id, source_id, target_id }))
        cascade(source_id)
      })

      api.intercept('update-link', () => false)

      api.on('delete-link', (ev) => {
        const dep = parseLinkId(ev.id)
        if (!dep) return
        depsRef.current = depsRef.current.filter((d) => !(d.source_id === dep.source_id && d.target_id === dep.target_id))
        void persist(() =>
          supabase.from('task_dependencies').delete().eq('source_id', dep.source_id).eq('target_id', dep.target_id),
        )
      })

      // La duplication arrive avec la création rapide (étape 6)
      api.intercept('copy-task', () => false)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canCreate, canEdit, cascade, persist, project.id, syncPosition, syncTask],
  )

  // Données redonnées à SVAR à chaque (re)montage : chargement, zoom, thème.
  // Lecture volontaire des refs : elles contiennent l'état le plus récent, et ce
  // calcul n'a lieu que lorsque le Gantt est reconstruit (version, zoom, thème).
  const data = useMemo(
    // oxlint-disable-next-line react/refs
    () => ({ tasks: toGanttTasks([...rowsRef.current.values()]), links: toGanttLinks(depsRef.current) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, zoom, dark],
  )

  const columns = useMemo(
    () =>
      defaultColumns
        .filter((c) => c.id !== 'add-task' || canCreate)
        .map((c) => (c.id === 'text' ? { ...c, width: 220 } : c)) as IColumnConfig[],
    [canCreate],
  )

  const menuOptions = useMemo(
    () =>
      getMenuOptions()
        .filter((o) => !['cut-task', 'copy-task', 'paste-task'].includes(String(o.id)))
        .filter((o) => canCreate || !['add-task', 'delete-task'].includes(String(o.id))),
    [canCreate],
  )

  const editorItems = useMemo(() => getEditorItems().filter((i) => i.key !== 'details'), [])

  const addTask = (kind: TaskKind) => {
    const api = apiRef.current
    if (!api) return
    void api.exec('add-task', {
      task: { type: svarTypeOf[kind], text: newTitles[kind] },
      // tâche ajoutée dans la phase sélectionnée, ou juste après la tâche sélectionnée
      ...(selected && rowsRef.current.has(selected)
        ? { target: selected, mode: rowsRef.current.get(selected)!.kind === 'phase' && kind !== 'phase' ? ('child' as const) : ('after' as const) }
        : {}),
      select: true,
      show: true,
    })
  }

  const isEmpty = loaded && taskCount === 0
  const Theme = dark ? WillowDark : Willow
  const z = zoomConfig[zoom]

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {canCreate && (
          <>
            <Button onClick={() => addTask('task')}>+ Tâche</Button>
            <Button variant="secondary" onClick={() => addTask('milestone')}>
              ◆ Jalon
            </Button>
            <Button variant="secondary" onClick={() => addTask('phase')}>
              + Phase
            </Button>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <SaveIndicator state={saveState} />
          <div role="group" aria-label="Zoom" className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            {(Object.keys(zoomConfig) as Zoom[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={zoom === k}
                onClick={() => setZoom(k)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  zoom === k ? 'bg-white shadow-sm dark:bg-slate-900' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {zoomConfig[k].label}
              </button>
            ))}
          </div>
          <Button variant="ghost" onClick={() => void apiRef.current?.exec('scroll-chart', { date: new Date() })}>
            Aujourd’hui
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <Alert>{error}</Alert>
          </div>
          <button type="button" onClick={() => setError(null)} className="px-2 py-2 text-sm text-slate-500" aria-label="Fermer le message">
            ✕
          </button>
        </div>
      )}

      {!canEdit && (
        <p className="text-xs text-slate-500">
          {project.archived ? 'Projet archivé : le planning est en lecture seule.' : 'Tu es lecteur : tu peux consulter le planning sans le modifier.'}
        </p>
      )}

      <div className="planea-gantt relative h-[calc(100dvh-17rem)] min-h-96 overflow-hidden rounded-xl ring-1 ring-slate-200 dark:ring-slate-800">
        {!loaded ? (
          <div className="flex h-full items-center justify-center text-brand-600">
            <Spinner />
          </div>
        ) : (
          <Locale words={ganttWords}>
            <Theme fonts={false}>
              <ContextMenu api={api ?? undefined} options={menuOptions}>
                <Gantt
                  key={`${zoom}-${dark}-${version}`}
                  init={init}
                  tasks={data.tasks}
                  links={data.links}
                  columns={columns}
                  scales={z.scales}
                  cellWidth={z.cellWidth}
                  cellHeight={38}
                  scaleHeight={34}
                  highlightTime={highlightTime}
                  readonly={!canEdit}
                  inclusiveEnd
                  {...(isEmpty && project.start_date
                    ? { start: parseDay(project.start_date), end: parseDay(project.end_date ?? addDays(project.start_date, 30)) }
                    : {})}
                />
              </ContextMenu>
              {api && canEdit && <Editor api={api} items={editorItems} />}
            </Theme>
          </Locale>
        )}
        {isEmpty && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-sm text-slate-500">
            {canCreate ? 'Ajoute ta première tâche avec « + Tâche ».' : 'Aucune tâche pour l’instant.'}
          </div>
        )}
      </div>
      <p className="hidden text-xs text-slate-500 sm:block">
        Glisse une barre pour la déplacer, tire ses bords pour changer sa durée. Pour une dépendance, clique sur le rond à droite
        d’une tâche puis sur le rond à gauche de la suivante. Double-clic pour modifier, clic droit pour plus d’options.
      </p>
    </div>
  )
}

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === 'idle') return null
  const text = { saving: 'Enregistrement…', saved: 'Enregistré', error: 'Erreur d’enregistrement' }[state]
  const color = state === 'error' ? 'text-red-600' : 'text-slate-500'
  return (
    <span role="status" className={`text-xs ${color}`}>
      {text}
    </span>
  )
}
