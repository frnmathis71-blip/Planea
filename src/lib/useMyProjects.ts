import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/context'
import type { Project } from './database.types'
import { supabase } from './supabase'

export type NavProject = Pick<Project, 'id' | 'name' | 'archived'>

const EVENT = 'planea:projects-changed'

/** À appeler après la création, l'archivage ou la suppression d'un projet. */
export function notifyProjectsChanged() {
  window.dispatchEvent(new Event(EVENT))
}

/** Projets dont je suis membre (RLS), pour la barre latérale et la recherche. */
export function useMyProjects() {
  const { user } = useAuth()
  const [projects, setProjects] = useState<NavProject[] | null>(null)

  const load = useCallback(async () => {
    if (!user) return
    const { data } = await supabase.from('projects').select('id, name, archived').order('name')
    setProjects(data ?? [])
  }, [user])

  useEffect(() => {
    void load()
    const reload = () => void load()
    window.addEventListener(EVENT, reload)
    window.addEventListener('focus', reload)
    return () => {
      window.removeEventListener(EVENT, reload)
      window.removeEventListener('focus', reload)
    }
  }, [load])

  return projects
}

/** Couleur stable dérivée de l'identifiant, pour repérer un projet d'un coup d'œil. */
export function projectColor(id: string): string {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return `hsl(${h % 360} 65% 52%)`
}
