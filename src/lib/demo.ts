import type { User } from '@supabase/supabase-js'
import { supabase } from './supabase'

/** Le bouton « Essayer la démo » n'apparaît que si le mode démo est activé (voir README). */
export const demoEnabled = import.meta.env.VITE_DEMO_ENABLED === 'true'

/** Visiteur du mode démo (connexion anonyme Supabase). */
export const isDemoUser = (user: User | null | undefined) => !!user?.is_anonymous

/**
 * Connecte le visiteur en anonyme puis lui crée sa copie de l'espace d'exemple
 * (fonction create_demo_workspace en base). Renvoie le projet à ouvrir.
 */
export async function startDemo(): Promise<string> {
  const { data: session } = await supabase.auth.getSession()
  if (!session.session) {
    const { error } = await supabase.auth.signInAnonymously({ options: { data: { pseudo: 'Visiteur' } } })
    if (error) throw error
  }
  const { data, error } = await supabase.rpc('create_demo_workspace')
  if (error) throw error
  return data
}
