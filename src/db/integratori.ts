// Gli integratori: la tabella scritta nel Cockpit (il portapillole) e le prese.
//
// La tabella la manda il Cockpit al Worker; qui si legge e basta, uno scomparto
// per voce, coi posti suoi (mai riordinarli: e' il portapillole vero). Nome,
// dose e momento sono i suoi: l'app non aggiunge e non corregge niente.
//
// Le tabelle arrivate si tengono tutte: ogni giorno si legge con quella che
// valeva allora, cosi' cambiarla oggi non cambia i giorni passati.
// Le prese si scrivono solo quando tocchi tu.

import { db, nowISO } from './db'
import { LOCAL_USER_ID } from './seed'
import { updateUser, getUser } from './repo'
import { WORKER, deviceId } from './whoop'
import { collegato } from './autogestione'
import { shiftDate, todayLocal } from '../util/date'
import { fasceDeiPasti, minuti } from '../tempo/orari'
import type { FasciaPasto, Integratore, IntegPresa, IntegTabella, Meal } from './schema'

const U = LOCAL_USER_ID
const LETTO = 'autog-integratori-letto'
/** Dove stava la tabella prima di avere un posto nel database (14.12). */
const VECCHIA = 'autog-integratori'
/** Cambia di rado: una lettura ogni mezz'ora basta e avanza. */
const OGNI_MS = 30 * 60 * 1000

// ---------- la tabella ----------

interface Arrivata { ver: string; at: string; da: string; cfg: IntegTabella['cfg']; celle: Integratore[] }

const buona = (t: Partial<Arrivata> | null): t is Arrivata => !!t?.ver && !!t.at && !!t.cfg && Array.isArray(t.celle)

/** Una versione nuova si aggiunge; una gia' vista resta com'e', con la sua data. */
async function tieni(t: Arrivata): Promise<boolean> {
  return db.transaction('rw', db.integTabelle, async () => {
    if (await db.integTabelle.get(t.ver)) return false
    const ora = nowISO()
    await db.integTabelle.add({ id: t.ver, userId: U, createdAt: ora, updatedAt: ora, at: t.at, da: t.da ?? '', cfg: t.cfg, celle: t.celle })
    return true
  })
}

const mie = <T extends { userId: string }>(righe: T[]): T[] => righe.filter((r) => r.userId === U)
const ultima = (tabelle: IntegTabella[]): IntegTabella | null =>
  [...tabelle].sort((a, b) => a.at.localeCompare(b.at)).pop() ?? null

/** L'ultima arrivata. */
export async function tabellaDiOggi(): Promise<IntegTabella | null> {
  return ultima(mie(await db.integTabelle.toArray()))
}

/** Il giorno, qui, in cui la tabella e' arrivata. */
const giornoDi = (iso: string): string => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export type EsitoLettura = 'nuova' | 'uguale' | 'niente' | 'errore' | 'scollegato' | 'presto'

/** Chiede la tabella al Worker; se non arriva resta quella che c'era. */
export async function aggiornaIntegratori(forza = false): Promise<EsitoLettura> {
  try {
    const v = localStorage.getItem(VECCHIA)
    if (v) {
      const t = JSON.parse(v) as Partial<Arrivata>
      if (buona(t)) await tieni(t)
      localStorage.removeItem(VECCHIA)
    }
  } catch { /* illeggibile: la ridara' il Worker */ }
  if (!collegato()) return 'scollegato'
  try {
    if (!forza && Date.now() - Number(localStorage.getItem(LETTO) || 0) < OGNI_MS) return 'presto'
    const r = await fetch(`${WORKER}/autogestione/integratori`, { headers: { 'x-device': deviceId() } })
    if (r.status === 404) { localStorage.setItem(LETTO, String(Date.now())); return 'niente' }
    if (!r.ok) return 'errore'
    const t = await r.json() as Partial<Arrivata>
    if (!buona(t)) return 'errore'
    localStorage.setItem(LETTO, String(Date.now()))
    // Cloudflare puo' ridare per un minuto quella di prima: non si torna indietro.
    const prima = await tabellaDiOggi()
    if (prima && t.at <= prima.at) return 'uguale'
    return await tieni(t) ? 'nuova' : 'uguale'
  } catch { return 'errore' }
}

