import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth/context'
import type { AppNotification } from './database.types'
import { supabase } from './supabase'

const PAGE = 30

/**
 * Notifications de la personne connectée (mentions, commentaires sur ses tâches).
 * Les nouvelles arrivent en direct sur son canal privé « user:<id> »,
 * alimenté par la base (migration 20261206000000_comments.sql).
 */
export function useNotifications() {
  const { user } = useAuth()
  const userId = user?.id
  const [items, setItems] = useState<AppNotification[]>([])
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    if (!userId) return
    const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(PAGE)
    setItems(data ?? [])
    setLoaded(true)
  }, [userId])

  useEffect(() => {
    if (!userId) return
    void load()
    const channel = supabase.channel(`user:${userId}`, { config: { private: true } })
    channel.on('broadcast', { event: 'INSERT' }, (msg) => {
      const n = (msg.payload as { record?: AppNotification } | undefined)?.record
      if (!n || n.recipient_id !== userId) return
      setItems((prev) => (prev.some((p) => p.id === n.id) ? prev : [n, ...prev].slice(0, PAGE)))
    })
    channel.subscribe((s) => {
      // après une coupure, on recharge pour ne rien manquer
      if (s === 'SUBSCRIBED') void load()
    })
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [load, userId])

  const markRead = useCallback(async (ids: string[]) => {
    if (!ids.length) return
    setItems((prev) => prev.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n)))
    await supabase.from('notifications').update({ read: true }).in('id', ids)
  }, [])

  const unread = useMemo(() => items.filter((n) => !n.read), [items])

  return { items, unread, loaded, markRead, markAllRead: () => markRead(unread.map((n) => n.id)) }
}
