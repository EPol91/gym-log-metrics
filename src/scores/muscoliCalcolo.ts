import { bestE1rm, isWorkingSet } from '../metrics/metrics'
import type { Exercise, ExerciseEntry, SetEntry, WorkoutSession } from '../db/schema'

/**
 * La mappa dei muscoli (scena 3D 2): per ogni zona del corpo le serie degli
 * ultimi 7 giorni, la media delle 8 settimane prima, le ore dall'ultima volta
 * e gli esercizi fatti. Solo dati: non dice cosa fare in allenamento.
 *
 * Le zone sono quelle del corpo 3D (stesso ordine dei file in public/).
 */
export const ZONE = ['Petto', 'Deltoidi', 'Deltoide posteriore', 'Dorso alto', 'Dorsali', 'Lombari', 'Bicipiti', 'Tricipiti', 'Addome', 'Glutei', 'Quadricipiti', 'Femorali', 'Polpacci'] as const
export type Zona = typeof ZONE[number]

/**
 * In che zona va un esercizio. Il gruppo muscolare lo dice quasi sempre; le
 * spalle e la schiena si dividono col nome (rear delt, shrug, back extension…).
 */
export function zonaEsercizio(ex: Pick<Exercise, 'name' | 'muscle'>): Zona | null {
  const n = ex.name.toLowerCase()
  switch (ex.muscle) {
    case 'petto': return 'Petto'
    case 'spalle': return /rear|posterior|reverse|face pull|croci inverse|alzate a 90/.test(n) ? 'Deltoide posteriore' : 'Deltoidi'
    case 'schiena':
      if (/back extension|hyperext|iperestens|paravertebr|lombar|good morning/.test(n)) return 'Lombari'
      if (/shrug|scrollat|trapez|kelso|high row|upper back|presa larga|face pull/.test(n)) return 'Dorso alto'
      return 'Dorsali'
    case 'bicipiti': return 'Bicipiti'
    case 'tricipiti': return 'Tricipiti'
    case 'core': return 'Addome'
    case 'glutei': return 'Glutei'
    case 'quadricipiti': return 'Quadricipiti'
    case 'femorali': return 'Femorali'
    case 'polpacci': return 'Polpacci'
    default: return null
  }
}

export interface EsercizioSettimana { nome: string; serie: number; top: string; verso: '▲' | '▼' | '=' | '' }
export interface DatoMuscolo {
  /** serie allenanti negli ultimi 7 giorni */
  serie: number
  /** media per settimana nelle 8 settimane prima */
  media: number
  /** ore dall'ultima volta (null = mai negli ultimi 63 giorni) */
  ore: number | null
  es: EsercizioSettimana[]
}

const GIORNO = 86_400_000
const kg = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',')

export interface SedutaLetta { s: Pick<WorkoutSession, 'startedAt' | 'finishedAt'>; entries: Pick<ExerciseEntry, 'exerciseId'>[]; serie: SetEntry[][] }

/** Il conto, senza database: lo usano l'app (dati di Dexie) e il Cockpit (backup di ETP). */
export function calcolaMuscoli(lette: SedutaLetta[], esercizi: Map<string, Pick<Exercise, 'id' | 'name' | 'muscle'>>, ora = Date.now()): Record<Zona, DatoMuscolo> {
  const out = {} as Record<Zona, DatoMuscolo>
  const perSett = {} as Record<Zona, number>
  for (const z of ZONE) { out[z] = { serie: 0, media: 0, ore: null, es: [] }; perSett[z] = 0 }
  const ultima: Partial<Record<Zona, number>> = {}
  // Ogni esercizio, seduta per seduta: serve a dire come e' andata l'ultima volta (▲ ▼ =).
  const storia = new Map<string, { zona: Zona; nome: string; k: number; e1: number; sets: SetEntry[] }[]>()

  for (const { s, entries, serie } of lette) {
    const t = Date.parse(s.startedAt)
    const k = Math.floor((ora - t) / (7 * GIORNO)) // 0 = ultimi 7 giorni, 1…8 = le settimane prima
    if (k > 8 || k < 0) continue
    const fine = Date.parse(s.finishedAt ?? s.startedAt)
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      const ex = esercizi.get(e.exerciseId)
      if (!ex) continue
      const z = zonaEsercizio(ex)
      if (!z) continue
      const sets = serie[i].filter(isWorkingSet)
      if (!sets.length) continue
      if (k === 0) out[z].serie += sets.length
      else perSett[z] += sets.length
      ultima[z] = Math.max(ultima[z] ?? 0, fine)
      const l = storia.get(ex.id) ?? []
      l.push({ zona: z, nome: ex.name, k, e1: bestE1rm(sets), sets })
      storia.set(ex.id, l)
    }
  }

  for (const z of ZONE) {
    out[z].media = Math.round(perSett[z] / 8)
    const u = ultima[z]
    out[z].ore = u ? Math.max(0, Math.round((ora - u) / 3_600_000)) : null
  }
  for (const l of storia.values()) {
    const ult = l[l.length - 1]
    if (ult.k !== 0) continue
    const prima = l.length > 1 ? l[l.length - 2] : null
    const top = ult.sets.reduce((a, b) => (b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a))
    const verso = !prima || !prima.e1 ? '' : ult.e1 > prima.e1 * 1.005 ? '▲' : ult.e1 < prima.e1 * 0.995 ? '▼' : '='
    out[ult.zona].es.push({ nome: ult.nome, serie: ult.sets.length, top: `${kg(top.weight)} kg × ${top.reps}`, verso })
  }
  return out
}
