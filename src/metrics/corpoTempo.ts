import type { BodyMeasurement } from '../db/schema'
import { shiftDate, todayLocal } from '../util/date'

/**
 * Il corpo nel tempo (scena 3D 1, «Il tuo corpo»): le tue misure settimana
 * per settimana, dalla prima con le circonferenze a oggi, e dopo oggi la
 * tendenza delle ultime 10 settimane che rallenta. Una tendenza, non una promessa.
 */
export const CAMPI = ['peso', 'bf', 'vita', 'torace', 'braccio', 'coscia'] as const
export type Campo = typeof CAMPI[number]
export type Misure = Record<Campo, number | null>
const DA: Record<Campo, 'weight' | 'bodyFat' | 'waist' | 'chest' | 'arm' | 'thigh'> = {
  peso: 'weight', bf: 'bodyFat', vita: 'waist', torace: 'chest', braccio: 'arm', coscia: 'thigh',
}
const CIRC: Campo[] = ['vita', 'torace', 'braccio', 'coscia']
/** Quanto si guarda avanti dopo oggi. */
export const SETT_AVANTI = 12

const ms = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) }
const settTra = (a: string, b: string) => (ms(b) - ms(a)) / (7 * 86_400_000)

interface Punto { w: number; v: number }
function valore(s: Punto[], w: number): number | null {
  if (!s.length) return null
  if (w <= s[0].w) return s[0].v
  const u = s[s.length - 1]
  if (w >= u.w) return u.v
  let i = 1
  while (s[i].w < w) i++
  const a = s[i - 1], b = s[i]
  return b.w === a.w ? b.v : a.v + (b.v - a.v) * (w - a.w) / (b.w - a.w)
}

export interface CorpoTempo {
  inizio: string
  oggi: string
  /** Settimane da inizio a oggi. */
  settOggi: number
  /** Fine della linea del tempo: oggi + 12 settimane se c'e' una tendenza, se no oggi. */
  settFine: number
  proiezione: boolean
  /** Il giorno dell'ultima misura con le circonferenze. */
  ultimaCirc: string | null
  a: (w: number) => Misure
  data: (w: number) => string
}

export function corpoTempo(rows: BodyMeasurement[], oggi = todayLocal()): CorpoTempo | null {
  const righe = rows.filter((r) => !r.deleted && r.date <= oggi).sort((a, b) => a.date.localeCompare(b.date))
  if (!righe.length) return null
  const conCirc = righe.filter((r) => CIRC.some((c) => r[DA[c]] != null))
  const inizio = (conCirc[0] ?? righe[0]).date
  const settOggi = Math.max(0, settTra(inizio, oggi))

  const serie = {} as Record<Campo, Punto[]>
  for (const c of CAMPI) serie[c] = righe.filter((r) => r[DA[c]] != null).map((r) => ({ w: settTra(inizio, r.date), v: r[DA[c]] as number }))
  // Il peso di un giorno balla: media dei 7 giorni attorno a ogni pesata.
  serie.peso = serie.peso.map((p) => {
    const vicini = serie.peso.filter((q) => Math.abs(q.w - p.w) <= 3 / 7)
    return { w: p.w, v: vicini.reduce((t, q) => t + q.v, 0) / vicini.length }
  })

  // Tendenza: la pendenza delle ultime 10 settimane (o meno, se i dati sono meno), che rallenta.
  const pendenza = {} as Record<Campo, number>
  for (const c of CAMPI) {
    const s = serie[c]
    const arco = s.length ? Math.min(10, settOggi - s[0].w) : 0
    const u = valore(s, settOggi), b = valore(s, settOggi - arco)
    pendenza[c] = arco >= 3 && u != null && b != null ? (u - b) / arco : 0
  }
  const proiezione = CAMPI.some((c) => pendenza[c] !== 0)

  const a = (w: number): Misure => {
    const o = {} as Misure
    const x = Math.max(0, w - settOggi)
    const fatto = (1 - Math.pow(0.96, x)) / 0.04
    for (const c of CAMPI) {
      const v = valore(serie[c], Math.min(w, settOggi))
      o[c] = v == null ? null : v + pendenza[c] * fatto
    }
    if (o.bf != null) o.bf = Math.max(9, o.bf)
    return o
  }
  return {
    inizio, oggi, settOggi,
    settFine: proiezione ? settOggi + SETT_AVANTI : settOggi,
    proiezione,
    ultimaCirc: conCirc.length ? conCirc[conCirc.length - 1].date : null,
    a,
    data: (w) => shiftDate(inizio, Math.round(w * 7)),
  }
}

/** Come deformare il corpo 3D: torace, vita, braccio, coscia, polpaccio rispetto a oggi (0 = com'e' oggi). */
export function fattori(m: Misure, oggi: Misure): number[] {
  const f = (c: Campo) => (m[c] != null && oggi[c] ? (m[c] as number) / (oggi[c] as number) - 1 : 0)
  return [f('torace'), f('vita'), f('braccio'), f('coscia'), 0]
}
