// Le spunte degli integratori, per il Cockpit.
//
// Dopo una spunta parte da solo un foglietto col giorno di oggi e il conto
// degli ultimi 30 giorni: il Cockpit lo mostra e basta. Pochi kB, sempre lo
// stesso posto nel Worker: resta solo l'ultimo. Il diario non si tocca.

import { db } from './db'
import { LOCAL_USER_ID } from './seed'
import { getUser } from './repo'
import { WORKER, deviceId } from './whoop'
import { collegato } from './autogestione'
import { dividi, integratoriDel, type VoceInteg } from './integratori'
import { orariDi, fasceDeiPasti } from '../tempo/orari'
import { shiftDate, todayLocal } from '../util/date'
import type { FasciaPasto, Meal } from './schema'

const U = LOCAL_USER_ID
const MANDATE = 'autog-prese-mandate'
const GIORNI = 30

export interface VoceOggi {
  momento: string
  n: number
  nome: string
  dose: string
  /** col pasto: il nome del pasto di oggi; fuori pasto: null */
  pasto: string | null
  /** l'ora prevista: del pasto segnato, della sua fascia, o quella scelta da te */
  ora: string | null
  /** l'istante della spunta */
  alle: string | null
  saltato?: true
}

export interface PreseCockpit {
  giorno: string
  voci: VoceOggi[]
  pasti: { nome: string; ora: string | null; segnata: boolean; saltato: boolean }[]
  seduta: { dalle: string; alle: string | null } | null
  trenta: {
    dal: string
    al: string
    /** giorni del conto, e quelli in cui hai segnato almeno una presa */
    giorni: number
    segnati: number
    previste: number
    prese: number
    voci: { nome: string; momento: string; previste: number; prese: number }[]
  } | null
}

const pastiDel = async (data: string): Promise<Meal[]> =>
  (await db.meals.where('date').equals(data).toArray()).filter((m) => m.userId === U).sort((a, b) => a.order - b.order)

/** Le voci previste di un giorno: senza quelle di un pasto saltato e non prese. */
function previste(voci: VoceInteg[], pasti: Meal[], fasce: FasciaPasto[], ore: Record<string, string>): VoceInteg[] {
  const saltati = new Set(pasti.filter((m) => m.saltato).map((m) => m.id))
  const fuori = new Set<string>()
  for (const [id, sue] of dividi(voci, pasti, fasce, ore).perPasto) {
    if (saltati.has(id)) for (const v of sue) if (!v.presa) fuori.add(v.chiave)
  }
  return voci.filter((v) => !fuori.has(v.chiave))
}

/** Gli ultimi 30 giorni, ieri compreso: oggi non e' ancora finito. Si parte dalla prima spunta. */
async function trenta(oggi: string, fasce: FasciaPasto[], ore: Record<string, string>): Promise<PreseCockpit['trenta']> {
  const prima = (await db.integPrese.orderBy('date').first())?.date
  const al = shiftDate(oggi, -1)
  if (!prima || prima > al) return null
  const inizio = shiftDate(oggi, -GIORNI)
  const dal = prima > inizio ? prima : inizio
  const conti = new Map<string, { nome: string; momento: string; previste: number; prese: number }>()
  let giorni = 0, segnati = 0
  for (let d = dal; d <= al; d = shiftDate(d, 1)) {
    const voci = await integratoriDel(d)
    if (!voci) continue
    giorni++
    if (voci.some((v) => v.presa)) segnati++
    for (const v of previste(voci, await pastiDel(d), fasce, ore)) {
      const k = `${v.nome}|${v.momento}`
      const c = conti.get(k) ?? { nome: v.nome, momento: v.momento, previste: 0, prese: 0 }
      c.previste++
      if (v.presa) c.prese++
      conti.set(k, c)
    }
  }
  if (!giorni) return null
  const voci = [...conti.values()]
  return {
    dal, al, giorni, segnati, voci,
    previste: voci.reduce((s, v) => s + v.previste, 0), prese: voci.reduce((s, v) => s + v.prese, 0),
  }
}

/** Il foglietto. Null se una tabella non e' mai arrivata. */
export async function presePerCockpit(oggi = todayLocal()): Promise<PreseCockpit | null> {
  const voci = await integratoriDel(oggi)
  if (!voci) return null
  const utente = await getUser()
  const fasce = orariDi(utente).pasti, ore = utente?.oreIntegratori ?? {}
  const pasti = await pastiDel(oggi)
  const perFascia = fasceDeiPasti(pasti, fasce)
  const oraDi = (m: Meal) => m.ora ?? perFascia.get(m.id)?.fascia.dalle ?? null
  const { perPasto, fuori } = dividi(voci, pasti, fasce, ore)
  const riga = (v: VoceInteg, pasto: Meal | null, ora: string | null): VoceOggi => ({
    momento: v.momento, n: v.n, nome: v.nome, dose: v.dose, pasto: pasto?.name ?? null, ora,
    alle: v.presa?.alle ?? null, ...(pasto?.saltato ? { saltato: true as const } : {}),
  })
  const seduta = (await db.sessions.where('date').equals(oggi).toArray())
    .filter((s) => s.userId === U && s.startedAt)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt)).pop()
  return {
    giorno: oggi,
    voci: [
      ...pasti.flatMap((m) => (perPasto.get(m.id) ?? []).map((v) => riga(v, m, oraDi(m)))),
      ...fuori.map((v) => riga(v, null, v.ora)),
    ],
    pasti: pasti.map((m) => ({ nome: m.name, ora: oraDi(m), segnata: !!m.ora, saltato: !!m.saltato })),
    seduta: seduta ? { dalle: seduta.startedAt, alle: seduta.finishedAt ?? null } : null,
    trenta: await trenta(oggi, fasce, ore),
  }
}

/** L'ultima volta che il foglietto e' arrivato al Worker. */
export const preseMandate = (): string | null => {
  try { return (JSON.parse(localStorage.getItem(MANDATE) || 'null') as { at: string } | null)?.at ?? null } catch { return null }
}

let inCorso: Promise<unknown> = Promise.resolve()

/** Manda il foglietto se e' cambiato qualcosa. Se non passa, riprova alla prossima spunta o riapertura. */
export function mandaPrese(): Promise<unknown> {
  inCorso = inCorso.then(async () => {
    if (!collegato()) return
    const p = await presePerCockpit()
    if (!p) return
    const testo = JSON.stringify(p)
    let prima: { testo?: string } | null = null
    try { prima = JSON.parse(localStorage.getItem(MANDATE) || 'null') } catch { /* illeggibile: si rimanda */ }
    if (prima?.testo === testo) return
    const r = await fetch(`${WORKER}/autogestione/prese`, {
      method: 'POST', keepalive: testo.length < 60_000,
      headers: { 'x-device': deviceId(), 'content-type': 'application/json' }, body: testo,
    })
    if (!r.ok) return
    localStorage.setItem(MANDATE, JSON.stringify({ testo, at: new Date().toISOString() }))
    window.dispatchEvent(new Event('prese-mandate'))
  }).catch(() => { /* niente rete: alla prossima */ })
  return inCorso
}
