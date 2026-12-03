import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { TaskKind } from '../lib/database.types'
import { escapeLike, matchScore } from '../lib/search'
import { supabase } from '../lib/supabase'
import { useTheme } from '../lib/theme'
import { SearchIcon } from './ui'
import { projectColor, type NavProject } from '../lib/useMyProjects'

type Item = { id: string; group: string; label: string; hint?: string; color?: string; icon?: string; run: () => void }
type FoundTask = { id: string; title: string; project_id: string; kind: TaskKind }

const kindIcon: Record<TaskKind, string> = { task: '▭', milestone: '◆', phase: '▤' }

/**
 * Palette de recherche (Ctrl/⌘ K) : aller à un projet, une vue, une tâche, ou
 * lancer une action, sans quitter le clavier.
 */
export function CommandPalette({ projects, onClose, onNewProject }: { projects: NavProject[]; onClose: () => void; onNewProject: () => void }) {
  const navigate = useNavigate()
  const { theme, toggle } = useTheme()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [tasks, setTasks] = useState<FoundTask[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  useEffect(() => inputRef.current?.focus(), [])

  // tâches : recherche en base (RLS = seulement mes projets), après une courte pause de frappe
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return setTasks([])
    let stale = false
    const timer = window.setTimeout(async () => {
      const { data } = await supabase.from('tasks').select('id, title, project_id, kind').ilike('title', `%${escapeLike(q)}%`).limit(8)
      if (!stale) setTasks(data ?? [])
    }, 180)
    return () => {
      stale = true
      window.clearTimeout(timer)
    }
  }, [query])

  const items = useMemo(() => {
    const go = (to: string) => () => {
      onClose()
      navigate(to)
    }
    const names = new Map(projects.map((p) => [p.id, p.name]))
    const ranked = <T,>(list: T[], text: (x: T) => string) =>
      list
        .map((x) => ({ x, s: matchScore(text(x), query) }))
        .filter((r): r is { x: T; s: number } => r.s !== null)
        .sort((a, b) => a.s - b.s)
        .map((r) => r.x)

    const out: Item[] = []
    const visible = projects.filter((p) => !p.archived || query.trim())
    for (const p of ranked(visible, (p) => p.name).slice(0, query.trim() ? 6 : 5)) {
      out.push({ id: `p-${p.id}`, group: 'Projets', label: p.name, hint: p.archived ? 'archivé' : undefined, color: projectColor(p.id), run: go(`/projets/${p.id}`) })
    }
    // vues d'un projet : « kanban chantier » → le Kanban du projet Chantier
    if (query.trim()) {
      const views = projects.flatMap((p) => [
        { p, label: `${p.name} › Planning`, to: `/projets/${p.id}` },
        { p, label: `${p.name} › Kanban`, to: `/projets/${p.id}/kanban` },
        { p, label: `${p.name} › Membres et paramètres`, to: `/projets/${p.id}/membres` },
      ])
      for (const v of ranked(views, (v) => v.label.replace('›', '')).slice(0, 4)) {
        out.push({ id: `v-${v.to}`, group: 'Vues', label: v.label, color: projectColor(v.p.id), run: go(v.to) })
      }
    }
    for (const t of tasks) {
      out.push({ id: `t-${t.id}`, group: 'Tâches', label: t.title, hint: names.get(t.project_id), icon: kindIcon[t.kind], run: go(`/projets/${t.project_id}?tache=${t.id}`) })
    }
    const actions: Item[] = [
      { id: 'a-dash', group: 'Aller à', label: 'Tableau de bord', icon: '⌂', run: go('/tableau-de-bord') },
      { id: 'a-projects', group: 'Aller à', label: 'Mes projets', icon: '▦', run: go('/projets') },
      { id: 'a-profile', group: 'Aller à', label: 'Mon profil', icon: '☺', run: go('/profil') },
      {
        id: 'a-new',
        group: 'Actions',
        label: 'Nouveau projet',
        icon: '+',
        run: () => {
          onClose()
          onNewProject()
        },
      },
      {
        id: 'a-theme',
        group: 'Actions',
        label: theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre',
        icon: theme === 'dark' ? '☀︎' : '☾',
        run: () => {
          toggle()
          onClose()
        },
      },
    ]
    out.push(...ranked(actions, (a) => a.label))
    return out
  }, [projects, tasks, query, navigate, onClose, onNewProject, theme, toggle])

  const current = Math.min(active, Math.max(0, items.length - 1))

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [current])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!items.length) return
      setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      items[current]?.run()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/40 p-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recherche rapide"
        className="w-full max-w-xl overflow-hidden rounded-xl bg-white shadow-2xl ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 dark:border-slate-800">
          <SearchIcon className="size-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={onKeyDown}
            placeholder="Rechercher un projet, une tâche, une action…"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[current] ? `palette-${current}` : undefined}
            className="h-12 w-full bg-transparent text-base outline-none placeholder:text-slate-400 sm:text-sm"
          />
          <kbd className="hidden rounded border border-slate-200 px-1.5 text-[10px] text-slate-500 sm:inline dark:border-slate-700">Échap</kbd>
        </div>
        <ul id="palette-list" ref={listRef} role="listbox" className="max-h-[min(24rem,60vh)] overflow-y-auto py-2">
          {items.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">Aucun résultat pour « {query} »</li>}
          {items.map((item, i) => (
            <li key={item.id} role="presentation">
              {(i === 0 || items[i - 1].group !== item.group) && (
                <p className="px-4 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{item.group}</p>
              )}
              <div
                id={`palette-${i}`}
                data-index={i}
                role="option"
                aria-selected={i === current}
                onMouseMove={() => i !== current && setActive(i)}
                onClick={item.run}
                className={`mx-2 flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm ${i === current ? 'bg-brand-50 text-brand-700 dark:bg-slate-800 dark:text-white' : ''}`}
              >
                <span className="flex w-4 shrink-0 justify-center text-slate-400" aria-hidden>
                  {item.color ? <span className="size-2.5 rounded-sm" style={{ background: item.color }} /> : item.icon}
                </span>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.hint && <span className="max-w-[40%] shrink-0 truncate text-xs text-slate-400">{item.hint}</span>}
                {i === current && (
                  <span className="hidden text-xs text-slate-400 sm:inline" aria-hidden>
                    ↵
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
        <p className="flex gap-4 border-t border-slate-200 px-4 py-2 text-[11px] text-slate-500 dark:border-slate-800">
          <span>↑↓ naviguer</span>
          <span>↵ ouvrir</span>
          <span>Échap fermer</span>
        </p>
      </div>
    </div>
  )
}
