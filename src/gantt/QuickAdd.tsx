import { useRef, useState, type FormEvent } from 'react'
import { Button } from '../components/ui'
import type { Task } from '../lib/database.types'
import { addDays, today } from './dates'
import { parseQuickEntry } from './quickEntry'

export type QuickAddValue = { title: string; start: string; duration: number }

/**
 * Ligne de saisie rapide : nom, début, durée, Entrée.
 * Raccourcis dans le nom : « Rédaction 12/12 3j », « Oral vendredi 0j » (jalon).
 */
export function QuickAdd({
  defaultStart,
  onAdd,
}: {
  defaultStart: () => string
  onAdd: (v: QuickAddValue) => Promise<Task | null>
}) {
  const [title, setTitle] = useState('')
  const [start, setStart] = useState('')
  const [duration, setDuration] = useState('1')
  const [busy, setBusy] = useState(false)
  const [lastAdded, setLastAdded] = useState<string | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = parseQuickEntry(title, today())
    if (!parsed.title.trim()) return
    const value: QuickAddValue = {
      title: parsed.title,
      start: parsed.start ?? (start || defaultStart()),
      duration: parsed.duration ?? Math.max(0, Number.parseInt(duration, 10) || 1),
    }
    setBusy(true)
    const row = await onAdd(value)
    setBusy(false)
    if (!row) return
    // on enchaîne : la tâche suivante démarre le lendemain de celle-ci
    setStart(addDays(row.end_date, 1))
    setTitle('')
    setLastAdded(row.title)
    titleRef.current?.focus()
  }

  return (
    <form
      onSubmit={submit}
      aria-label="Saisie rapide de tâches"
      className="rounded-xl bg-white p-3 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex-1">
          <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Nouvelle tâche</span>
          <input
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex. Rédaction 12/12 3j — puis Entrée"
            maxLength={200}
            className="block min-h-10 w-full rounded-lg border-0 bg-white px-3 py-2 text-base ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-brand-500 focus:outline-none sm:text-sm dark:bg-slate-950 dark:ring-slate-700"
          />
        </label>
        <div className="flex gap-2">
          <label className="min-w-0 flex-1 sm:flex-none">
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Début</span>
            <input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              aria-describedby="quick-start-hint"
              className="block min-h-10 w-full min-w-0 rounded-lg border-0 bg-white px-2 py-2 text-base ring-1 ring-slate-300 focus:ring-2 focus:ring-brand-500 focus:outline-none sm:text-sm dark:bg-slate-950 dark:ring-slate-700 dark:[color-scheme:dark]"
            />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Durée (j)</span>
            <input
              type="number"
              min={0}
              max={999}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="block min-h-10 w-16 rounded-lg sm:w-20 border-0 bg-white px-2 py-2 text-base ring-1 ring-slate-300 focus:ring-2 focus:ring-brand-500 focus:outline-none sm:text-sm dark:bg-slate-950 dark:ring-slate-700"
            />
          </label>
          <Button type="submit" loading={busy} className="shrink-0 self-end" disabled={!title.trim()}>
            Ajouter
          </Button>
        </div>
      </div>
      <p id="quick-start-hint" className="mt-2 text-xs text-slate-500" aria-live="polite">
        {lastAdded ? (
          <>« {lastAdded} » ajoutée. La suivante démarrera juste après.</>
        ) : (
          <>
            Raccourcis : <kbd>12/12</kbd>, <kbd>demain</kbd>, <kbd>lundi</kbd> pour la date ; <kbd>3j</kbd>, <kbd>2sem</kbd> pour la
            durée ; <kbd>0j</kbd> crée un jalon. Sans date, la tâche suit la précédente.
          </>
        )}
      </p>
    </form>
  )
}
