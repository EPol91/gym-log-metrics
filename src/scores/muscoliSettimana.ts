import { db } from '../db/db'
import { LOCAL_USER_ID } from '../db/seed'
import { calcolaMuscoli, type Zona, type DatoMuscolo } from './muscoliCalcolo'

export { ZONE, zonaEsercizio, type Zona, type DatoMuscolo, type EsercizioSettimana } from './muscoliCalcolo'

const GIORNO = 86_400_000

/** La mappa dei muscoli dell'app: legge le sedute delle ultime 9 settimane e fa il conto. */
export async function muscoliSettimana(ora = Date.now()): Promise<Record<Zona, DatoMuscolo>> {
  const da = new Date(ora - 63 * GIORNO).toISOString()
  const sedute = (await db.sessions.where('userId').equals(LOCAL_USER_ID).toArray())
    .filter((s) => s.startedAt >= da && !s.deleted)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  const esercizi = new Map((await db.exercises.where('userId').equals(LOCAL_USER_ID).toArray()).map((e) => [e.id, e]))

  // Letture in parallelo e solo con «uguale a» (anyOf su IndexedDB e' lentissimo: 16 s per 20 sedute).
  const lette = await Promise.all(sedute.map(async (s) => {
    const entries = await db.exerciseEntries.where('sessionId').equals(s.id).toArray()
    const serie = await Promise.all(entries.map((e) => db.sets.where('entryId').equals(e.id).toArray()))
    return { s, entries, serie }
  }))

  return calcolaMuscoli(lette, esercizi, ora)
}
