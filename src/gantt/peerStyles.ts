// Indicateurs de présence dans le Gantt : « Léa modifie… » sur la ligne, contour
// de couleur sur la barre, liseré sur la tâche que quelqu'un regarde.
// On génère des règles CSS ciblant les attributs data-id de SVAR : elles
// survivent aux redessins du Gantt, sans toucher à son DOM.

import type { Peer } from '../lib/useProjectRealtime'

export type PeerInfo = { name: string; color: string }

/** Échappe une valeur placée entre guillemets dans du CSS (sélecteur ou `content`). */
export function cssString(value: string): string {
  return value.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)
}

const safeColor = (c: string | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : '#64748b')

/** Liste lisible de prénoms : « Léa », « Léa et Tom », « Léa, Tom et Inès ». */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`
}

export function editingLabel(names: string[]): string {
  return `${joinNames(names)} ${names.length > 1 ? 'modifient' : 'modifie'}…`
}

export function peerStyles(peers: Peer[], infoOf: (userId: string) => PeerInfo | undefined): string {
  const editing = new Map<string, PeerInfo[]>()
  const viewing = new Map<string, PeerInfo>()
  for (const p of peers) {
    const info = infoOf(p.userId)
    if (!info) continue // pas (ou plus) membre du projet : on n'affiche rien
    if (p.editing) editing.set(p.editing, [...(editing.get(p.editing) ?? []), info])
    if (p.selected && p.selected !== p.editing && !viewing.has(p.selected)) viewing.set(p.selected, info)
  }

  const rules: string[] = []
  const sel = (id: string) => `[data-id=":${cssString(id)}"]`
  for (const [id, who] of viewing) {
    if (editing.has(id)) continue
    rules.push(`.planea-gantt .wx-row${sel(id)}{box-shadow:inset 3px 0 0 ${safeColor(who.color)}}`)
  }
  for (const [id, who] of editing) {
    const color = safeColor(who[0].color)
    rules.push(`.planea-gantt .wx-row${sel(id)}{box-shadow:inset 3px 0 0 ${color}}`)
    rules.push(`.planea-gantt .wx-bar${sel(id)}{outline:2px solid ${color};outline-offset:2px}`)
    rules.push(
      `.planea-gantt .wx-row${sel(id)} .wx-cell[data-col-id=":text"]::after{content:"${cssString(editingLabel(who.map((w) => w.name)))}";background:${color}}`,
    )
  }
  return rules.join('\n')
}
