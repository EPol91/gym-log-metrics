// Il recupero scritto nella scheda del giorno, per il timer.
//
// Lo stesso esercizio puo' stare in due giorni con recuperi diversi (lo squat:
// 180-240″ in D2, 150″ in D4), quindi non basta un numero solo per esercizio.
// Si legge la riga del giorno; con un intervallo il timer parte dal tempo piu'
// alto. Se ne scegli un altro dal menu vince il tuo, ricordato per QUEL
// recupero scritto: se nel piano cambia, si riparte da quello nuovo.

import type { Exercise, WorkoutTemplate } from '../db/schema'
import { pezziScheda, rigaTenuta } from './fonte'

/** «… · rec 180-240″ · …» → { chiave: '180-240', sec: 240 }. */
export function recuperoScritto(riga: string | null | undefined): { chiave: string; sec: number } | null {
  const m = riga?.match(/\brec (\d+)(?:\s*[-–]\s*(\d+))?\s*[″"]/)
  if (!m) return null
  const sec = Math.max(Number(m[1]), Number(m[2] ?? 0))
  return sec > 0 ? { chiave: m[2] ? `${m[1]}-${m[2]}` : m[1], sec } : null
}

/** Quello della scheda della seduta per un esercizio; null se la seduta e' libera o la riga non lo dice. */
export function recuperoDelGiorno(t: WorkoutTemplate | null | undefined, prescritto: Exercise | undefined) {
  if (!t || !prescritto) return null
  if (t.fuoriPiano) return recuperoScritto(rigaTenuta(t, prescritto.id))
  const codice = pezziScheda(t.name)?.codice
  if (!codice) return null
  const riga = (prescritto.settings ?? '').split('\n').find((r) => r.trim().match(/^🦠\s*(D\d+)\s*·/)?.[1] === codice)
  return recuperoScritto(riga)
}
