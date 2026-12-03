import { useEffect, useRef, type RefObject } from 'react'
import type { IApi } from '@svar-ui/react-gantt'

/**
 * Navigation au clavier « façon tableur » dans la grille à gauche du Gantt.
 *
 * Le comportement d'origine de SVAR est pensé pour un arbre (Entrée ouvre/ferme
 * une phase, Tab sort de la grille). Ici :
 *   - flèches        : se déplacer de cellule en cellule
 *   - Entrée ou F2   : modifier la cellule
 *   - pendant la saisie : Entrée valide et descend, Tab / Maj+Tab valident et
 *     passent à la cellule modifiable suivante / précédente, Échap annule
 *   - double-clic    : modifier directement la cellule visée
 */

type Cell = { row: string; col: string }

type TableApi = {
  exec: (action: string, ev: Record<string, unknown>) => unknown
  getState: () => { editor: { id: unknown; column: string; type: string } | null }
}

// SVAR encode les identifiants texte sous la forme ":id"
const decodeId = (raw: string | null) => (raw == null ? null : raw.startsWith(':') ? raw.slice(1) : raw)

export function useGridKeyboard(
  api: IApi | null,
  containerRef: RefObject<HTMLElement | null>,
  columnIds: string[],
  editable: boolean,
  /** Entrée sur une cellule : renvoie true si l'action est prise en charge (ex. ouvrir les commentaires). */
  onActivate?: (row: string, col: string) => boolean,
) {
  const cell = useRef<Cell | null>(null)
  const activateRef = useRef(onActivate)
  useEffect(() => {
    activateRef.current = onActivate
  }, [onActivate])
  const colsRef = useRef(columnIds)
  useEffect(() => {
    colsRef.current = columnIds
  }, [columnIds])

  useEffect(() => {
    const root = containerRef.current
    if (!api || !root) return

    const table = () => (api as unknown as { getTable: (wait?: boolean) => TableApi | null }).getTable(false)
    const grid = () => root.querySelector<HTMLElement>('.wx-table-container[data-gantt-section="grid"], .wx-table-container')
    const rows = (): string[] => {
      const tasks = (api.getState() as unknown as { _tasks?: { id: unknown }[] })._tasks ?? []
      return tasks.map((t) => String(t.id))
    }
    const cols = () => colsRef.current

    const cellEl = (c: Cell) =>
      grid()?.querySelector<HTMLElement>(
        `.wx-row[data-id="${CSS.escape(':' + c.row)}"] .wx-cell[data-col-id="${CSS.escape(':' + c.col)}"]`,
      ) ?? null

    const focusCell = (c: Cell) => {
      cell.current = c
      // la grille se redessine après une modification : on attend la nouvelle cellule
      requestAnimationFrame(() => {
        const el = cellEl(c)
        if (el) {
          el.focus({ preventScroll: true })
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }
      })
    }

    const select = (row: string) => {
      const sel = (api.getState() as unknown as { _selected?: { id: unknown }[] })._selected ?? []
      if (sel.length !== 1 || String(sel[0].id) !== row) void api.exec('select-task', { id: row, show: true })
    }

    const openEditor = (c: Cell) => {
      const t = table()
      if (!t || !editable) return false
      t.exec('open-editor', { id: c.row, column: c.col })
      return !!t.getState().editor
    }

    /** Ouvre la prochaine cellule modifiable dans le sens donné (ligne suivante au besoin). */
    const openNext = (from: Cell, dir: 1 | -1) => {
      const r = rows()
      const c = cols()
      let ri = r.indexOf(from.row)
      let ci = c.indexOf(from.col)
      for (let guard = 0; guard < r.length * c.length; guard++) {
        ci += dir
        if (ci >= c.length) {
          ci = 0
          ri++
        } else if (ci < 0) {
          ci = c.length - 1
          ri--
        }
        if (ri < 0 || ri >= r.length) return
        const next = { row: r[ri], col: c[ci] }
        if (openEditor(next)) {
          cell.current = next
          select(next.row)
          return
        }
      }
    }

    const onKey = (e: KeyboardEvent) => {
      const g = grid()
      if (!g || !g.contains(e.target as Node)) return
      const t = table()
      const editor = t?.getState().editor ?? null
      const key = e.key

      if (editor && t) {
        const here: Cell = { row: String(editor.id), col: editor.column }
        const plainText = editor.type === 'text'
        if (key === 'Tab') {
          e.preventDefault()
          e.stopPropagation()
          t.exec('close-editor', {})
          // la mise à jour de la tâche redessine la grille : on enchaîne juste après
          setTimeout(() => openNext(here, e.shiftKey ? -1 : 1), 0)
        } else if (key === 'Enter' && plainText) {
          e.preventDefault()
          e.stopPropagation()
          t.exec('close-editor', {})
          const r = rows()
          const below = r[r.indexOf(here.row) + 1]
          if (below) select(below)
          focusCell({ row: below ?? here.row, col: here.col })
        } else if (key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          t.exec('close-editor', { ignore: true })
          focusCell(here)
        }
        return
      }

      // pas d'éditeur ouvert : navigation
      if ((e.target as HTMLElement).closest('input, textarea, select')) return
      const cur = cell.current
      if (!cur) return
      const r = rows()
      const c = cols()
      let ri = r.indexOf(cur.row)
      let ci = c.indexOf(cur.col)
      if (ri < 0 || ci < 0) return

      switch (key) {
        case 'ArrowUp':
          ri = Math.max(0, ri - 1)
          break
        case 'ArrowDown':
          ri = Math.min(r.length - 1, ri + 1)
          break
        case 'ArrowLeft':
          ci = Math.max(0, ci - 1)
          break
        case 'ArrowRight':
          ci = Math.min(c.length - 1, ci + 1)
          break
        case 'Home':
          ci = 0
          break
        case 'End':
          ci = c.length - 1
          break
        case 'Enter':
        case 'F2':
          e.preventDefault()
          e.stopPropagation()
          if (activateRef.current?.(cur.row, cur.col)) return
          openEditor(cur)
          return
        default:
          return
      }
      e.preventDefault()
      e.stopPropagation()
      const next = { row: r[ri], col: c[ci] }
      if (next.row !== cur.row) select(next.row)
      focusCell(next)
    }

    const locateCell = (target: EventTarget | null): Cell | null => {
      const el = (target as HTMLElement | null)?.closest?.('.wx-cell[data-col-id]')
      const rowEl = el?.closest('.wx-row[data-id]')
      const row = decodeId(rowEl?.getAttribute('data-id') ?? null)
      const col = decodeId(el?.getAttribute('data-col-id') ?? null)
      return row && col && cols().includes(col) ? { row, col } : null
    }

    // SVAR donne le focus à la grille au clic, sans « preventScroll » : quand le
    // Gantt dépasse de l'écran, toute la page défile entre les deux clics d'un
    // double-clic, qui arrive alors sur la ligne d'en dessous. On force donc
    // « preventScroll » sur les éléments que SVAR focalise.
    const noScrollFocus = (root: Element) => {
      root.querySelectorAll<HTMLElement>('.wx-table-box, [tabindex]').forEach((el) => {
        if ((el as HTMLElement & { __planeaFocus?: boolean }).__planeaFocus) return
        ;(el as HTMLElement & { __planeaFocus?: boolean }).__planeaFocus = true
        const focus = HTMLElement.prototype.focus
        el.focus = (opts?: FocusOptions) => focus.call(el, { ...opts, preventScroll: true })
      })
    }

    const onPointer = (e: Event) => {
      const g = grid()
      if (!g || !g.contains(e.target as Node)) return
      noScrollFocus(g)
      const c = locateCell(e.target)
      if (c) cell.current = c
    }

    // Le double-clic sur une ligne pas encore sélectionnée est perdu par SVAR
    // (le premier clic la sélectionne et redessine) : on ouvre l'éditeur nous-mêmes.
    const onDbl = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      const g = grid()
      // la cellule a pu être remplacée entre les deux clics : on se fie alors au dernier pointerdown
      if (!g || (target.isConnected && !g.contains(target)) || target.closest('.wx-editor')) return
      const c = locateCell(target) ?? cell.current
      if (!c) return
      setTimeout(() => {
        if (!table()?.getState().editor) openEditor(c)
      }, 0)
    }

    root.addEventListener('keydown', onKey, true)
    root.addEventListener('pointerdown', onPointer, true)
    root.addEventListener('dblclick', onDbl, true)
    return () => {
      root.removeEventListener('keydown', onKey, true)
      root.removeEventListener('pointerdown', onPointer, true)
      root.removeEventListener('dblclick', onDbl, true)
    }
  }, [api, containerRef, editable])
}
