import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useAuth } from '../../auth/context'
import { addDays, today as todayIso } from '../../gantt/dates'
import { parseQuickEntry } from '../../gantt/quickEntry'
import type { Project, ProjectRole, Task } from '../../lib/database.types'
import { frenchError } from '../../lib/format'
import { boardColumns, columnOf, columns, progressFor, type Column, type KanbanTask } from '../../lib/kanban'
import { supabase } from '../../lib/supabase'
import type { MemberWithProfile } from '../../lib/useProject'
import type { ProjectRealtime } from '../../lib/useProjectRealtime'
import { CommentPanel } from '../comments/CommentPanel'
import { Alert, Avatar, Spinner } from '../ui'

const COLUMNS = 'id, project_id, parent_id, kind, title, start_date, end_date, progress, assignee_id, sort_order'
const shortFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
const short = (iso: string) => shortFmt.format(new Date(`${iso}T00:00:00`))
const columnLabel = (c: Column) => columns.find((x) => x.id === c)!.label

type Props = {
  project: Project
  myRole: ProjectRole
  members: MemberWithProfile[]
  realtime: ProjectRealtime
}

export function KanbanBoard({ project, myRole, members, realtime }: Props) {
  const { user } = useAuth()
  const [tasks, setTasks] = useState<Map<string, KanbanTask> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mine, setMine] = useState(false)
  const [dragging, setDragging] = useState<string | null>(null)
  const [commentTask, setCommentTask] = useState<string | null>(null)
  const canEdit = myRole !== 'viewer' && !project.archived
  const canCreate = (myRole === 'owner' || myRole === 'admin') && !project.archived
  const today = todayIso()

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('tasks').select(COLUMNS).eq('project_id', project.id)
    if (error) return setError(frenchError(error.message))
    setTasks(new Map((data as KanbanTask[]).map((t) => [t.id, t])))
  }, [project.id])

  useEffect(() => {
    void load()
  }, [load])

  // modifications des autres membres, en direct
  const { listen, setActivity } = realtime
  useEffect(
    () =>
      listen((ev) => {
        if (ev.kind === 'resync') return void load()
        const { change } = ev
        if (change.table !== 'tasks') return
        setTasks((prev) => {
          if (!prev) return prev
          const next = new Map(prev)
          if (change.op === 'DELETE') next.delete(String(change.old?.id))
          else if (change.record) next.set(String(change.record.id), change.record as unknown as KanbanTask)
          return next
        })
      }),
    [listen, load],
  )

  // les autres voient quelle carte je déplace (même présence que sur le Gantt)
  useEffect(() => setActivity({ editing: dragging }), [dragging, setActivity])
  useEffect(() => () => setActivity({ editing: null, selected: null }), [setActivity])

  const board = useMemo(
    () => (tasks ? boardColumns(tasks.values(), mine ? (t) => t.assignee_id === user?.id : undefined) : null),
    [tasks, mine, user?.id],
  )
  const memberById = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])
  const editingBy = useMemo(() => {
    const map = new Map<string, MemberWithProfile>()
    for (const p of realtime.online) {
      const m = memberById.get(p.userId)
      if (p.editing && p.userId !== user?.id && m) map.set(p.editing, m)
    }
    return map
  }, [realtime.online, memberById, user?.id])

  async function move(id: string, to: Column) {
    const t = tasks?.get(id)
    if (!t || columnOf(t.progress) === to) return
    const progress = progressFor(to, t.progress)
    const put = (p: number) => setTasks((prev) => prev && new Map(prev).set(id, { ...prev.get(id)!, progress: p }))
    put(progress)
    const { error } = await supabase.from('tasks').update({ progress }).eq('id', id)
    if (error) {
      put(t.progress)
      setError(frenchError(error.message))
    }
  }

  async function create(input: string): Promise<boolean> {
    const parsed = parseQuickEntry(input, today)
    if (!parsed.title.trim()) return false
    const start = parsed.start ?? today
    const duration = parsed.duration ?? 1
    const roots = [...(tasks?.values() ?? [])].filter((t) => !t.parent_id)
    const { data, error } = await supabase
      .from('tasks')
      .insert({
        project_id: project.id,
        title: parsed.title.slice(0, 200),
        kind: duration === 0 ? 'milestone' : 'task',
        start_date: start,
        end_date: addDays(start, Math.max(1, duration) - 1),
        // filtre « Mes tâches » actif : la nouvelle carte doit rester visible
        assignee_id: mine ? (user?.id ?? null) : null,
        sort_order: Math.max(0, ...roots.map((t) => t.sort_order)) + 1000,
      })
      .select(COLUMNS)
      .single()
    if (error) {
      setError(frenchError(error.message))
      return false
    }
    setError(duration === 0 ? `« ${parsed.title} » est un jalon : il apparaît sur le planning, pas sur le tableau.` : null)
    setTasks((prev) => prev && new Map(prev).set(data.id, data as KanbanTask))
    return true
  }

  // --------------------------------------------------------------- glisser-déposer
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // sur téléphone, un appui long saisit la carte (un glissement simple fait défiler)
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: jumpToColumn }),
  )
  const titleOf = (id: string | number) => tasks?.get(String(id))?.title ?? 'la tâche'
  const announcements: Announcements = {
    onDragStart: ({ active }) => `« ${titleOf(active.id)} » saisie. Flèches gauche et droite pour changer de colonne, Espace pour déposer, Échap pour annuler.`,
    onDragOver: ({ active, over }) => (over ? `« ${titleOf(active.id)} » au-dessus de la colonne ${columnLabel(over.id as Column)}.` : `« ${titleOf(active.id)} » hors des colonnes.`),
    onDragEnd: ({ active, over }) => (over ? `« ${titleOf(active.id)} » déposée dans ${columnLabel(over.id as Column)}.` : `« ${titleOf(active.id)} » reposée.`),
    onDragCancel: ({ active }) => `Déplacement de « ${titleOf(active.id)} » annulé.`,
  }
  const onDragStart = (e: DragStartEvent) => setDragging(String(e.active.id))
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null)
    if (e.over) void move(String(e.active.id), e.over.id as Column)
  }

  const panelTask = commentTask ? (tasks?.get(commentTask) ?? null) : null
  const draggingTask = dragging ? tasks?.get(dragging) : undefined

  if (!board || !tasks) {
    return (
      <div className="flex justify-center py-16 text-brand-600">
        {error ? <Alert>{error}</Alert> : <Spinner />}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="size-4 rounded accent-brand-600" />
          Mes tâches
        </label>
        {canEdit && <p className="text-xs text-slate-500">Glisse une carte vers une autre colonne (appui long sur téléphone).</p>}
      </div>
      {error && <Alert>{error}</Alert>}

      <DndContext
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable: 'Pour déplacer cette carte, appuie sur Espace, change de colonne avec les flèches puis appuie de nouveau sur Espace.',
          },
        }}
      >
        {/* téléphone : colonnes côte à côte qui défilent ; grand écran : trois colonnes */}
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
          {columns.map((c) => (
            <BoardColumn key={c.id} id={c.id} label={c.label} count={board[c.id].length}>
              {board[c.id].map((t) => (
                <DraggableCard
                  key={t.id}
                  task={t}
                  phase={t.parent_id ? tasks.get(t.parent_id)?.title : undefined}
                  assignee={t.assignee_id ? memberById.get(t.assignee_id) : undefined}
                  editingBy={editingBy.get(t.id)}
                  today={today}
                  canDrag={canEdit}
                  onComments={() => setCommentTask(t.id)}
                />
              ))}
              {board[c.id].length === 0 && (
                <p className="rounded-lg border-2 border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-400 dark:border-slate-800">
                  {c.id === 'todo' ? 'Rien à faire' : c.id === 'doing' ? 'Aucune tâche en cours' : 'Rien de terminé pour l’instant'}
                </p>
              )}
              {c.id === 'todo' && canCreate && <AddCard onAdd={create} />}
            </BoardColumn>
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {draggingTask && (
            <Card
              task={draggingTask}
              phase={draggingTask.parent_id ? tasks.get(draggingTask.parent_id)?.title : undefined}
              assignee={draggingTask.assignee_id ? memberById.get(draggingTask.assignee_id) : undefined}
              today={today}
              lifted
            />
          )}
        </DragOverlay>
      </DndContext>

      {commentTask && user && (
        <CommentPanel
          key={commentTask}
          projectId={project.id}
          task={panelTask as Pick<Task, 'id' | 'title' | 'start_date' | 'end_date' | 'assignee_id' | 'kind'> | null}
          members={members}
          myId={user.id}
          canModerate={myRole === 'owner' || myRole === 'admin'}
          listen={listen}
          onClose={() => setCommentTask(null)}
        />
      )}
    </div>
  )
}

/** Au clavier, les flèches gauche et droite font sauter la carte d'une colonne à l'autre. */
const jumpToColumn: KeyboardCoordinateGetter = (event, { context: { collisionRect, droppableRects } }) => {
  const dir = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0
  if (!dir || !collisionRect) return undefined
  event.preventDefault()
  const rects = [...droppableRects.values()].sort((a, b) => a.left - b.left)
  const center = collisionRect.left + collisionRect.width / 2
  let index = rects.findIndex((r) => center >= r.left && center <= r.left + r.width)
  if (index < 0) index = rects.findIndex((r) => r.left > center) - 1
  const target = rects[Math.min(rects.length - 1, Math.max(0, index + dir))]
  if (!target) return undefined
  return { x: target.left + target.width / 2 - collisionRect.width / 2, y: target.top + 48 }
}

function BoardColumn({ id, label, count, children }: { id: Column; label: string; count: number; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={`flex w-[82%] shrink-0 snap-start flex-col gap-2 rounded-xl p-2 transition-colors md:w-auto ${
        isOver ? 'bg-brand-50 ring-2 ring-brand-500/50 dark:bg-brand-700/20' : 'bg-slate-100 dark:bg-slate-900/60'
      }`}
    >
      <h2 className="flex items-center gap-2 px-1 pt-1 text-sm font-semibold">
        {label}
        <span className="rounded-full bg-white px-2 text-xs font-medium text-slate-500 tabular-nums dark:bg-slate-800">{count}</span>
      </h2>
      {children}
    </section>
  )
}

type CardProps = {
  task: KanbanTask
  phase?: string
  assignee?: MemberWithProfile
  editingBy?: MemberWithProfile
  today: string
  lifted?: boolean
  onComments?: () => void
}

function DraggableCard({ canDrag, ...props }: CardProps & { canDrag: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: props.task.id, disabled: !canDrag })
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-roledescription="carte déplaçable"
      aria-disabled={!canDrag}
      className={`rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${canDrag ? 'cursor-grab touch-manipulation' : ''} ${isDragging ? 'opacity-40' : ''}`}
    >
      <Card {...props} />
    </div>
  )
}

