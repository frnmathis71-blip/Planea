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
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { CommentPanel } from '../components/comments/CommentPanel'
import { ExportMenu } from '../export/ExportMenu'
import type { ExportInput } from '../export/model'
import { Alert, Button, Spinner } from '../components/ui'
import type { Comment, Project, ProjectRole, Task, TaskKind } from '../lib/database.types'
import type { MemberWithProfile } from '../lib/useProject'
import { formatDate, frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'
import { useIsDark } from '../lib/useIsDark'
import type { DbChange, ProjectRealtime, RealtimeEvent } from '../lib/useProjectRealtime'
import { criticalPath, criticalStyles, formatDays, planVariance, varianceStyles } from './analysis'
import { addDays, diffDays, formatDay, parseDay, today } from './dates'
import { duplicateTree } from './duplicate'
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
  toGanttTask,
  toGanttTasks,
  type Dependency,
} from './mapping'
import { editingLabel, peerStyles } from './peerStyles'
import { QuickAdd, type QuickAddValue } from './QuickAdd'
import { diffTask, placementOf, resyncPlan, subtreeOf } from './remote'
import { highlightTime, zoomConfig, type Zoom } from './scales'
import { checkDependency, shiftSuccessors, type SchedTask } from './schedule'
import { useGridKeyboard } from './useGridKeyboard'

/** Tâches du même niveau que `id` (getBranch renvoie la fratrie, pas les enfants). */
function siblingsOf(api: IApi, id: string): ITask[] {
  return api.getStores().data.getState().tasks.getBranch(id) ?? []
}

const isUuid = (id: unknown) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

/** Les changements venus des autres membres passent par SVAR avec `remote: true` : on ne les réenregistre pas. */
const isRemote = (ev: unknown) => !!(ev as { remote?: boolean } | null)?.remote

/** Commentaires du projet, regroupés par tâche (pour les compteurs 💬). */
function groupComments(rows: Pick<Comment, 'id' | 'task_id'>[]) {
  const byTask = new Map<string, Set<string>>()
  for (const c of rows) {
    if (!byTask.has(c.task_id)) byTask.set(c.task_id, new Set())
    byTask.get(c.task_id)!.add(c.id)
  }
  return byTask
}

/** Au-delà, une resynchronisation recharge simplement tout le Gantt. */
const RESYNC_REBUILD_LIMIT = 40

const svarTypeOf: Record<TaskKind, string> = { task: 'task', milestone: 'milestone', phase: 'summary' }
const newTitles: Record<TaskKind, string> = { task: 'Nouvelle tâche', milestone: 'Nouveau jalon', phase: 'Nouvelle phase' }

