import { db } from '../db/db'
import { LOCAL_USER_ID } from '../db/seed'
import { whoopDay } from '../db/whoop'
import { statoDieta } from '../rs/dieta'
import { confrontoSeduta } from './confronto'
import { isWorkingSet } from '../metrics/metrics'
import { lunediDi, shiftDate, todayLocal } from '../util/date'

/**
 * Il riepilogo della domenica (scena 3D 7b, le carte): la settimana da lunedi'
 * a oggi in sei carte. Solo i tuoi dati; una carta senza dati non c'e'.
 */
export type Carta =
  | { k: 'apertura'; settimana: number; periodo: string }
  | { k: 'corpo'; pesi: { sett: number; kg: number | null }[]; media: number; delta: number | null }
  | { k: 'anello'; aderenza: number; precisione: number | null; extra: number; sostituzioni: number; /** pasti fuori dal check-in (Cockpit) */ fuori?: number }
  | { k: 'barre'; sedute: { giorno: string; serie: number; record: boolean }[]; serie: number; volume: number | null; record: number }
  | { k: 'notti'; notti: { giorno: string; ore: number | null }[]; media: number; corte: number }
  | { k: 'fine'; settimana: number; riga?: string }

const GG = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab']
const giornoDi = (iso: string) => GG[new Date(iso + 'T00:00:00').getDay()]
const ggmm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
const media = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)

/** Numero della settimana (ISO 8601, quella dei calendari: comincia di lunedi'). */
export function settimanaIso(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)) // il giovedi' della settimana decide l'anno
  const inizio = Date.UTC(t.getUTCFullYear(), 0, 1)
  return Math.ceil(((t.getTime() - inizio) / 86_400_000 + 1) / 7)
}

export async function riepilogoSettimana(oggi = todayLocal()): Promise<Carta[]> {
  const lun = lunediDi(oggi)
  const giorni = Array.from({ length: 7 }, (_, i) => shiftDate(lun, i)).filter((g) => g <= oggi)
  const n = settimanaIso(lun)
  const carte: Carta[] = [{ k: 'apertura', settimana: n, periodo: `${ggmm(lun)} – ${ggmm(shiftDate(lun, 6))}.${lun.slice(0, 4)}` }]

  // Peso: la media di ogni settimana, le ultime 8.
  const misure = await db.bodyMeasurements.where('userId').equals(LOCAL_USER_ID).toArray()
  const pesi = Array.from({ length: 8 }, (_, i) => {
    const l = shiftDate(lun, -7 * (7 - i)), d = shiftDate(l, 6)
    const v = media(misure.filter((m) => !m.deleted && m.date >= l && m.date <= d && m.date <= oggi).map((m) => m.weight))
    return { sett: settimanaIso(l), kg: v == null ? null : Math.round(v * 10) / 10 }
  })
  const ora = pesi[7].kg, prima = pesi[6].kg
  if (ora != null) carte.push({ k: 'corpo', pesi, media: ora, delta: prima != null ? Math.round((ora - prima) * 10) / 10 : null })

  // Dieta: solo i giorni col piano del coach.
  const aderenze: number[] = [], precisioni: number[] = []
  let extra = 0, sostituzioni = 0
  for (const g of giorni) {
    const s = await statoDieta(g)
    if (!s.attiva) continue
    if (s.aderenza != null) aderenze.push(s.aderenza)
    if (s.precisione != null) precisioni.push(s.precisione)
    extra += s.pastiExtra
    sostituzioni += s.righe.filter((r) => r.sostituita).length
  }
  const ad = media(aderenze), pr = media(precisioni)
  if (ad != null) carte.push({ k: 'anello', aderenza: Math.round(ad), precisione: pr == null ? null : Math.round(pr), extra, sostituzioni })

  // Allenamento: serie per seduta, i record, il volume contro la settimana prima.
  const tutte = (await db.sessions.where('userId').equals(LOCAL_USER_ID).toArray()).filter((s) => s.finishedAt && !s.deleted)
  const volumeDi = async (ids: string[]) => {
    let kg = 0
    for (const id of ids) for (const e of await db.exerciseEntries.where('sessionId').equals(id).toArray())
      for (const x of (await db.sets.where('entryId').equals(e.id).toArray()).filter(isWorkingSet)) kg += x.weight * x.reps
    return kg
  }
  const diQuesta = tutte.filter((s) => giorni.includes(s.date)).sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  if (diQuesta.length) {
    const sedute: { giorno: string; serie: number; record: boolean }[] = []
    for (const s of diQuesta) {
      const c = await confrontoSeduta(s.id)
      sedute.push({ giorno: giornoDi(s.date), serie: c?.serie.ora ?? 0, record: !!c?.righe.some((r) => r.pr) })
    }
    const l0 = shiftDate(lun, -7)
    const ieri = tutte.filter((s) => s.date >= l0 && s.date < lun && s.date <= shiftDate(l0, giorni.length - 1)).map((s) => s.id)
    const vOra = await volumeDi(diQuesta.map((s) => s.id)), vPrima = ieri.length ? await volumeDi(ieri) : 0
    carte.push({
      k: 'barre', sedute, serie: sedute.reduce((t, s) => t + s.serie, 0),
      volume: vPrima > 0 ? Math.round((vOra / vPrima - 1) * 100) : null,
      record: sedute.filter((s) => s.record).length,
    })
  }

  // Sonno: le notti di WHOOP, con la linea delle 6 ore.
  const notti: { giorno: string; ore: number | null }[] = []
  for (const g of giorni) notti.push({ giorno: giornoDi(g), ore: (await whoopDay(g))?.sleepHours ?? null })
  const ore = notti.flatMap((x) => (x.ore == null ? [] : [x.ore]))
  if (ore.length) carte.push({ k: 'notti', notti, media: media(ore)!, corte: ore.filter((h) => h < 6).length })

  carte.push({ k: 'fine', settimana: n })
  return carte
}
