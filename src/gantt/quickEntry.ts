// Saisie rapide : « Rédaction 12/12 3j » -> titre, date de début et durée.
// Raccourcis reconnus à la fin du texte (dans n'importe quel ordre) :
//   durée : 3j, 3 j, 3 jours, 2sem, 2 semaines, 0j (= jalon)
//   date  : 12/12, 12/12/2026, 12-12, auj, aujourd'hui, demain, lundi … dimanche

import { addDays, formatDay, parseDay } from './dates'

export type QuickEntry = { title: string; start?: string; duration?: number }

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']

const DURATION_RE = /^(\d{1,3})\s*(j|jr|jrs|jour|jours|s|sem|semaine|semaines)$/i
const DATE_RE = /^(?:le\s+)?(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/i

function parseDate(token: string, today: string): string | undefined {
  const t = token.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^le\s+/, '')
  if (t === 'auj' || t === "aujourd'hui" || t === 'aujourd’hui') return today
  if (t === 'demain') return addDays(today, 1)
  const wd = WEEKDAYS.indexOf(t)
  if (wd >= 0) {
    // prochain jour de ce nom, jamais aujourd'hui
    const now = parseDay(today).getDay()
    const delta = (wd - now + 7) % 7 || 7
    return addDays(today, delta)
  }
  const m = DATE_RE.exec(t)
  if (!m) return undefined
  const day = Number(m[1])
  const month = Number(m[2])
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined
  const ref = parseDay(today)
  let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : ref.getFullYear()
  const candidate = () => new Date(year, month - 1, day)
  if (candidate().getMonth() !== month - 1) return undefined // 31/02…
  // sans année : une date passée de plus de 2 mois désigne l'an prochain
  if (!m[3] && candidate().getTime() < ref.getTime() - 60 * 86_400_000) year += 1
  return formatDay(candidate())
}

function parseDuration(token: string): number | undefined {
  const m = DURATION_RE.exec(token)
  if (!m) return undefined
  const n = Number(m[1])
  return /^s/i.test(m[2]) ? n * 7 : n
}

export function parseQuickEntry(input: string, today: string): QuickEntry {
  // « 3 j » et « le 12/12 » : on recolle les morceaux avant de découper
  const words = input
    .trim()
    .replace(/(\d)\s+(j|jours?|sem(?:aines?)?)\b/gi, '$1$2')
    .replace(/\ble\s+(\d)/gi, '$1')
    .split(/\s+/)
    .filter(Boolean)
  const out: QuickEntry = { title: '' }
  // on lit les raccourcis depuis la fin tant qu'ils sont reconnus
  while (words.length > 1) {
    const last = words[words.length - 1]
    const duration = out.duration === undefined ? parseDuration(last) : undefined
    if (duration !== undefined) {
      out.duration = duration
      words.pop()
      continue
    }
    const date = out.start === undefined ? parseDate(last, today) : undefined
    if (date !== undefined) {
      out.start = date
      words.pop()
      continue
    }
    break
  }
  out.title = words.join(' ')
  return out
}
