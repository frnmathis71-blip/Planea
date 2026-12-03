import type { IScaleConfig } from '@svar-ui/react-gantt'

export type Zoom = 'day' | 'week' | 'month'

const monthYear = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
const monthShort = new Intl.DateTimeFormat('fr-FR', { month: 'short' })
const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'narrow' })

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export const zoomConfig: Record<Zoom, { label: string; cellWidth: number; scales: IScaleConfig[] }> = {
  day: {
    label: 'Jour',
    cellWidth: 38,
    scales: [
      { unit: 'month', step: 1, format: (d: Date) => cap(monthYear.format(d)) },
      { unit: 'day', step: 1, format: (d: Date) => `${weekday.format(d)} ${d.getDate()}` },
    ],
  },
  week: {
    label: 'Semaine',
    cellWidth: 96,
    scales: [
      { unit: 'month', step: 1, format: (d: Date) => cap(monthYear.format(d)) },
      { unit: 'week', step: 1, format: (d: Date) => dayMonth.format(d) },
    ],
  },
  month: {
    label: 'Mois',
    cellWidth: 110,
    scales: [
      { unit: 'year', step: 1, format: (d: Date) => String(d.getFullYear()) },
      { unit: 'month', step: 1, format: (d: Date) => cap(monthShort.format(d).replace('.', '')) },
    ],
  },
}

/** Grise les week-ends et repère le jour courant (vues Jour). */
export function highlightTime(date: Date, unit: string): string {
  if (unit !== 'day') return ''
  const now = new Date()
  const isToday = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  const weekend = date.getDay() === 0 || date.getDay() === 6
  return [weekend ? 'wx-weekend' : '', isToday ? 'planea-today' : ''].filter(Boolean).join(' ')
}
