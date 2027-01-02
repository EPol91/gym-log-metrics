// Il peso dopo una cena salata: di quanto sale e in quante mattine rientra.
//
// Il confronto e' con la mattina della cena, non con la media della settimana:
// quella si porta dietro l'andamento e fa sembrare la salita piu' piccola. Lo
// usano il Lab e i kit, cosi' dicono lo stesso numero. Sono mediane: una cena
// fuori scala non sposta il resto.

import { db } from './db'
import { LOCAL_USER_ID } from './seed'
import { shiftDate } from '../util/date'

const U = LOCAL_USER_ID

/** I tag tuoi che spiegano un peso salito per l'acqua. */
export const SALATI = /salat|sushi|ayce|ristorante|pizza|alcol|pasto libero|serata|piccante|fast food/i
const SUSHI = /sushi|ayce/i
/** Entro tre etti dalla mattina della cena sei rientrato. */
export const RIENTRATO = 0.3
export const MATTINE = 4

export interface SeraSalata { d: string; sushi: boolean; tag?: string }

const vivi = <T extends { userId: string; deleted?: boolean }>(r: T[]) => r.filter((x) => x.userId === U && !x.deleted)
export const mediana = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2 }

/** Le cene salate: quelle segnate coi tag e quelle piu' vecchie scritte nel kit. */
export async function sereSalate(): Promise<SeraSalata[]> {
  const [misure, kit] = await Promise.all([db.bodyMeasurements.filter((m) => !!m.tags?.length).toArray(), db.kit.toArray()])
  const m = new Map<string, SeraSalata>()
  for (const k of vivi(kit)) for (const s of k.sere ?? []) m.set(s.d, { d: s.d, sushi: !!s.sushi })
  for (const b of vivi(misure)) for (const t of b.tags ?? []) {
    if (!SALATI.test(t.t)) continue
    const d = t.ieri ? shiftDate(b.date, -1) : b.date, c = m.get(d)
    m.set(d, { d, sushi: !!c?.sushi || SUSHI.test(t.t), tag: c?.tag && SUSHI.test(c.tag) ? c.tag : t.t })
  }
  return [...m.values()].sort((a, b) => a.d.localeCompare(b.d))
}

export async function pesiDi(date: string[]): Promise<Map<string, number>> {
  const r = await db.bodyMeasurements.where('date').anyOf([...new Set(date)]).toArray()
  return new Map(vivi(r).filter((m) => m.weight).map((m) => [m.date, m.weight]))
}

/** I chili in piu' dalla mattina della cena (0) alle quattro dopo. Si ferma alla cena salata successiva. */
export function dopoLaCena(d: string, pesi: Map<string, number>, salate: Set<string>, oggi: string): (number | null)[] {
  const b = pesi.get(d)
  if (!b) return []
  const out: (number | null)[] = []
  for (let k = 0; k <= MATTINE; k++) {
    const g = shiftDate(d, k)
    if (k > 1 && salate.has(shiftDate(g, -1))) break
    const p = pesi.get(g)
    out.push(p && g <= oggi ? Math.round((p - b) * 100) / 100 : null)
  }
  return out
}

/** Com'e' andata le altre volte, senza kit: la mediana mattina per mattina. Meno di tre volte non fa una curva. */
export async function solitoRientro(sushi: boolean, prima: string): Promise<{ curva: (number | null)[]; volte: number }> {
  const [sere, usi] = await Promise.all([sereSalate(), db.kitUsi.toArray()])
  const salate = new Set(sere.map((s) => s.d))
  const colKit = new Set(vivi(usi).filter((u) => u.kit.misura === 'peso' && u.sera).map((u) => u.sera!))
  const buone = (solo: boolean) => sere.filter((s) => s.d < prima && !colKit.has(s.d) && (!solo || s.sushi))
  // Il sushi si confronta col sushi; le altre cene con tutte.
  const scelte = sushi && buone(true).length >= 5 ? buone(true) : buone(false)
  const pesi = await pesiDi(scelte.flatMap((s) => Array.from({ length: MATTINE + 1 }, (_, k) => shiftDate(s.d, k))))
  const righe = scelte.map((s) => dopoLaCena(s.d, pesi, salate, prima)).filter((v) => v[1] != null)
  const curva = Array.from({ length: MATTINE + 1 }, (_, k) => {
    const c = righe.map((v) => v[k]).filter((v): v is number => v != null)
    return c.length >= 3 ? Math.round(mediana(c) * 100) / 100 : null
  })
  return { curva, volte: righe.length }
}
