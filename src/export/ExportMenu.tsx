import { useEffect, useRef, useState } from 'react'
import type { ExportComment } from './excel'
import type { ExportInput } from './model'

type Format = 'xlsx' | 'pdf' | 'png'

const items: { id: Format; label: string; hint: string }[] = [
  { id: 'xlsx', label: 'Excel (.xlsx)', hint: 'Tableau des tâches, à retravailler' },
  { id: 'pdf', label: 'PDF', hint: 'Rapport A4 paysage, pour un client ou un prof' },
  { id: 'png', label: 'Image (.png)', hint: 'Le Gantt en une image, pour un diaporama' },
]

/**
 * Menu « Exporter ». Les bibliothèques (SheetJS, jsPDF) ne sont chargées qu'au
 * premier export, pour ne pas alourdir l'ouverture de l'application.
 */
export function ExportMenu({
  getInput,
  loadComments,
  onError,
}: {
  getInput: () => ExportInput
  loadComments: () => Promise<ExportComment[]>
  onError: (message: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<Format | null>(null)
  const ref = useRef<HTMLDivElement>(null)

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

  const run = async (format: Format) => {
    setOpen(false)
    setBusy(format)
    try {
      const input = getInput()
      if (format === 'xlsx') {
        const [{ downloadExcel }, comments] = await Promise.all([import('./excel'), loadComments()])
        downloadExcel(input, comments)
      } else {
        const { downloadPdf, downloadPng } = await import('./render')
        if (format === 'pdf') downloadPdf(input)
        else await downloadPng(input)
      }
    } catch (e) {
      console.error(e)
      onError('L’export a échoué. Réessaie dans un instant.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!!busy}
        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-60 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-800"
      >
        <svg viewBox="0 0 20 20" className="size-4" fill="currentColor" aria-hidden="true">
          <path d="M10.75 2.75a.75.75 0 0 0-1.5 0v8.614L6.295 8.235a.75.75 0 1 0-1.09 1.03l4.25 4.5a.75.75 0 0 0 1.09 0l4.25-4.5a.75.75 0 0 0-1.09-1.03l-2.955 3.129V2.75Z" />
          <path d="M3.5 12.75a.75.75 0 0 0-1.5 0v2.5A2.75 2.75 0 0 0 4.75 18h10.5A2.75 2.75 0 0 0 18 15.25v-2.5a.75.75 0 0 0-1.5 0v2.5c0 .69-.56 1.25-1.25 1.25H4.75c-.69 0-1.25-.56-1.25-1.25v-2.5Z" />
        </svg>
        {busy ? 'Export…' : 'Exporter'}
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Exporter le planning"
          className="absolute right-0 z-30 mt-2 w-72 rounded-xl bg-white py-1 shadow-lg ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"
        >
          {items.map((it, i) => (
            <button
              key={it.id}
              type="button"
              role="menuitem"
              autoFocus={i === 0}
              onClick={() => void run(it.id)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                e.preventDefault()
                const all = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
                all[(all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus()
              }}
              className="block w-full px-4 py-2 text-left hover:bg-slate-50 focus:bg-slate-50 focus:outline-none dark:hover:bg-slate-800 dark:focus:bg-slate-800"
            >
              <span className="block text-sm font-medium">{it.label}</span>
              <span className="block text-xs text-slate-500">{it.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