function Card({ task, phase, assignee, editingBy, today, lifted, onComments }: CardProps) {
  const late = task.end_date < today && task.progress < 100
  const column = columnOf(task.progress)
  return (
    <article
      className={`rounded-lg bg-white p-3 ring-1 dark:bg-slate-900 ${
        lifted ? 'rotate-1 shadow-xl ring-brand-500/50' : editingBy ? 'ring-2' : 'shadow-sm ring-slate-200 dark:ring-slate-800'
      }`}
      style={editingBy && !lifted ? { ['--tw-ring-color' as string]: editingBy.profile?.color } : undefined}
    >
      {phase && <p className="mb-1 truncate text-xs font-medium text-slate-500">{phase}</p>}
      <h3 className={`text-sm font-medium break-words ${column === 'done' ? 'text-slate-500 line-through' : ''}`}>{task.title}</h3>
      {column === 'doing' && (
        <div className="mt-2 flex items-center gap-2" aria-label={`Avancement ${task.progress} %`}>
          <div className="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full rounded-full bg-brand-600" style={{ width: `${task.progress}%` }} />
          </div>
          <span className="text-xs text-slate-500 tabular-nums">{task.progress} %</span>
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <span className={`text-xs ${late ? 'font-medium text-red-700 dark:text-red-300' : 'text-slate-500'}`}>
          {task.start_date === task.end_date ? short(task.start_date) : `${short(task.start_date)} → ${short(task.end_date)}`}
          {late && ' · en retard'}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          {editingBy && <span className="text-xs text-slate-500">{editingBy.profile?.pseudo} déplace…</span>}
          {onComments && (
            <button
              type="button"
              onClick={onComments}
              // ne pas démarrer un glisser depuis le bouton
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className="rounded p-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label={`Commentaires de « ${task.title} »`}
              title="Commentaires"
            >
              💬
            </button>
          )}
          {assignee && <Avatar name={assignee.profile?.pseudo ?? '?'} color={assignee.profile?.color ?? '#94a3b8'} size="sm" />}
        </span>
      </div>
    </article>
  )
}

function AddCard({ onAdd }: { onAdd: (input: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!value.trim()) return
    setBusy(true)
    const ok = await onAdd(value)
    setBusy(false)
    if (ok) {
      setValue('')
      inputRef.current?.focus()
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg px-2 py-2 text-left text-sm text-slate-500 hover:bg-white hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
      >
        + Ajouter une tâche
      </button>
    )
  }
  return (
    <form onSubmit={submit} className="space-y-1">
      <input
        ref={inputRef}
        autoFocus
        value={value}
        disabled={busy}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && (setOpen(false), setValue(''))}
        onBlur={() => !value.trim() && setOpen(false)}
        placeholder="Ex. Rédaction 12/12 3j"
        maxLength={200}
        aria-label="Nouvelle tâche"
        className="block min-h-10 w-full rounded-lg border-0 bg-white px-3 py-2 text-base ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-brand-500 focus:outline-none sm:text-sm dark:bg-slate-950 dark:ring-slate-700"
      />
      <p className="px-1 text-xs text-slate-500">Entrée pour ajouter · sans date, la tâche commence aujourd’hui</p>
    </form>
  )
}
