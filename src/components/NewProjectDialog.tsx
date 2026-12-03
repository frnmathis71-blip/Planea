import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/context'
import { frenchError } from '../lib/format'
import { supabase } from '../lib/supabase'
import { notifyProjectsChanged } from '../lib/useMyProjects'
import { Alert, Button, Field, TextArea } from './ui'

export function NewProjectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { user } = useAuth()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [start, setStart] = useState(() => new Date().toISOString().slice(0, 10))
  const [end, setEnd] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!user) return
    if (end && start && end < start) return setError('La date de fin doit être après la date de début.')
    setLoading(true)
    setError(null)
    const { data, error } = await supabase
      .from('projects')
      .insert({ name: name.trim(), description: description.trim(), start_date: start || null, end_date: end || null, owner_id: user.id })
      .select('id')
      .single()
    setLoading(false)
    if (error) return setError(frenchError(error.message))
    notifyProjectsChanged()
    onCreated(data.id)
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="new-project-title"
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/50 dark:bg-slate-900 dark:text-slate-100"
    >
      <form onSubmit={onSubmit} className="space-y-4 p-6">
        <h2 id="new-project-title" className="text-lg font-semibold">
          Nouveau projet
        </h2>
        {error && <Alert>{error}</Alert>}
        <Field label="Nom du projet" required autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Exposé d’histoire, Gala de l’asso…" />
        <TextArea label="Description (facultatif)" value={description} onChange={(e) => setDescription(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Début" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          <Field label="Fin prévue" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
        </div>
        <p className="text-xs text-slate-500">Le projet démarre avec un Gantt vide. Les modèles arriveront dans une prochaine version.</p>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={() => dialogRef.current?.close()}>
            Annuler
          </Button>
          <Button type="submit" loading={loading}>
            Créer le projet
          </Button>
        </div>
      </form>
    </dialog>
  )
}