// ---------- i momenti ----------

/** «Pranzo + Cena» = due volte al giorno. */
export const momentiDi = (m: string): string[] => m.split(' + ').map((x) => x.trim()).filter(Boolean)

/** «Pre-Nanna» → «Pre-nanna», come nel Cockpit. */
export const nomeMomento = (m: string): string => m.charAt(0) + m.slice(1).toLowerCase()

/** L'ordine della giornata: lo stesso di «Così lo vede ETP» nel Cockpit. */
const ORDINE = ['Mattino a Digiuno', 'Colazione', 'Mattina', 'Pranzo', 'Pre-Workout', 'Intra-Workout', 'Post-Workout', 'Cena', 'Sera', 'Pre-Nanna']
const posto = (m: string) => { const i = ORDINE.indexOf(m); return i < 0 ? ORDINE.length : i }

/** Da dove parte il foglio dell'ora, la prima volta: non vale niente finche' non confermi. */
export const PARTENZA: Record<string, string> = {
  'Mattino a Digiuno': '07:00', Colazione: '08:00', Mattina: '10:00', Pranzo: '13:00', 'Pre-Workout': '17:15',
  'Intra-Workout': '18:45', 'Post-Workout': '20:00', Cena: '22:00', Sera: '21:00', 'Pre-Nanna': '23:30',
}

/** Colazione, Pranzo e Cena sono le tue fasce; gli altri momenti non hanno un pasto. */
function fasciaDelMomento(momento: string, fasce: FasciaPasto[]): number | null {
  const parola = /^(colazione|pranzo|cena)$/i.exec(momento)?.[1].toLowerCase()
  if (!parola || !fasce.length) return null
  const i = fasce.findIndex((f) => f.nome.toLowerCase().includes(parola))
  if (i >= 0) return i
  // Fasce con un altro nome: la prima, l'ultima, e per il pranzo quella piu' vicina alle 13.
  if (parola === 'colazione') return 0
  if (parola === 'cena') return fasce.length - 1
  const meta = (f: FasciaPasto) => Math.abs((minuti(f.dalle) + minuti(f.alle)) / 2 - 780)
  const inMezzo = fasce.map((f, k) => ({ k, d: meta(f) })).slice(1, -1).sort((a, b) => a.d - b.d)
  return inMezzo[0]?.k ?? null
}

/** Va mangiato col pasto di quel momento: sta nel pasto, non in «Fuori pasto». */
const colPasto = (v: { pasto: boolean | null; momento: string }, fasce: FasciaPasto[]) =>
  v.pasto !== false && fasciaDelMomento(v.momento, fasce) != null

/**
 * Le ore dopo mezzanotte sono ancora la sera di quel giorno: la pre-nanna
 * delle 00:30 di lunedi' e' quella di lunedi' sera.
 */
export const FINE_NOTTE = '04:00'
export function istante(data: string, ora: string): number {
  return new Date(`${ora < FINE_NOTTE ? shiftDate(data, 1) : data}T${ora}:00`).getTime()
}

// ---------- le prese ----------

/** Uno scomparto in un momento del giorno: quello che si spunta. */
export interface VoceInteg {
  chiave: string
  /** un momento solo: «Pranzo + Cena» sono due voci */
  momento: string
  n: number
  nome: string
  dose: string
  pasto: boolean | null
  presa: IntegPresa | null
}

const ordina = (a: VoceInteg, b: VoceInteg) => posto(a.momento) - posto(b.momento) || a.n - b.n

