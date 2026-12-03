import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Comment, Task } from '../../lib/database.types'
import { formatDate, frenchError, timeAgo } from '../../lib/format'
import { findMentions, insertMention, mentionAt, splitMentions, type MentionQuery, type Mentionable } from '../../lib/mentions'
import { supabase } from '../../lib/supabase'
import type { MemberWithProfile } from '../../lib/useProject'
import type { ProjectRealtime } from '../../lib/useProjectRealtime'
import { Alert, Avatar, Button, Spinner } from '../ui'

type Props = {
  projectId: string
  /** null : la tâche n'existe plus */
  task: Pick<Task, 'id' | 'title' | 'start_date' | 'end_date' | 'assignee_id' | 'kind'> | null
  members: MemberWithProfile[]
  myId: string
  /** propriétaire ou administrateur : peut supprimer les commentaires des autres */
  canModerate: boolean
  listen?: ProjectRealtime['listen']
  /** prévient le Gantt (compteur de la colonne 💬) de mes ajouts et suppressions */
  onChange?: (c: Pick<Comment, 'id' | 'task_id'>, added: boolean) => void
  onClose: () => void
}

const MAX = 5000

/** Panneau latéral : fil de commentaires d'une tâche, avec @mentions. */
export function CommentPanel({ projectId, task, members, myId, canModerate, listen, onChange, onClose }: Props) {
  const taskId = task?.id
  const [comments, setComments] = useState<Comment[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [query, setQuery] = useState<MentionQuery | null>(null)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const titleId = useId()
  const listboxId = useId()

  const people: Mentionable[] = useMemo(
    () => members.filter((m) => m.profile?.pseudo).map((m) => ({ id: m.user_id, name: m.profile!.pseudo })),
    [members],
  )
  // on ne se mentionne pas soi-même
  const mentionable = useMemo(() => people.filter((p) => p.id !== myId), [myId, people])
  const memberById = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members])

  // ---------------------------------------------------------------- chargement
  useEffect(() => {
    if (!taskId) return
    let alive = true
    setComments(null)
    setError(null)
    void supabase
      .from('comments')
      .select('*')
      .eq('task_id', taskId)
      .order('created_at', { ascending: true })
      .then(({ data, error }) => {
        if (!alive) return
        if (error) setError(frenchError(error.message))
        setComments(data ?? [])
      })
    return () => {
      alive = false
    }
  }, [taskId])

  // commentaires des autres, en direct
  useEffect(() => {
    if (!listen || !taskId) return
    return listen((ev) => {
      if (ev.kind !== 'change' || ev.change.table !== 'comments') return
      const { op, record, old } = ev.change
      if (op === 'INSERT' && record?.task_id === taskId) {
        const c = record as unknown as Comment
        setComments((prev) => (prev && !prev.some((p) => p.id === c.id) ? [...prev, c] : prev))
      } else if (op === 'DELETE' && old?.id) {
        setComments((prev) => prev?.filter((p) => p.id !== old.id) ?? prev)
      }
    })
  }, [listen, taskId])

  // on descend au dernier message
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [comments?.length])

  // focus sur la saisie à l'ouverture, Échap pour fermer
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [taskId])

  // ------------------------------------------------------------------- saisie
  const refreshQuery = (text: string, caret: number) => {
    const q = mentionAt(text, caret, mentionable)
    setQuery(q && q.matches.length ? q : null)
    setActive(0)
  }

  // position du curseur à rétablir juste après le rendu qui insère la mention
  const caretAfter = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = inputRef.current
    if (el && caretAfter.current != null) {
      el.focus()
      el.setSelectionRange(caretAfter.current, caretAfter.current)
      caretAfter.current = null
    }
  }, [body])

  const pick = (m: Mentionable) => {
    const el = inputRef.current
    if (!el || !query) return
    const next = insertMention(body, query, el.selectionStart ?? body.length, m)
    caretAfter.current = next.caret
    setBody(next.text)
    setQuery(null)
  }

  const send = useCallback(async () => {
    const text = body.trim()
    if (!text || !taskId || sending) return
    setSending(true)
    setError(null)
    const { data, error } = await supabase
      .from('comments')
      .insert({ project_id: projectId, task_id: taskId, author_id: myId, body: text, mentions: findMentions(text, people) })
      .select()
      .single()
    setSending(false)
    if (error) {
      setError(frenchError(error.message))
      return
    }
    setBody('')
    if (data) onChange?.(data, true)
    if (data) setComments((prev) => (prev && !prev.some((p) => p.id === data.id) ? [...prev, data] : prev))
    inputRef.current?.focus()
  }, [body, myId, onChange, people, projectId, sending, taskId])

  const remove = async (c: Comment) => {
    if (!window.confirm('Supprimer ce commentaire ?')) return
    const { error } = await supabase.from('comments').delete().eq('id', c.id)
    if (error) setError(frenchError(error.message))
    else {
      onChange?.(c, false)
      setComments((prev) => prev?.filter((p) => p.id !== c.id) ?? prev)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (query) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const n = query.matches.length
        setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        pick(query.matches[active])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setQuery(null)
        return
      }
    }
    // Entrée envoie, Maj+Entrée va à la ligne
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  useEffect(() => {
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose()
    }
    document.addEventListener('keydown', onEsc)
    return () => document.removeEventListener('keydown', onEsc)
  }, [onClose])

  const assignee = task?.assignee_id ? memberById.get(task.assignee_id)?.profile?.pseudo : null

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col bg-white shadow-2xl ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"
    >
      <header className="flex items-start gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Commentaires</p>
          <h2 id={titleId} className="truncate text-base font-semibold">
            {task ? task.title : 'Tâche supprimée'}
          </h2>
          {task && (
            <p className="text-xs text-slate-500">
              {task.kind === 'milestone' ? formatDate(task.start_date) : `${formatDate(task.start_date)} → ${formatDate(task.end_date)}`}
              {assignee ? ` · responsable : ${assignee}` : ''}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Fermer les commentaires"
        >
          ✕
        </button>
      </header>

      {!task ? (
        <p className="p-4 text-sm text-slate-500">Cette tâche a été supprimée, ses commentaires aussi.</p>
      ) : (
        <>
          <ol ref={listRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite" aria-label="Fil de commentaires">
            {comments === null && (
              <li className="flex justify-center text-brand-600">
                <Spinner />
              </li>
            )}
            {comments?.length === 0 && (
              <li className="py-8 text-center text-sm text-slate-500">
                Aucun commentaire. Pose une question ou donne une info, et tape @ pour prévenir quelqu’un.
              </li>
            )}
            {comments?.map((c) => {
              const author = c.author_id ? memberById.get(c.author_id) : undefined
              const name = author?.profile?.pseudo ?? 'Ancien membre'
              const mine = c.author_id === myId
              return (
                <li key={c.id} className="group flex gap-3">
                  <Avatar name={name} color={author?.profile?.color ?? '#94a3b8'} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-baseline gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{mine ? 'Moi' : name}</span>
                      <time dateTime={c.created_at} className="text-slate-500" title={new Date(c.created_at).toLocaleString('fr-FR')}>
                        {timeAgo(c.created_at)}
                      </time>
                      {(mine || canModerate) && (
                        <button
                          type="button"
                          onClick={() => void remove(c)}
                          className="ml-auto text-slate-400 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-red-600 focus:opacity-100"
                          aria-label="Supprimer ce commentaire"
                        >
                          Supprimer
                        </button>
                      )}
                    </p>
                    <p className="mt-0.5 text-sm break-words whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                      {splitMentions(c.body, people).map((s, i) =>
                        s.userId ? (
                          <span
                            key={i}
                            className={`rounded px-0.5 font-medium ${s.userId === myId ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200' : 'text-brand-700 dark:text-brand-100'}`}
                          >
                            {s.text}
                          </span>
                        ) : (
                          <span key={i}>{s.text}</span>
                        ),
                      )}
                    </p>
                  </div>
                </li>
              )
            })}
          </ol>

          <form
            className="relative border-t border-slate-200 p-3 dark:border-slate-800"
            onSubmit={(e) => {
              e.preventDefault()
              void send()
            }}
          >
            {error && (
              <div className="mb-2">
                <Alert>{error}</Alert>
              </div>
            )}
            {query && (
              <ul
                id={listboxId}
                role="listbox"
                aria-label="Membres à mentionner"
                className="absolute inset-x-3 bottom-full mb-1 max-h-56 overflow-y-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
              >
                {query.matches.map((m, i) => {
                  const p = memberById.get(m.id)?.profile
                  return (
                    <li
                      key={m.id}
                      id={`${listboxId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        pick(m)
                      }}
                      onMouseEnter={() => setActive(i)}
                      className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${i === active ? 'bg-brand-50 dark:bg-brand-500/15' : ''}`}
                    >
                      <Avatar name={m.name} color={p?.color ?? '#94a3b8'} size="sm" />
                      {m.name}
                    </li>
                  )
                })}
              </ul>
            )}
            <label htmlFor={`${listboxId}-input`} className="sr-only">
              Écrire un commentaire
            </label>
            <textarea
              id={`${listboxId}-input`}
              ref={inputRef}
              value={body}
              rows={3}
              maxLength={MAX}
              placeholder="Écrire un commentaire… (@ pour mentionner)"
              role="combobox"
              aria-expanded={!!query}
              aria-controls={query ? listboxId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={query ? `${listboxId}-${active}` : undefined}
              onChange={(e) => {
                setBody(e.target.value)
                refreshQuery(e.target.value, e.target.selectionStart ?? e.target.value.length)
              }}
              onKeyDown={onKeyDown}
              onClick={(e) => refreshQuery(body, e.currentTarget.selectionStart ?? body.length)}
              onBlur={() => setQuery(null)}
              className="block w-full resize-none rounded-lg border-0 bg-white px-3 py-2 text-base ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-brand-500 focus:outline-none sm:text-sm dark:bg-slate-950 dark:ring-slate-700"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-xs text-slate-500">Entrée pour envoyer, Maj+Entrée pour aller à la ligne.</p>
              <Button type="submit" loading={sending} disabled={!body.trim()}>
                Envoyer
              </Button>
            </div>
          </form>
        </>
      )}
    </aside>
  )
}
