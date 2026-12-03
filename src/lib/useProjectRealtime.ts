import type { RealtimeChannel } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../auth/context'
import { supabase } from './supabase'

/**
 * Canal temps réel privé d'un projet (« project:<id> ») :
 *   - changements diffusés par la base (voir la migration 20261205000000_realtime.sql) ;
 *   - présence : qui a le projet ouvert, quelle tâche chacun regarde ou modifie.
 * Les noms et couleurs affichés viennent de la liste des membres (base),
 * jamais de la présence, qu'un navigateur pourrait falsifier.
 */

export type DbTable = 'tasks' | 'task_dependencies' | 'project_members' | 'projects' | 'comments'

export type DbChange = {
  table: DbTable
  op: 'INSERT' | 'UPDATE' | 'DELETE'
  record: Record<string, unknown> | null
  old: Record<string, unknown> | null
}

/** `resync` : le canal vient de (re)démarrer, des changements ont pu être manqués. */
export type RealtimeEvent = { kind: 'change'; change: DbChange } | { kind: 'resync' }

export type Activity = {
  /** tâche sélectionnée */
  selected: string | null
  /** tâche en cours de modification (fiche ouverte, cellule en saisie, glisser en cours) */
  editing: string | null
}

export type Peer = Activity & { userId: string }

export type RealtimeStatus = 'connecting' | 'live' | 'offline'

export type ProjectRealtime = {
  status: RealtimeStatus
  /** personnes connectées, moi compris (une entrée par personne, même avec plusieurs onglets) */
  online: Peer[]
  setActivity: (a: Partial<Activity>) => void
  listen: (fn: (ev: RealtimeEvent) => void) => () => void
}

type Meta = Partial<Activity> & { user_id?: string; at?: number }

export function useProjectRealtime(projectId: string): ProjectRealtime {
  const { user } = useAuth()
  const userId = user?.id
  const [status, setStatus] = useState<RealtimeStatus>('connecting')
  const [presence, setPresence] = useState<Record<string, Meta[]>>({})
  const listeners = useRef(new Set<(ev: RealtimeEvent) => void>())
  const channelRef = useRef<RealtimeChannel | null>(null)
  const activity = useRef<Activity>({ selected: null, editing: null })
  const trackTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const emit = useCallback((ev: RealtimeEvent) => {
    listeners.current.forEach((fn) => {
      try {
        fn(ev)
      } catch (e) {
        console.error(e)
      }
    })
  }, [])

  useEffect(() => {
    if (!userId || !projectId) return
    const channel = supabase.channel(`project:${projectId}`, {
      config: { private: true, presence: { key: userId } },
    })
    channelRef.current = channel

    for (const op of ['INSERT', 'UPDATE', 'DELETE'] as const) {
      channel.on('broadcast', { event: op }, (msg) => {
        const p = (msg.payload ?? {}) as { table?: DbTable; record?: Record<string, unknown> | null; old_record?: Record<string, unknown> | null }
        if (!p.table) return
        emit({ kind: 'change', change: { table: p.table, op, record: p.record ?? null, old: p.old_record ?? null } })
      })
    }
    channel.on('presence', { event: 'sync' }, () => setPresence({ ...(channel.presenceState() as Record<string, Meta[]>) }))

    channel.subscribe((s) => {
      if (s === 'SUBSCRIBED') {
        setStatus('live')
        void channel.track({ user_id: userId, ...activity.current, at: Date.now() })
        emit({ kind: 'resync' })
      } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') {
        // la bibliothèque retente toute seule ; on le signale à l'écran
        setStatus('offline')
      } else if (s === 'CLOSED') {
        setStatus('offline')
      }
    })

    return () => {
      if (trackTimer.current) clearTimeout(trackTimer.current)
      channelRef.current = null
      void supabase.removeChannel(channel)
    }
  }, [emit, projectId, userId])

  const setActivity = useCallback(
    (a: Partial<Activity>) => {
      const next = { ...activity.current, ...a }
      if (next.selected === activity.current.selected && next.editing === activity.current.editing) return
      activity.current = next
      // on regroupe les changements rapides (clics successifs) en un seul envoi
      if (trackTimer.current) clearTimeout(trackTimer.current)
      trackTimer.current = setTimeout(() => {
        const ch = channelRef.current
        if (ch && userId) void ch.track({ user_id: userId, ...activity.current, at: Date.now() })
      }, 150)
    },
    [userId],
  )

  const listen = useCallback((fn: (ev: RealtimeEvent) => void) => {
    listeners.current.add(fn)
    return () => {
      listeners.current.delete(fn)
    }
  }, [])

  const online = useMemo(() => peersFromPresence(presence), [presence])

  return useMemo(() => ({ status, online, setActivity, listen }), [status, online, setActivity, listen])
}

/** Une entrée par personne ; avec plusieurs onglets, l'activité la plus récente l'emporte. */
export function peersFromPresence(state: Record<string, Meta[]>): Peer[] {
  const peers: Peer[] = []
  for (const [key, metas] of Object.entries(state)) {
    if (!metas?.length) continue
    const latest = [...metas].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0]
    const editing = metas.find((m) => m.editing)?.editing ?? null
    peers.push({ userId: key, selected: latest.selected ?? null, editing })
  }
  return peers
}