/**
 * Cosa c'era da prendere quel giorno e cosa hai segnato. `null` se quel giorno
 * una tabella non c'era e non hai segnato niente, o se il giorno deve venire.
 *
 * Una presa segnata resta anche se poi lo scomparto cambia o sparisce.
 */
export async function integratoriDel(data: string): Promise<VoceInteg[] | null> {
  if (data > todayLocal()) return null
  // Le due letture partono insieme: una dopo l'altra, la schermata seguirebbe
  // solo la prima e le spunte non si vedrebbero finche' non la riapri.
  const [tabelle, segnate] = await Promise.all([
    db.integTabelle.toArray(), db.integPrese.where('date').equals(data).toArray(),
  ])
  // Quella che valeva quel giorno: l'ultima arrivata entro sera.
  const tabella = ultima(mie(tabelle).filter((t) => giornoDi(t.at) <= data))
  const prese = mie(segnate)
  if (!tabella && !prese.length) return null
  const libere = new Set(prese)
  const voci: VoceInteg[] = (tabella?.celle ?? []).flatMap((c) => momentiDi(c.momento).map((momento) => ({
    chiave: `${momento}|${c.n}|${c.nome}`, momento, n: c.n, nome: c.nome, dose: c.dose, pasto: c.pasto, presa: null,
  })))
  // Prima lo stesso scomparto, poi lo stesso integratore spostato in un altro.
  for (const stesso of [true, false]) {
    for (const v of voci) {
      if (v.presa) continue
      const p = [...libere].find((x) => x.momento === v.momento && x.nome === v.nome && (!stesso || x.cella === v.n))
      if (p) { v.presa = p; libere.delete(p) }
    }
  }
  for (const p of libere) voci.push({ chiave: p.id, momento: p.momento, n: p.cella, nome: p.nome, dose: p.dose, pasto: p.pasto, presa: p })
  return voci.sort(ordina)
}

/** Segna (o toglie) delle prese. La chiama solo un tuo tocco. */
export async function segnaPrese(data: string, voci: VoceInteg[], preso: boolean): Promise<void> {
  await db.transaction('rw', db.integPrese, async () => {
    if (!preso) {
      await db.integPrese.bulkDelete(voci.flatMap((v) => (v.presa ? [v.presa.id] : [])))
      return
    }
    const ora = nowISO()
    await db.integPrese.bulkPut(voci.filter((v) => !v.presa).map((v) => ({
      id: `${data}|${v.momento}|${v.n}|${v.nome}`, userId: U, createdAt: ora, updatedAt: ora,
      date: data, momento: v.momento, cella: v.n, nome: v.nome, dose: v.dose, pasto: v.pasto, alle: ora,
    })))
  })
}

/** Toglie le prese di quelle voci, anche se lo schermo non le ha ancora rilette: per «Annulla». */
export async function togliPrese(data: string, voci: VoceInteg[]): Promise<void> {
  await db.integPrese.bulkDelete(voci.map((v) => `${data}|${v.momento}|${v.n}|${v.nome}`))
}

// ---------- dove stanno nella giornata ----------

/** I pasti aggiunti da «Aggiusta la giornata» non spostano gli altri. */
const inPiu = (m: Meal) => /^pasto in pi[uù]/i.test(m.name)

/** Il pasto di quel giorno che fa da Colazione, Pranzo o Cena: se si chiama cosi' e' lui, se no quello della fascia. */
function pastoDelMomento(momento: string, pasti: Meal[], fasce: FasciaPasto[]): Meal | null {
  const i = fasciaDelMomento(momento, fasce)
  if (i == null) return null
  const suo = pasti.find((m) => m.name.trim().toLowerCase() === momento.toLowerCase())
  if (suo) return suo
  for (const [id, { indice }] of fasceDeiPasti(pasti.filter((m) => !inPiu(m)), fasce)) {
    if (indice === i) return pasti.find((m) => m.id === id) ?? null
  }
  return null
}