export function ProjectGantt({
  project,
  myRole,
  members,
  realtime,
}: {
  project: Project
  myRole: ProjectRole
  members: MemberWithProfile[]
  realtime?: ProjectRealtime
}) {
  const { user } = useAuth()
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
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const containerRef = useRef<HTMLDivElement>(null)
  const loadedRef = useRef(false)
  // Les membres sont rechargés à chaque changement d'équipe : on ne reconstruit
  // le Gantt (colonne « Responsable ») que si les noms changent vraiment.
  const membersKey = members.map((m) => `${m.user_id}:${m.profile?.pseudo ?? ''}`).join('|')
  // ce que je suis en train de modifier : fiche ouverte, cellule en saisie, barre en cours de glisser
  const [sidebarEditing, setSidebarEditing] = useState<string | null>(null)
  const [cellEditing, setCellEditing] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  // commentaires : identifiants par tâche (compteur de la colonne 💬), tâche dont le fil est ouvert
  const commentsRef = useRef(new Map<string, Set<string>>())
  const [commentTask, setCommentTask] = useState<string | null>(null)
  const commentTaskRef = useRef<string | null>(null)
  const [panelTick, setPanelTick] = useState(0)
  // filtre « Mes tâches »
  const [mine, setMine] = useState(false)
  // analyse affichée par-dessus le planning
  const [view, setView] = useState<'none' | 'critical' | 'variance'>('none')
  const [planTick, setPlanTick] = useState(0)
  const [rebaselining, setRebaselining] = useState(false)
  const [myCount, setMyCount] = useState<number | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()

  const load = useCallback(async () => {
    const [tasksRes, depsRes, commentsRes] = await Promise.all([
      supabase.from('tasks').select('*').eq('project_id', project.id),
      supabase.from('task_dependencies').select('source_id, target_id').eq('project_id', project.id),
      supabase.from('comments').select('id, task_id').eq('project_id', project.id),
    ])
    const err = tasksRes.error ?? depsRes.error
    if (err) {
      setError(frenchError(err.message))
      return
    }
    rowsRef.current = new Map((tasksRes.data ?? []).map((t) => [t.id, t]))
    depsRef.current = depsRes.data ?? []
    // les compteurs de commentaires sont un bonus : une erreur ici ne bloque pas le planning
    commentsRef.current = groupComments(commentsRes.data ?? [])
    setTaskCount(rowsRef.current.size)
    loadedRef.current = true
    setLoaded(true)
    setVersion((v) => v + 1)
  }, [project.id])

  useEffect(() => {
    void load()
  }, [load])

  // ---------------------------------------------------------------- sauvegarde
  // Les écritures passent par une file : elles partent dans l'ordre où elles ont
  // été faites (une dépendance n'est jamais envoyée avant les tâches qu'elle relie).
  const persist = useCallback(
    (op: () => PromiseLike<{ error: { message: string } | null }>) => {
      pending.current++
      setSaveState('saving')
      const run = queue.current.then(async () => {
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
      })
      queue.current = run.catch(() => false)
      return run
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
      api.on('show-editor', (ev) => setSidebarEditing(ev.id ? String(ev.id) : null))
      api.on('drag-task', (ev) => setDragging(ev.inProgress ? String(ev.id) : null))

      api.intercept('add-task', (ev) => {
        if (isRemote(ev)) return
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
        if (isRemote(ev)) return
        const id = String(ev.id)
        const svarTask = api.getTask(id)
        if (!svarTask) return
        const patch = fromGanttTask(svarTask)
        const now = new Date().toISOString()
        const row: Task = {
          ...patch,
          id,
          project_id: project.id,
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
        if (ev.inProgress || isRemote(ev)) return
        syncTask(String(ev.id))
      })

      api.on('move-task', (ev) => {
        if (ev.inProgress || isRemote(ev)) return
        syncPosition(String(ev.id))
      })
      api.on('indent-task', (ev) => syncPosition(String(ev.id)))

      api.intercept('delete-task', (ev) => {
        if (isRemote(ev)) return
        if (!canCreate) {
          setError('Seuls le propriétaire et les administrateurs peuvent supprimer des tâches.')
          return false
        }
        const t = api.getTask(ev.id)
        if (t?.data?.length && !window.confirm(`Supprimer « ${t.text} » et ses ${t.data.length} tâche(s) ?`)) return false
      })

      api.on('delete-task', (ev) => {
        if (isRemote(ev)) return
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
        const source = String(ev.link.source)
        const target = String(ev.link.target)
        if (isRemote(ev)) {
          ev.id = linkId(source, target)
          return
        }
        if (!canEdit) return false
        const check = checkDependency(schedTasks(), depsRef.current, source, target)
        if (!check.ok) {
          setError(check.reason)
          return false
        }
        ev.id = linkId(source, target)
        ev.link = { ...ev.link, type: 'e2s' }
      })

      api.on('add-link', (ev) => {
        if (isRemote(ev)) return
        const source_id = String(ev.link.source)
        const target_id = String(ev.link.target)
        depsRef.current = [...depsRef.current, { source_id, target_id }]
        void persist(() => supabase.from('task_dependencies').insert({ project_id: project.id, source_id, target_id }))
        cascade(source_id)
      })

      api.intercept('update-link', () => false)

      api.on('delete-link', (ev) => {
        if (isRemote(ev)) return
        const dep = parseLinkId(ev.id)
        if (!dep) return
        depsRef.current = depsRef.current.filter((d) => !(d.source_id === dep.source_id && d.target_id === dep.target_id))
        void persist(() =>
          supabase.from('task_dependencies').delete().eq('source_id', dep.source_id).eq('target_id', dep.target_id),
        )
      })

      // Copier / coller de SVAR désactivés : on passe par « Dupliquer »
      api.intercept('copy-task', () => false)
      // Raccourcis d'origine de SVAR : Ctrl+D supprime (on le réserve à « Dupliquer »)
      // et Retour arrière supprime sans confirmation. On demande confirmation.
      api.intercept('hotkey', (ev) => {
        const key = String((ev as { key?: string }).key ?? '')
        if (key === 'ctrl+d' || key === 'meta+d') return false
        if (key === 'backspace') {
          const sel = (api.getState()._selected ?? []) as { id: unknown; text?: string }[]
          if (sel.length !== 1 || !canCreate) return false
          if (window.confirm(`Supprimer « ${sel[0].text ?? 'cette tâche'} » ?`)) void api.exec('delete-task', { id: sel[0].id as string })
          return false
        }
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canCreate, canEdit, cascade, persist, project.id, syncPosition, syncTask],
  )

  // Données redonnées à SVAR à chaque (re)montage : chargement, zoom, thème.
  // Lecture volontaire des refs : elles contiennent l'état le plus récent, et ce
  // calcul n'a lieu que lorsque le Gantt est reconstruit (version, zoom, thème).
  /* oxlint-disable react/refs */
  const data = useMemo(
    () => ({
      tasks: toGanttTasks([...rowsRef.current.values()]).map((t) => ({ ...t, comments: commentsRef.current.get(String(t.id))?.size ?? 0 })),
      links: toGanttLinks(depsRef.current),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, zoom, dark, canEdit, canCreate, membersKey],
  )
  /* oxlint-enable react/refs */

  // ------------------------------------------------- modifications des autres
  // Chaque changement reçu met d'abord à jour rowsRef/depsRef, puis SVAR avec
  // `remote: true`. Les gestionnaires ci-dessus voient donc qu'il n'y a rien à
  // enregistrer. Règle de conflit : la dernière modification enregistrée gagne.
  const rebuild = useCallback(() => setVersion((v) => v + 1), [])

  const shown = useCallback((id: string) => {
    try {
      return !!apiRef.current?.getTask(id)
    } catch {
      return false
    }
  }, [])

  const applyUpsert = useCallback(
    async (rec: Task) => {
      if (rec.project_id && rec.project_id !== project.id) return
      const api = apiRef.current
      const prev = rowsRef.current.get(rec.id)
      const next = { ...prev, ...rec } as Task
      rowsRef.current.set(rec.id, next)
      if (!api) return
      if (prev && shown(rec.id)) {
        const d = diffTask(prev, next)
        if (d.same) return // écho de ma propre modification
        if (d.position) {
          const where = placementOf(rowsRef.current.values(), next, (id) => id === rec.id || shown(id))
          if (!where?.target) return rebuild()
          await api.exec('move-task', { id: rec.id, target: where.target, mode: where.mode, remote: true } as never)
        }
        if (d.display) {
          const { text, type, start, end, progress, assignee } = toGanttTask(next)
          await api.exec('update-task', { id: rec.id, task: { text, type, start, end, progress, assignee }, remote: true } as never)
        }
        return
      }
      // nouvelle tâche
      setTaskCount(rowsRef.current.size)
      const where = placementOf(rowsRef.current.values(), next, (id) => id === rec.id || shown(id))
      if (!where) return rebuild()
      const task = toGanttTask(next)
      delete task.parent
      await api.exec('add-task', { task, ...where, remote: true } as never)
    },
    [project.id, rebuild, shown],
  )

  const applyDelete = useCallback(
    async (id: string) => {
      if (!rowsRef.current.has(id)) return // déjà supprimée ici (écho, ou phase parente)
      const ids = subtreeOf(rowsRef.current.values(), id)
      ids.forEach((r) => rowsRef.current.delete(r))
      depsRef.current = depsRef.current.filter((d) => !ids.has(d.source_id) && !ids.has(d.target_id))
      setTaskCount(rowsRef.current.size)
      if (apiRef.current && shown(id)) await apiRef.current.exec('delete-task', { id, remote: true } as never)
    },
    [shown],
  )

  const applyDep = useCallback(
    async (dep: Dependency, add: boolean) => {
      const exists = depsRef.current.some((d) => d.source_id === dep.source_id && d.target_id === dep.target_id)
      if (exists === add) return
      depsRef.current = add
        ? [...depsRef.current, { source_id: dep.source_id, target_id: dep.target_id }]
        : depsRef.current.filter((d) => !(d.source_id === dep.source_id && d.target_id === dep.target_id))
      const api = apiRef.current
      if (!api || !shown(dep.source_id) || !shown(dep.target_id)) return
      const id = linkId(dep.source_id, dep.target_id)
      if (add) await api.exec('add-link', { id, link: { id, source: dep.source_id, target: dep.target_id, type: 'e2s' }, remote: true } as never)
      else await api.exec('delete-link', { id, remote: true } as never)
    },
    [shown],
  )

  /** Remet le Gantt d'accord avec la base (ouverture du canal, retour du réseau). */
  const resync = useCallback(async () => {
    if (!loadedRef.current) return
    await queue.current // mes propres écritures d'abord
    const [tasksRes, depsRes, commentsRes] = await Promise.all([
      supabase.from('tasks').select('*').eq('project_id', project.id),
      supabase.from('task_dependencies').select('source_id, target_id').eq('project_id', project.id),
      supabase.from('comments').select('id, task_id').eq('project_id', project.id),
    ])
    if (tasksRes.error || depsRes.error) return
    if (!commentsRes.error) {
      const before = commentsRef.current
      const after = groupComments(commentsRes.data ?? [])
      commentsRef.current = after
      for (const id of new Set([...before.keys(), ...after.keys()])) {
        const n = after.get(id)?.size ?? 0
        if (n !== (before.get(id)?.size ?? 0) && shown(id)) await apiRef.current?.exec('update-task', { id, task: { comments: n }, remote: true } as never)
      }
    }
    const plan = resyncPlan(rowsRef.current, tasksRes.data ?? [], depsRef.current, depsRes.data ?? [])
    const size = plan.upserts.length + plan.deletes.length + plan.addDeps.length + plan.removeDeps.length
    if (size === 0) return
    if (size > RESYNC_REBUILD_LIMIT) {
      rowsRef.current = new Map((tasksRes.data ?? []).map((t) => [t.id, t]))
      depsRef.current = depsRes.data ?? []
      setTaskCount(rowsRef.current.size)
      return rebuild()
    }
    for (const id of plan.deletes) await applyDelete(id)
    for (const d of plan.removeDeps) await applyDep(d, false)
    for (const t of plan.upserts) await applyUpsert(t)
    for (const d of plan.addDeps) await applyDep(d, true)
  }, [applyDelete, applyDep, applyUpsert, project.id, rebuild, shown])

  /** Met à jour le compteur 💬 d'une tâche (mes commentaires, ou ceux reçus en direct). */
  const countComment = useCallback(
    async (c: Pick<Comment, 'id' | 'task_id'>, added: boolean) => {
      // une suppression reçue en direct peut ne porter que l'identifiant : on retrouve la tâche
      let taskId = c.task_id
      if (!taskId) for (const [tid, ids] of commentsRef.current) if (ids.has(c.id)) taskId = tid
      if (!taskId) return
      const ids = commentsRef.current.get(taskId) ?? new Set<string>()
      if (added === ids.has(c.id)) return // déjà compté (écho de mon propre commentaire)
      if (added) ids.add(c.id)
      else ids.delete(c.id)
      commentsRef.current.set(taskId, ids)
      if (shown(taskId)) await apiRef.current?.exec('update-task', { id: taskId, task: { comments: ids.size }, remote: true } as never)
    },
    [shown],
  )

  const handleRemote = useCallback(
    async (ev: RealtimeEvent) => {
      if (ev.kind === 'resync') return resync()
      const c: DbChange = ev.change
      if (c.table === 'tasks') {
        if (c.op === 'DELETE') {
          if (c.old?.id) await applyDelete(String(c.old.id))
        } else if (c.record) await applyUpsert(c.record as unknown as Task)
      } else if (c.table === 'task_dependencies') {
        const row = (c.op === 'DELETE' ? c.old : c.record) as Dependency | null
        if (row?.source_id && row.target_id) await applyDep(row, c.op !== 'DELETE')
      } else if (c.table === 'comments') {
        const row = (c.op === 'DELETE' ? c.old : c.record) as Pick<Comment, 'id' | 'task_id'> | null
        if (row?.id) await countComment(row, c.op !== 'DELETE')
      }
    },
    [applyDelete, applyDep, applyUpsert, countComment, resync],
  )

  // Les changements reçus sont appliqués un par un, dans l'ordre d'arrivée.
  const remoteChain = useRef<Promise<unknown>>(Promise.resolve())
  const listen = realtime?.listen
  useEffect(() => {
    if (!listen) return
    return listen((ev) => {
      remoteChain.current = remoteChain.current.then(() => handleRemote(ev)).catch((e) => console.error(e))
    })
  }, [handleRemote, listen])

  // ------------------------------------------------- ma présence
  useEffect(() => {
    if (!api) return
    let alive = true
    const tableApi = api as unknown as { getTable: (wait: boolean) => Promise<IApi | null> }
    void tableApi.getTable(true).then((table) => {
      if (!alive || !table) return
      table.on('open-editor', (ev: { id?: unknown }) => setCellEditing(ev?.id != null ? String(ev.id) : null))
      table.on('close-editor', () => setCellEditing(null))
    })
    return () => {
      alive = false
    }
  }, [api])

  const setActivity = realtime?.setActivity
  const editingNow = cellEditing ?? sidebarEditing ?? dragging
  useEffect(() => {
    setActivity?.({ selected, editing: canEdit ? editingNow : null })
  }, [canEdit, editingNow, selected, setActivity])
  useEffect(() => () => setActivity?.({ selected: null, editing: null }), [setActivity])

  // ------------------------------------------------- présence des autres
  const others = useMemo(() => (realtime?.online ?? []).filter((p) => p.userId !== user?.id), [realtime?.online, user?.id])
  const infoOf = useCallback(
    (userId: string) => {
      const m = members.find((x) => x.user_id === userId)
      return m ? { name: m.profile?.pseudo ?? 'Membre', color: m.profile?.color ?? '#64748b' } : undefined
    },
    [members],
  )
  const presenceCss = useMemo(() => peerStyles(others, infoOf), [infoOf, others])

  // ------------------------------------------------- chemin critique / prévu-réalisé
  // recalcul après chaque modification (la mienne ou celle d'un autre membre)
  const listenRealtime = realtime?.listen
  useEffect(() => {
    if (!api || view === 'none') return
    let timer = 0
    const later = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => setPlanTick((t) => t + 1), 80)
    }
    const tag = Symbol('analysis')
    for (const name of ['update-task', 'add-task', 'delete-task', 'move-task', 'add-link', 'delete-link']) api.on(name as never, later, { tag })
    const off = listenRealtime?.(later)
    return () => {
      clearTimeout(timer)
      api.detach(tag)
      off?.()
    }
  }, [api, view, listenRealtime])

  /* oxlint-disable react/refs */
  const analysis = useMemo(() => {
    if (view === 'none' || !loaded) return null
    const rows = [...rowsRef.current.values()]
    if (view === 'critical') {
      const cp = criticalPath(rows, depsRef.current)
      return { kind: 'critical' as const, css: criticalStyles(cp, rows), cp }
    }
    const v = planVariance(rows)
    return { kind: 'variance' as const, css: varianceStyles(v, rows), v }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, loaded, version, planTick])
  /* oxlint-enable react/refs */

  async function rebaseline() {
    if (!window.confirm('Les dates actuelles de toutes les tâches deviennent les nouvelles dates prévues. L’ancienne référence sera perdue. Continuer ?')) return
    setRebaselining(true)
    const { error } = await supabase.rpc('rebaseline_project', { p_project: project.id })
    setRebaselining(false)
    if (error) return setError(frenchError(error.message))
    await load()
  }
  const editorsOfSelected = useMemo(
    () => others.filter((p) => selected && p.editing === selected).map((p) => infoOf(p.userId)?.name).filter((n): n is string => !!n),
    [infoOf, others, selected],
  )

  // ------------------------------------------------------------- création
  /** Où placer une nouvelle tâche : dans la phase sélectionnée, après la tâche sélectionnée, sinon à la fin. */
  const placement = (kind: TaskKind) => {
    const sel = selected ? rowsRef.current.get(selected) : undefined
    if (!sel) return {}
    return { target: sel.id, mode: sel.kind === 'phase' && kind !== 'phase' ? ('child' as const) : ('after' as const) }
  }

  const createTask = useCallback(
    async (kind: TaskKind, values: { title?: string; start?: string; end?: string } = {}, where: Record<string, unknown> = {}) => {
      const api = apiRef.current
      if (!api) return null
      const id = crypto.randomUUID()
      const start = values.start ? parseDay(values.start) : undefined
      await api.exec('add-task', {
        task: {
          id,
          type: svarTypeOf[kind],
          text: values.title || newTitles[kind],
          ...(start ? { start, end: kind === 'milestone' ? start : parseDay(addDays(values.end ?? values.start!, 1)) } : {}),
        },
        ...where,
        select: true,
        show: true,
      })
      return rowsRef.current.get(id) ?? null
    },
    [],
  )

  const addTask = (kind: TaskKind) => void createTask(kind, {}, placement(kind))

  /** Saisie rapide : renvoie la tâche créée pour enchaîner la suivante. */
  const quickAdd = async (v: QuickAddValue) => {
    const kind: TaskKind = v.duration === 0 ? 'milestone' : 'task'
    const end = addDays(v.start, Math.max(1, v.duration) - 1)
    return createTask(kind, { title: v.title, start: v.start, end }, placement(kind))
  }

  /** Duplique une tâche, ou une phase avec ses sous-tâches et ses dépendances internes. */
  const duplicate = useCallback(async (id: string) => {
    const api = apiRef.current
    if (!api || !rowsRef.current.has(id)) return
    const plan = duplicateTree([...rowsRef.current.values()], depsRef.current, id, () => crypto.randomUUID())
    if (!plan) return
    for (const [i, t] of plan.tasks.entries()) {
      const task = { ...toGanttTask(t), open: true }
      delete task.parent
      await api.exec(
        'add-task',
        i === 0 ? { task, target: id, mode: 'after', select: true, show: true } : { task, target: t.parent_id!, mode: 'child', select: false },
      )
    }
    for (const d of plan.deps) {
      await api.exec('add-link', { link: { source: d.source_id, target: d.target_id, type: 'e2s' } })
    }
  }, [])

  // Raccourci clavier Ctrl+D / Cmd+D : dupliquer la tâche sélectionnée
  useEffect(() => {
    if (!canCreate) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selected) {
        const target = e.target as HTMLElement
        if (target.closest('input, textarea, [contenteditable]')) return
        e.preventDefault()
        e.stopPropagation()
        void duplicate(selected)
      }
    }
    // phase de capture : passe avant les raccourcis de SVAR
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [canCreate, duplicate, selected])

  // Glisser sur une ligne vide du diagramme : dessine une nouvelle tâche
  useEffect(() => {
    const root = containerRef.current
    if (!api || !root || !canCreate) return
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === 'touch') return
      const el = e.target as Element
      const area = el.closest('.wx-area')
      if (!area || el.closest('.wx-bar, .wx-link, .wx-line, .wx-progress-marker')) return
      const state = api.getState()
      const scales = state._scales
      const rowHeight = state.cellHeight ?? 38
      const rows = state._tasks?.length ?? 0
      if (!scales) return
      const rect = area.getBoundingClientRect()
      // seulement sous la dernière tâche : on ne dessine pas sur une ligne occupée
      if (e.clientY - rect.top < rows * rowHeight) return
      const days = diffDays(formatDay(scales.start), formatDay(scales.end))
      const pxPerDay = scales.width / Math.max(1, days)
      const dayAt = (clientX: number) => Math.max(0, Math.floor((clientX - rect.left) / pxPerDay))
      const startDay = dayAt(e.clientX)

      const ghost = document.createElement('div')
      ghost.className = 'planea-ghost-bar'
      Object.assign(ghost.style, { top: `${rows * rowHeight + 4}px`, height: `${rowHeight - 8}px`, left: `${startDay * pxPerDay}px`, width: `${pxPerDay}px` })
      area.appendChild(ghost)
      let endDay = startDay
      let moved = false

      const onMove = (ev: PointerEvent) => {
        if (Math.abs(ev.clientX - e.clientX) > 6) moved = true
        endDay = dayAt(ev.clientX)
        const from = Math.min(startDay, endDay)
        const to = Math.max(startDay, endDay)
        ghost.style.left = `${from * pxPerDay}px`
        ghost.style.width = `${(to - from + 1) * pxPerDay}px`
      }
      const onUp = () => {
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerup', onUp)
        ghost.remove()
        if (!moved) return
        const base = formatDay(scales.start)
        const from = addDays(base, Math.min(startDay, endDay))
        const to = addDays(base, Math.max(startDay, endDay))
        void createTask('task', { start: from, end: to }).then((row) => {
          if (row) void api.exec('show-editor', { id: row.id })
        })
      }
      document.addEventListener('pointermove', onMove)
      document.addEventListener('pointerup', onUp)
      e.preventDefault()
    }
    root.addEventListener('pointerdown', onDown)
    return () => root.removeEventListener('pointerdown', onDown)
  }, [api, canCreate, createTask])

  // ------------------------------------------------- commentaires
  const openComments = useCallback((id: string) => {
    commentTaskRef.current = id
    setCommentTask(id)
  }, [])
  const closeComments = useCallback(() => {
    commentTaskRef.current = null
    setCommentTask(null)
  }, [])
  // relu quand la tâche change (titre, dates, suppression) : voir panelTick
  const panelTask = useMemo(
    // oxlint-disable-next-line react/refs
    () => (commentTask ? (rowsRef.current.get(commentTask) ?? null) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commentTask, panelTick],
  )
  const onCommentChange = useCallback((c: Pick<Comment, 'id' | 'task_id'>, added: boolean) => void countComment(c, added), [countComment])

  // le titre et les dates du panneau suivent les modifications de la tâche (les miennes comme celles des autres)
  useEffect(() => {
    if (!api) return
    const bump = (ev: { id?: unknown }) => {
      if (ev?.id != null && String(ev.id) === commentTaskRef.current) setTimeout(() => setPanelTick((t) => t + 1))
    }
    const tag = Symbol('comments-panel')
    api.on('update-task', bump, { tag })
    api.on('delete-task', bump, { tag })
    return () => api.detach(tag)
  }, [api])

  // lien d'une notification : /projets/<id>?tache=<id>
  const linkedTask = searchParams.get('tache')
  useEffect(() => {
    if (!linkedTask || !loaded || !api) return
    const row = rowsRef.current.get(linkedTask)
    if (row) {
      if (mine && row.assignee_id !== user?.id) setMine(false)
      void api.exec('select-task', { id: linkedTask, show: true })
      openComments(linkedTask)
    } else {
      setError('Cette tâche n’existe plus.')
    }
    setSearchParams(
      (p) => {
        p.delete('tache')
        return p
      },
      { replace: true },
    )
  }, [api, linkedTask, loaded, mine, openComments, setSearchParams, user?.id])

  // ------------------------------------------------- filtre « Mes tâches »
  useEffect(() => {
    if (!api) return
    const me = user?.id
    let timer = 0
    const apply = () => {
      if (!mine || !me) {
        setMyCount(null)
        void api.exec('filter-tasks', {} as never)
        return
      }
      let n = 0
      for (const r of rowsRef.current.values()) if (r.assignee_id === me) n++
      setMyCount(n)
      // les phases parentes restent affichées pour situer la tâche
      void api.exec('filter-tasks', { filter: (t: ITask) => t.assignee === me, open: true } as never)
    }
    apply()
    if (!mine) return
    // une tâche réattribuée, ajoutée ou supprimée : on refiltre
    const later = () => {
      clearTimeout(timer)
      timer = window.setTimeout(apply, 50)
    }
    const tag = Symbol('mine-filter')
    api.on(
      'update-task',
      (ev: { task?: Partial<ITask> }) => {
        if (ev.task && 'assignee' in ev.task) later()
      },
      { tag },
    )
    api.on('add-task', later, { tag })
    api.on('delete-task', later, { tag })
    return () => {
      clearTimeout(timer)
      api.detach(tag)
    }
  }, [api, mine, user?.id])

  // ------------------------------------------------- tableau éditable (grille)
  const memberOptions = useMemo(
    () => [{ id: '', label: '—' }, ...members.map((m) => ({ id: m.user_id, label: m.profile?.pseudo ?? 'Membre' }))],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [membersKey],
  )

  // téléphone : seulement le nom, la durée et les commentaires, pour laisser la place au nom
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 639px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  const columns = useMemo((): IColumnConfig[] => {
    const shortDate = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' })
    const pseudo = (id: string) => memberOptions.find((o) => o.id === id)?.label ?? '—'
    const editable = canEdit
    const cols: IColumnConfig[] = [
      { id: 'text', header: 'Tâche', flexgrow: 1, width: 190, editor: editable ? 'text' : undefined },
      { id: 'start', header: 'Début', width: 84, align: 'center', editor: editable ? 'datepicker' : undefined, template: (v: Date) => (v ? shortDate.format(v) : '') },
      {
        id: 'end',
        header: 'Fin',
        width: 84,
        align: 'center',
        editor: editable ? 'datepicker' : undefined,
        // SVAR passe ici la fin exclusive (lendemain) : on affiche le dernier jour inclus.
        // L'édition, elle, passe déjà par la conversion « fin incluse » de SVAR.
        template: (v: Date, row: ITask) =>
          v && row.type !== 'milestone' ? shortDate.format(new Date(v.getFullYear(), v.getMonth(), v.getDate() - 1)) : '',
      },
      { id: 'duration', header: 'Durée', width: 78, align: 'center', editor: editable ? 'text' : undefined, template: (v: number) => (v ? `${v} j` : '—') },
      {
        id: 'assignee',
        header: 'Responsable',
        width: 128,
        editor: editable ? { type: 'richselect', config: { options: memberOptions } } : undefined,
        options: memberOptions,
        template: (v: string) => (v ? pseudo(v) : '—'),
      },
      { id: 'progress', header: '%', width: 56, align: 'center', editor: editable ? 'text' : undefined, template: (v: number) => `${Math.round(v ?? 0)} %` },
      // clic ou Entrée : ouvre le fil de commentaires
      { id: 'comments', header: '💬', width: 48, align: 'center', template: (v: number) => (v ? String(v) : '') },
    ]
    // colonne remplie par les règles CSS de l'analyse (voir analysis.ts)
    if (view === 'critical') cols.splice(cols.length - 1, 0, { id: 'slack', header: 'Marge', width: 80, align: 'center', template: () => '' })
    if (view === 'variance') cols.splice(cols.length - 1, 0, { id: 'slip', header: 'Écart', width: 80, align: 'center', template: () => '' })
    if (canCreate) cols.push(defaultColumns.find((c) => c.id === 'add-task') as IColumnConfig)
    return narrow ? cols.filter((c) => ['text', 'duration', 'slack', 'slip', 'comments', 'add-task'].includes(String(c.id))).map((c) => (c.id === 'text' ? { ...c, width: 150 } : c)) : cols
  }, [canCreate, canEdit, memberOptions, narrow, view])

  // oxlint signale à tort les gestionnaires du menu (ils ne lisent les refs qu'au clic)
  /* oxlint-disable react/refs */
  const menuOptions = useMemo(() => {
    const all = getMenuOptions().filter((o) => !['cut-task', 'copy-task', 'paste-task'].includes(String(o.id)))
    const commentsItem = {
      id: 'comments-task',
      text: 'Commentaires',
      icon: 'wxi-edit',
      handler: (ev: { context?: { id?: unknown } }) => {
        if (ev.context?.id) openComments(String(ev.context.id))
      },
    } as (typeof all)[number]
    // un lecteur (ou un projet archivé) ne peut que commenter
    if (!canEdit) return [commentsItem]
    const opts = [commentsItem, ...all]
    if (!canCreate) return opts.filter((o) => !['add-task', 'delete-task'].includes(String(o.id)))
    // « Dupliquer » juste après « Modifier »
    const at = opts.findIndex((o) => o.id === 'edit-task') + 1
    opts.splice(at, 0, {
      id: 'duplicate-task',
      text: 'Dupliquer',
      icon: 'wxi-content-copy',
      subtext: 'Ctrl+D',
      handler: (ev: { context?: { id?: unknown } }) => {
        if (ev.context?.id) void duplicate(String(ev.context.id))
      },
    } as (typeof opts)[number])
    return opts
  }, [canCreate, canEdit, duplicate, openComments])
  /* oxlint-enable react/refs */

  const gridColumnIds = useMemo(() => columns.map((c) => String(c.id)).filter((id) => id !== 'add-task'), [columns])
  const activateCell = useCallback(
    (row: string, col: string) => {
      if (col !== 'comments') return false
      openComments(row)
      return true
    },
    [openComments],
  )
  useGridKeyboard(api, containerRef, gridColumnIds, canEdit, activateCell)

  // clic sur une cellule 💬 : ouvre le fil
  useEffect(() => {
    const root = containerRef.current
    if (!root || !api) return
    const onClick = (e: MouseEvent) => {
      const cell = (e.target as HTMLElement).closest('.wx-cell[data-col-id=":comments"], .wx-cell[data-col-id="comments"]')
      const id = cell?.closest<HTMLElement>('.wx-row')?.dataset.id
      if (id) openComments(id.replace(/^:/, ''))
    }
    root.addEventListener('click', onClick)
    return () => root.removeEventListener('click', onClick)
  }, [api, openComments])

  const editorItems = useMemo(() => getEditorItems().filter((i) => i.key !== 'details'), [])

  const nextQuickStart = () => {
    // la saisie rapide enchaîne : la tâche suivante commence après la dernière tâche du planning
    let last = ''
    for (const r of rowsRef.current.values()) if (r.kind !== 'phase' && r.end_date > last) last = r.end_date
    return last ? addDays(last, 1) : (project.start_date && project.start_date > today() ? project.start_date : today())
  }

  // ------------------------------------------------- export
  const exportInput = useCallback(
    (): ExportInput => ({
      project,
      tasks: [...rowsRef.current.values()],
      deps: depsRef.current,
      members: members.map((m) => ({ userId: m.user_id, name: m.profile?.pseudo ?? 'Membre', role: m.role, color: m.profile?.color ?? '#64748b' })),
      commentCounts: new Map([...commentsRef.current].map(([id, set]) => [id, set.size])),
      today: today(),
    }),
    [members, project],
  )
  const exportComments = useCallback(async () => {
    const { data, error } = await supabase
      .from('comments')
      .select('task_id, author_id, body, created_at')
      .eq('project_id', project.id)
      .order('created_at', { ascending: true })
    if (error) throw new Error(error.message)
    const name = new Map(members.map((m) => [m.user_id, m.profile?.pseudo ?? 'Membre']))
    return (data ?? []).map((c) => ({ task_id: c.task_id, body: c.body, created_at: c.created_at, author: (c.author_id && name.get(c.author_id)) || 'Ancien membre' }))
  }, [members, project.id])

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
            <Button variant="ghost" onClick={() => selected && void duplicate(selected)} disabled={!selected} title="Dupliquer la tâche sélectionnée (Ctrl+D)">
              Dupliquer
            </Button>
          </>
        )}
        <Button variant="ghost" onClick={() => selected && openComments(selected)} disabled={!selected} title="Commentaires de la tâche sélectionnée">
          💬 Commentaires
        </Button>
        <button
          type="button"
          aria-pressed={mine}
          onClick={() => setMine((v) => !v)}
          className={`rounded-lg px-3 py-2 text-sm font-medium ring-1 ${
            mine
              ? 'bg-brand-600 text-white ring-brand-600'
              : 'text-slate-700 ring-slate-300 hover:bg-slate-50 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-800'
          }`}
        >
          Mes tâches
        </button>
        <label className="inline-flex items-center gap-2 text-sm">
          <span className="sr-only sm:not-sr-only sm:text-slate-500">Afficher</span>
          <select
            value={view}
            onChange={(e) => setView(e.target.value as typeof view)}
            className="min-h-10 rounded-lg border-0 bg-white py-2 pr-8 pl-3 text-sm ring-1 ring-slate-300 focus:ring-2 focus:ring-brand-500 dark:bg-slate-900 dark:ring-slate-700"
          >
            <option value="none">Planning simple</option>
            <option value="critical">Chemin critique</option>
            <option value="variance">Prévu / réalisé</option>
          </select>
        </label>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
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
          {loaded && <ExportMenu getInput={exportInput} loadComments={exportComments} onError={setError} />}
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

      {canCreate && <QuickAdd defaultStart={nextQuickStart} onAdd={quickAdd} />}

      {editorsOfSelected.length > 0 && (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900">
          {editingLabel(editorsOfSelected).replace('…', '')} cette tâche en ce moment. Si vous changez la même chose,
          la dernière modification enregistrée l’emporte.
        </p>
      )}
      {presenceCss && <style>{presenceCss}</style>}
      {analysis?.css && <style>{analysis.css}</style>}
      {analysis?.kind === 'critical' && (
        <p role="status" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-red-200 dark:bg-red-950/40 dark:text-red-100 dark:ring-red-900">
          {analysis.cp.projectEnd ? (
            <>
              Fin du projet : <strong>{formatDate(analysis.cp.projectEnd)}</strong>.{' '}
              {analysis.cp.critical.size === 0 ? (
                'Plus aucune tâche critique : tout ce qui reste à faire a de la marge.'
              ) : (
                <>
                  <strong>
                    {analysis.cp.critical.size} tâche{analysis.cp.critical.size > 1 ? 's' : ''} critique{analysis.cp.critical.size > 1 ? 's' : ''}
                  </strong>{' '}
                  en rouge : un jour de retard sur l’une d’elles repousse d’autant la fin du projet. La colonne « Marge » indique de combien les autres peuvent glisser.
                </>
              )}
            </>
          ) : (
            'Ajoute des tâches et relie-les par des dépendances pour voir le chemin critique.'
          )}
        </p>
      )}
      {analysis?.kind === 'variance' && (
        <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-800">
          <p className="min-w-0 flex-1">
            {analysis.v.plannedEnd && analysis.v.currentEnd ? (
              <>
                Fin prévue au départ : <strong>{formatDate(analysis.v.plannedEnd)}</strong> · fin actuelle : <strong>{formatDate(analysis.v.currentEnd)}</strong>{' '}
                <VarianceBadge days={diffDays(analysis.v.plannedEnd, analysis.v.currentEnd)} />.{' '}
                {analysis.v.slipped > 0
                  ? `${analysis.v.slipped > 1 ? `${analysis.v.slipped} tâches finissent` : '1 tâche finit'} plus tard que prévu (en orange). Le trait gris sous une barre montre ses dates prévues.`
                  : 'Aucune tâche ne finit plus tard que prévu.'}
              </>
            ) : (
              'Pas encore de dates prévues : elles sont enregistrées à la création de chaque tâche.'
            )}
          </p>
          {canCreate && analysis.v.plannedEnd && (
            <Button variant="secondary" onClick={() => void rebaseline()} loading={rebaselining} title="Les dates actuelles deviennent les nouvelles dates prévues">
              Nouvelle référence
            </Button>
          )}
        </div>
      )}

      {!canEdit && (
        <p className="text-xs text-slate-500">
          {project.archived ? 'Projet archivé : le planning est en lecture seule.' : 'Tu es lecteur : tu peux consulter le planning sans le modifier.'}
        </p>
      )}

      <div ref={containerRef} className={`planea-gantt ${view === 'critical' ? 'planea-cpm' : view === 'variance' ? 'planea-baseline' : ''} relative ${canCreate ? 'h-[calc(100dvh-26rem)]' : 'h-[calc(100dvh-17rem)]'} min-h-96 overflow-hidden rounded-xl ring-1 ring-slate-200 dark:ring-slate-800`}>
        {!loaded ? (
          <div className="flex h-full items-center justify-center text-brand-600">
            <Spinner />
          </div>
        ) : (
          <Locale words={ganttWords}>
            <Theme fonts={false}>
              <ContextMenu api={api ?? undefined} options={menuOptions}>
                <Gantt
                  key={`${zoom}-${dark}-${version}-${canEdit}-${canCreate}-${membersKey}`}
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
        {!isEmpty && myCount === 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 px-4 text-center text-sm text-slate-500">
            Aucune tâche ne t’est attribuée dans ce projet.
          </div>
        )}
        {isEmpty && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-sm text-slate-500">
            {canCreate ? 'Ajoute ta première tâche avec « + Tâche ».' : 'Aucune tâche pour l’instant.'}
          </div>
        )}
      </div>
      <p className="hidden text-xs text-slate-500 sm:block">
        Glisse une barre pour la déplacer, tire ses bords pour changer sa durée, glisse sur une ligne vide pour dessiner une tâche.
        Pour une dépendance, clique sur le rond à droite d’une tâche puis sur le rond à gauche de la suivante. Dans le tableau,
        double-clic sur une cellule pour la modifier. Clic sur 💬 pour commenter une tâche (tape @ pour prévenir quelqu’un).
        Clic droit pour plus d’options (dupliquer, déplacer, supprimer).
      </p>

      {commentTask && user && (
        <CommentPanel
          key={commentTask}
          projectId={project.id}
          task={panelTask}
          members={members}
          myId={user.id}
          canModerate={myRole === 'owner' || myRole === 'admin'}
          listen={listen}
          onChange={onCommentChange}
          onClose={closeComments}
        />
      )}
    </div>
  )
}

function VarianceBadge({ days }: { days: number }) {
  if (days === 0) return <span className="font-medium text-emerald-700 dark:text-emerald-400">(dans les temps)</span>
  return days > 0 ? (
    <span className="font-medium text-red-700 dark:text-red-300">({formatDays(days, true)} de retard)</span>
  ) : (
    <span className="font-medium text-emerald-700 dark:text-emerald-400">({formatDays(-days)} d’avance)</span>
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
