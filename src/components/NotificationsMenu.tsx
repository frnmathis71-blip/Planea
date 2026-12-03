import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { AppNotification } from '../lib/database.types'
import { timeAgo } from '../lib/format'
import { useNotifications } from '../lib/useNotifications'

function describe(n: AppNotification) {
  const who = n.payload.author_name ?? 'Quelqu’un'
  const task = n.payload.task_title ? `« ${n.payload.task_title} »` : 'une tâche'
  if (n.type === 'mention') return { who, text: ` te mentionne dans ${task}` }
  if (n.type === 'comment') return { who, text: ` a commenté ta tâche ${task}` }
  return { who, text: ' : nouvelle activité' }
}

/** Cloche de notifications de l'en-tête. */
export function NotificationsMenu() {
  const { items, unread, loaded, markRead, markAllRead } = useNotifications()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const go = (n: AppNotification) => {
    setOpen(false)
    if (!n.read) void markRead([n.id])
    if (n.link?.startsWith('/')) navigate(n.link)
  }

  const count = unread.length
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={count ? `Notifications : ${count} non lue${count > 1 ? 's' : ''}` : 'Notifications'}
        className="relative rounded-md p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9a6 6 0 0 0-12 0v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
        </svg>
        {count > 0 && (
          <span className="absolute top-0.5 right-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] leading-4 font-semibold text-white">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] origin-top-right rounded-xl bg-white shadow-lg ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2 dark:border-slate-800">
            <p className="text-sm font-medium">Notifications</p>
            {count > 0 && (
              <button type="button" onClick={() => void markAllRead()} className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-100">
                Tout marquer comme lu
              </button>
            )}
          </div>
          <ul className="max-h-[60vh] overflow-y-auto py-1">
            {loaded && items.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">Rien de nouveau pour l’instant.</li>}
            {items.map((n) => {
              const d = describe(n)
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => go(n)}
                    className={`flex w-full gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 ${n.read ? '' : 'bg-brand-50/60 dark:bg-brand-500/10'}`}
                  >
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read ? 'bg-transparent' : 'bg-brand-600'}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm">
                        <strong className="font-semibold">{d.who}</strong>
                        {d.text}
                        {!n.read && <span className="sr-only"> (non lue)</span>}
                      </span>
                      {n.payload.excerpt && <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500">{n.payload.excerpt}</span>}
                      <span className="mt-0.5 block text-xs text-slate-400">
                        {n.payload.project_name ? `${n.payload.project_name} · ` : ''}
                        {timeAgo(n.created_at)}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