/** Una voce di «Fuori pasto»: con la sua ora, e se quell'ora la decidi tu. */
export interface VoceFuori extends VoceInteg {
  ora: string | null
  /** va col pasto, ma oggi quel pasto non c'e' */
  senzaPasto: boolean
}

/** Divide le voci fra i pasti del giorno e «Fuori pasto» (in ordine di ora). */
export function dividi(voci: VoceInteg[], pasti: Meal[], fasce: FasciaPasto[], ore: Record<string, string>): { perPasto: Map<string, VoceInteg[]>; fuori: VoceFuori[] } {
  const perPasto = new Map<string, VoceInteg[]>()
  const fuori: VoceFuori[] = []
  for (const v of voci) {
    const dentro = colPasto(v, fasce)
    const pasto = dentro ? pastoDelMomento(v.momento, pasti, fasce) : null
    if (pasto) perPasto.set(pasto.id, [...(perPasto.get(pasto.id) ?? []), v])
    else fuori.push({ ...v, senzaPasto: dentro, ora: dentro ? fasce[fasciaDelMomento(v.momento, fasce)!].dalle : ore[v.momento] ?? null })
  }
  const quando = (v: VoceFuori) => (v.ora == null ? Infinity : minuti(v.ora) + (v.ora < FINE_NOTTE ? 1440 : 0))
  fuori.sort((a, b) => { const d = quando(a) - quando(b); return (Number.isNaN(d) ? 0 : d) || ordina(a, b) })
  return { perPasto, fuori }
}

/** L'ora di un momento fuori pasto: la scegli tu, e la puoi togliere. */
export async function impostaOraMomento(momento: string, ora: string | null): Promise<void> {
  const ore = { ...((await getUser())?.oreIntegratori ?? {}) }
  if (ora) ore[momento] = ora; else delete ore[momento]
  await updateUser({ oreIntegratori: ore })
}

/** Gli integratori di un momento che mancano ancora, con l'ora in cui vanno presi. */
export interface GruppoInteg { momento: string; ora: string; scomparti: number[] }

/**
 * Per i promemoria: ogni momento con la sua ora. I pasti all'inizio della
 * fascia, gli altri all'ora scelta da te; senza ora, niente. Di oggi (o di ieri
 * sera) restano solo quelli non segnati, e non quelli di un pasto saltato.
 */
export async function daPrendere(data: string, fasce: FasciaPasto[], ore: Record<string, string>): Promise<GruppoInteg[]> {
  const futuro = data > todayLocal()
  const voci: Pick<VoceInteg, 'momento' | 'n' | 'pasto' | 'presa'>[] = futuro
    ? ((await tabellaDiOggi())?.celle ?? []).flatMap((c) => momentiDi(c.momento).map((momento) => ({ momento, n: c.n, pasto: c.pasto, presa: null })))
    : (await integratoriDel(data)) ?? []
  const pasti = futuro ? [] : (await db.meals.where('date').equals(data).toArray()).filter((m) => m.userId === U)
  const gruppi = new Map<string, GruppoInteg>()
  for (const v of voci) {
    if (v.presa) continue
    const dentro = colPasto(v, fasce)
    if (dentro && pastoDelMomento(v.momento, pasti, fasce)?.saltato) continue
    const ora = dentro ? fasce[fasciaDelMomento(v.momento, fasce)!].dalle : ore[v.momento]
    if (!ora) continue
    const k = `${v.momento}|${ora}`
    const g = gruppi.get(k) ?? { momento: v.momento, ora, scomparti: [] }
    g.scomparti.push(v.n)
    gruppi.set(k, g)
  }
  return [...gruppi.values()]
    .map((g) => ({ ...g, scomparti: g.scomparti.sort((a, b) => a - b) }))
    .sort((a, b) => istante(data, a.ora) - istante(data, b.ora) || posto(a.momento) - posto(b.momento))
}
