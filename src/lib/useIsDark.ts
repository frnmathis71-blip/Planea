import { useSyncExternalStore } from 'react'

/** Suit la classe .dark posée sur <html> par le sélecteur de thème. */
export function useIsDark(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const obs = new MutationObserver(onChange)
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
      return () => obs.disconnect()
    },
    () => document.documentElement.classList.contains('dark'),
  )
}
