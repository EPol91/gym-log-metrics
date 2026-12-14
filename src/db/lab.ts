// Il Lab: cosa funziona per te, coi dati che raccogli gia'.
//
// Mette a confronto le tue sere (con e senza una cosa) e guarda la notte dopo;
// poi quanto sale il peso dopo una sera salata; poi gli esperimenti che decidi
// tu. Sono confronti, non cause: ogni risultato porta con se' su quante sere si
// regge e quanto e' netto, e quello che non cambia niente lo si dice.
//
// Solo lettura. Scrive soltanto gli esperimenti, quando li crei tu.

import { db, newId, nowISO } from './db'
import { LOCAL_USER_ID } from './seed'
import { getUser } from './repo'
import { macrosFor } from './diet'
import { STEPS } from './habits'
import { SALATI, elencoUsi } from './kit'
import { POCO_SONNO } from './noteCorpo'
import { WORKER, deviceId } from './whoop'
import { collegato } from './autogestione'
import { fasceDeiPasti, minuti, orariDi } from '../tempo/orari'
import { daysBetween, shiftDate, todayLocal } from '../util/date'
import type { Meal, MisuraLab, Prova } from './schema'

const U = LOCAL_USER_ID
/** Sere che servono da ogni parte del confronto. Sotto, non si dice niente. */
export const MINIMO = 5

export type Metrica = 'sonno' | 'profondo' | 'hrv' | 'recupero'
const METRICHE: Metrica[] = ['sonno', 'profondo', 'hrv', 'recupero']
export type Fiducia = 'forte' | 'medio' | 'incerto'

// ---------- le sere, una per giorno ----------

interface Sera {
  data: string
  /** la notte che comincia quella sera (WHOOP la segna sul giorno dopo) */
  notte: Partial<Record<Metrica, number>>
  /** la stessa, tolto l'andamento del periodo: quanto sta sopra o sotto le notti li' attorno */
  scarto: Partial<Record<Metrica, number>>
  tag: Set<string>
  cenaLetto?: number
  carboCena?: number
  seduta: boolean
  /** minuti dalla mezzanotte */
  fineSeduta?: number
  passi?: number
  sale?: number
  carbo?: number
  presi: Map<string, boolean>
}

const media = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const mediana = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2 }
const quarto = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))]
const varianza = (xs: number[]) => { const m = media(xs); return xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) }
/** Quanto e' netta la differenza fra due gruppi (t di Welch): sotto 1 e' rumore, da 2 in su no. */
function nettezza(a: number[], b: number[]): number {
  const e = Math.sqrt(varianza(a) / a.length + varianza(b) / b.length)
  return e > 0 ? (media(a) - media(b)) / e : 0
}
const sera = (hm: string) => { const m = minuti(hm); return m < 360 ? m + 1440 : m }
const minDa = (data: string, iso: string) => Math.round((new Date(iso).getTime() - new Date(data + 'T00:00:00').getTime()) / 60_000)

/** Le notti li' attorno, per togliere l'andamento: dieta, stagione, fasi. */
const ATTORNO = 10

async function leggi(giorni: number, oggi: string) {
  const dal = shiftDate(oggi, -giorni)
  const [pasti, righe, cibi, notti, misure, passi, sedute, tabelle, prese, utente] = await Promise.all([
    db.meals.where('date').between(dal, oggi, true, true).toArray(),
    db.foodLogs.where('date').between(dal, oggi, true, true).toArray(),
    db.foods.toArray(),
    db.whoopDays.where('date').between(dal, oggi, true, true).toArray(),
    db.bodyMeasurements.where('date').between(shiftDate(dal, -8), oggi, true, true).toArray(),
    db.habitEntries.where('date').between(dal, oggi, true, true).toArray(),
    db.sessions.where('date').between(dal, oggi, true, true).toArray(),
    db.integTabelle.toArray(), db.integPrese.where('date').between(dal, oggi, true, true).toArray(),
    getUser(),
  ])
  const suoi = <T extends { userId: string; deleted?: boolean }>(r: T[]) => r.filter((x) => x.userId === U && !x.deleted)
  return { dal, pasti: suoi(pasti), righe: suoi(righe), cibi: new Map(cibi.map((f) => [f.id, f])), notti: suoi(notti), misure: suoi(misure), passi: suoi(passi), sedute: suoi(sedute), tabelle, prese: suoi(prese), utente }
}
type Letti = Awaited<ReturnType<typeof leggi>>

/** I tag tuoi, sul giorno a cui si riferiscono: «ieri» e' la sera prima della pesata. */
function tagPerGiorno(x: Letti): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>()
  for (const b of x.misure) for (const t of b.tags ?? []) {
    const d = t.ieri ? shiftDate(b.date, -1) : b.date
    m.set(d, (m.get(d) ?? new Set()).add(t.t))
  }
  return m
}

function costruisci(x: Letti, oggi: string): Sera[] {
  const orari = orariDi(x.utente), ultima = orari.pasti.length - 1
  const tag = tagPerGiorno(x)
  const notte = new Map(x.notti.map((n) => [n.date, n]))
  const passi = new Map(x.passi.filter((p) => p.habitKey === STEPS).map((p) => [p.date, p.value]))
  const pastiDi = new Map<string, Meal[]>()
  for (const p of x.pasti) pastiDi.set(p.date, [...(pastiDi.get(p.date) ?? []), p])
  const carboDi = new Map<string, number>(), saleDi = new Map<string, number>(), carboGiorno = new Map<string, number>()
  const piu = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v)
  for (const r of x.righe) {
    const f = r.recipeId ? undefined : x.cibi.get(r.foodId)
    const c = r.recipeId ? r.macrosSnapshot?.carbs ?? 0 : f ? macrosFor(f.per100, r.grams).carbs : 0
    piu(carboDi, r.mealId, c); piu(carboGiorno, r.date, c)
    if (f && /^sale/i.test(f.name.trim())) piu(saleDi, r.date, r.grams)
  }
  // Gli integratori della sera, solo da quando c'e' una tabella.
  const tabelle = [...x.tabelle].sort((a, b) => a.at.localeCompare(b.at))
  const presi = new Set(x.prese.map((p) => `${p.date}|${p.nome}|${p.momento}`))
  const conPrese = new Set(x.prese.map((p) => p.date))

  const out: Sera[] = []
  for (let d = x.dal; d < oggi; d = shiftDate(d, 1)) {
    const n = notte.get(shiftDate(d, 1))
    const s: Sera = { data: d, notte: {}, scarto: {}, tag: tag.get(d) ?? new Set(), seduta: false, presi: new Map() }
    if (n?.sleepHours) s.notte.sonno = n.sleepHours * 60
    if (n?.sleepDeepMin) s.notte.profondo = n.sleepDeepMin
    if (n?.hrv) s.notte.hrv = n.hrv
    if (n?.recovery != null) s.notte.recupero = n.recovery
    const del = pastiDi.get(d) ?? [], fasce = fasceDeiPasti(del, orari.pasti)
    const cena = del.find((m) => fasce.get(m.id)?.indice === ultima && m.ora && !m.saltato)
    if (cena?.ora && n?.sleepStart) { const v = minDa(d, n.sleepStart) - sera(cena.ora); if (v > 0 && v < 600) s.cenaLetto = v }
    const c = cena && carboDi.get(cena.id); if (c) s.carboCena = c
    const fini = x.sedute.filter((q) => q.date === d && q.finishedAt).map((q) => minDa(d, q.finishedAt!))
    if (fini.length) { s.seduta = true; s.fineSeduta = Math.max(...fini) }
    const p = passi.get(d); if (p) s.passi = p
    if (carboGiorno.has(d)) { s.carbo = carboGiorno.get(d); s.sale = saleDi.get(d) ?? 0 }
    if (conPrese.has(d)) {
      const t = [...tabelle].reverse().find((q) => q.at.slice(0, 10) <= d)
      for (const v of t?.celle ?? []) for (const mo of v.momento.split(' + ')) if (/sera|nanna/i.test(mo)) s.presi.set(v.nome, presi.has(`${d}|${v.nome}|${mo}`))
    }
    out.push(s)
  }
  for (const k of METRICHE) out.forEach((s, i) => {
    const v = s.notte[k]; if (v == null) return
    const vicine = out.slice(Math.max(0, i - ATTORNO), i + ATTORNO + 1).map((q) => q.notte[k]).filter((q): q is number => q != null)
    if (vicine.length >= 7) s.scarto[k] = v - mediana(vicine)
  })
  return out
}

// ---------- i confronti ----------

export interface Effetto { k: Metrica; diff: number; si: number; no: number; t: number }
export interface Fattore {
  id: string
  nome: string
  /** sere con la cosa e senza, quelle che hanno la notte WHOOP */
  si: number
  no: number
  fiducia: Fiducia
  /** dal piu' netto: i primi due sono quelli che si mostrano */
  effetti: Effetto[]
  /** tutte le misure, ognuna con la sua fiducia: nel Cockpit si sceglie quale guardare */
  tutti: (Effetto & { fiducia: Fiducia | 'niente' })[]
  /** nessuna differenza che si veda: «uguale» se le sere bastano per dirlo, «poche» se no */
  niente?: 'uguale' | 'poche'
  fonte?: string
}

/** Sotto questo cambiamento non importa, anche se fosse vero. */
const CONTA: Record<Metrica, number> = { sonno: 6, profondo: 4, hrv: 1.5, recupero: 3 }

function confronta(id: string, nome: string, si: Sera[], no: Sera[], tutte: Sera[], fonte?: string): Fattore | null {
  const eff: Effetto[] = []
  let nSi = 0, nNo = 0
  for (const k of METRICHE) {
    const a = si.map((s) => s.scarto[k]).filter((v): v is number => v != null), b = no.map((s) => s.scarto[k]).filter((v): v is number => v != null)
    if (k === 'sonno' || !nSi) { nSi = Math.max(nSi, a.length); nNo = Math.max(nNo, b.length) }
    if (a.length < MINIMO || b.length < MINIMO) continue
    const base = media(tutte.map((s) => s.notte[k]).filter((v): v is number => v != null))
    const mSi = media(a), mNo = media(b), centro = (mSi * a.length + mNo * b.length) / (a.length + b.length)
    eff.push({ k, diff: tondo(mSi - mNo, k), si: tondo(base + mSi - centro, k), no: tondo(base + mNo - centro, k), t: Math.round(nettezza(a, b) * 100) / 100 })
  }
  if (!eff.length) return null
  eff.sort((a, b) => Math.abs(b.t) - Math.abs(a.t))
  const buoni = eff.filter((e) => Math.abs(e.diff) >= CONTA[e.k] && Math.abs(e.t) >= 1)
  const poche = Math.min(nSi, nNo)
  const fiducia = (t: number): Fiducia => (Math.abs(t) >= 3 && poche >= 8 ? 'forte' : Math.abs(t) >= 2 ? 'medio' : 'incerto')
  return {
    id, nome, si: nSi, no: nNo, fonte,
    fiducia: buoni.length ? fiducia(buoni[0].t) : 'incerto',
    effetti: buoni.length ? buoni : eff,
    tutti: eff.map((e) => ({ ...e, fiducia: buoni.includes(e) ? fiducia(e.t) : 'niente' as const })),
    ...(buoni.length ? {} : { niente: poche >= 10 ? 'uguale' as const : 'poche' as const }),
  }
}
const tondo = (n: number, k: Metrica | 'peso') => (k === 'peso' ? Math.round(n * 10) / 10 : Math.round(n))
const durata = (m: number) => (m % 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m / 60} h`)
const punti = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const ora = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const passo = (n: number, p: number) => Math.round(n / p) * p

/** Dove tagliare: la soglia piu' alta che lascia abbastanza sere da tutte e due le parti. */
function soglia(valori: number[], prove: number[]): number | null {
  for (const minimo of [8, MINIMO]) for (const s of prove) {
    const su = valori.filter((v) => v >= s).length
    if (su >= minimo && valori.length - su >= minimo) return s
  }
  return null
}

/** I tag che sono un effetto, non una cosa che fai: qui non si confrontano. */
const EFFETTI = /gonfi|ritenz|intestino|malattia|seduta saltata/i

function fattoriSonno(sere: Sera[], x: Letti): Fattore[] {
  const out: (Fattore | null)[] = []
  const con = <T>(f: (s: Sera) => T | undefined) => sere.filter((s) => f(s) != null)
  const taglia = (id: string, f: (s: Sera) => number | undefined, prove: (v: number[]) => number[], nome: (s: number) => string, fonte?: string) => {
    const ci = con(f), v = ci.map((s) => f(s)!)
    if (v.length < MINIMO * 2) return
    const s = soglia(v, prove(v)); if (s == null) return
    out.push(confronta(id, nome(s), ci.filter((q) => f(q)! >= s), ci.filter((q) => f(q)! < s), sere, fonte))
  }
  taglia('cena-letto', (s) => s.cenaLetto, () => [180, 150, 120, 90, 60], (s) => `Cena → letto almeno ${durata(s)}`)
  taglia('carbo-cena', (s) => s.carboCena, (v) => [passo(mediana(v), 10)], (s) => `Carboidrati a cena da ${s} g in su`)
  taglia('fine-seduta', (s) => s.fineSeduta, (v) => [passo(mediana(v), 30), passo(quarto(v, 0.65), 30)], (s) => `Seduta finita dopo le ${ora(s)}`, 'fra i giorni di allenamento')
  taglia('passi', (s) => s.passi, (v) => [10000, passo(mediana(v), 1000)], (s) => `Passi da ${punti(s)} in su`)
  if (sere.some((s) => s.seduta)) out.push(confronta('seduta', 'Giorno di allenamento', sere.filter((s) => s.seduta), sere.filter((s) => !s.seduta), sere))

  // I tag: «senza» sono le sere da quando hai cominciato a segnarli.
  const primo = sere.find((s) => s.tag.size)?.data
  if (primo) {
    const da = sere.filter((s) => s.data >= primo)
    const nomi = [...new Set(da.flatMap((s) => [...s.tag]))].filter((t) => t !== POCO_SONNO && !EFFETTI.test(t))
    for (const t of nomi) out.push(confronta('tag-' + t, maiuscola(t), da.filter((s) => s.tag.has(t)), da.filter((s) => !s.tag.has(t)), sere, 'dai tuoi tag'))
    // Tutte insieme solo finche' da sole sono troppo poche: se no si ripete la stessa cosa.
    const salata = (s: Sera) => [...s.tag].some((t) => SALATI.test(t))
    if (!nomi.some((t) => SALATI.test(t) && da.filter((s) => s.tag.has(t)).length >= MINIMO)) out.push(confronta('salata', 'Sera salata o fuori', da.filter(salata), da.filter((s) => !salata(s)), sere, 'sushi, ristorante, alcol, pizza… dai tuoi tag'))
  }
  for (const nome of new Set(sere.flatMap((s) => [...s.presi.keys()]))) {
    const ci = sere.filter((s) => s.presi.has(nome))
    out.push(confronta('integ-' + nome, `${nome} la sera`, ci.filter((s) => s.presi.get(nome)), ci.filter((s) => !s.presi.get(nome)), sere, 'da Integrazione'))
  }
  const peso: Record<Fiducia, number> = { forte: 0, medio: 1, incerto: 2 }
  return out.filter((f): f is Fattore => !!f)
    .sort((a, b) => Number(!!a.niente) - Number(!!b.niente) || peso[a.fiducia] - peso[b.fiducia] || Math.abs(b.effetti[0].t) - Math.abs(a.effetti[0].t))
}
const maiuscola = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

// ---------- il peso dopo una sera salata ----------

export interface Causa { nome: string; diff: number; volte: number }
export interface Ritenzione {
  volte: number
  /** la mattina della sera salata e le quattro dopo, contro la tua settimana */
  curva: (number | null)[]
  /** da dove a dove vanno le volte di mezzo, per la fascia */
  banda: ([number, number] | null)[]
  normali: (number | null)[]
  /** la prima mattina in cui sei rientrato; null = non si vede nei quattro giorni */
  rientro: number | null
  cause: Causa[]
  /** giorni per rientrare, con un kit che si giudica dal peso e senza */
  conKit: { con: number; senza: number; volte: number } | null
}

const RIENTRATO = 0.2

async function ritenzione(sere: Sera[], x: Letti, oggi: string): Promise<Ritenzione> {
  const pesi = new Map(x.misure.filter((m) => m.weight).map((m) => [m.date, m.weight]))
  const base = (d: string) => {
    const v: number[] = []
    for (let k = 0; k < 7; k++) { const p = pesi.get(shiftDate(d, -k)); if (p) v.push(p) }
    return v.length >= 4 ? mediana(v) : null
  }
  const salata = new Set(sere.filter((s) => [...s.tag].some((t) => SALATI.test(t))).map((s) => s.data))
  /** Gli scarti delle mattine dopo, finche' non arriva un'altra sera salata. */
  const segui = (d: string): (number | null)[] => {
    const b = base(d); if (b == null) return []
    const out: (number | null)[] = []
    for (let k = 0; k <= 4; k++) {
      if (k > 1 && salata.has(shiftDate(d, k - 1))) break
      const p = pesi.get(shiftDate(d, k)); out.push(p && shiftDate(d, k) <= oggi ? p - b : null)
    }
    return out
  }
  const eventi = sere.filter((s) => salata.has(s.data)).map((s) => ({ d: s.data, v: segui(s.data) })).filter((e) => e.v[1] != null)
  const primoTag = sere.find((s) => s.tag.size)?.data ?? oggi
  const normali = sere.filter((s) => s.data >= primoTag && ![0, 1, 2, 3, 4, -1, -2, -3].some((k) => salata.has(shiftDate(s.data, k)))).map((s) => segui(s.data))
  const colonna = (r: (number | null)[][], k: number) => r.map((v) => v[k]).filter((v): v is number => v != null)
  const punto = (r: (number | null)[][], k: number, minimo: number) => { const c = colonna(r, k); return c.length >= minimo ? Math.round(media(c) * 100) / 100 : null }
  const curva = [0, 1, 2, 3, 4].map((k) => punto(eventi.map((e) => e.v), k, 3))
  const piatta = [0, 1, 2, 3, 4].map((k) => punto(normali, k, 5))
  const banda = [0, 1, 2, 3, 4].map((k): [number, number] | null => { const c = colonna(eventi.map((e) => e.v), k); return c.length >= 4 ? [Math.round(quarto(c, 0.25) * 100) / 100, Math.round(quarto(c, 0.75) * 100) / 100] : null })
  const rientro = [2, 3, 4].find((k) => curva[k] != null && curva[k]! <= (piatta[k] ?? 0) + RIENTRATO) ?? null

  // Cosa pesa sulla mattina dopo.
  const righe = sere.map((s) => { const b = base(s.data), p = pesi.get(shiftDate(s.data, 1)); return b != null && p ? { s, dev: p - b } : null }).filter((r): r is { s: Sera; dev: number } => !!r)
  const cause: Causa[] = []
  const causa = (nome: string, gruppo: typeof righe, f: (s: Sera) => boolean) => {
    const a = gruppo.filter((r) => f(r.s)).map((r) => r.dev), b = gruppo.filter((r) => !f(r.s)).map((r) => r.dev)
    if (a.length < MINIMO || b.length < MINIMO) return
    const d = Math.round((media(a) - media(b)) * 10) / 10
    if (Math.abs(d) >= 0.2 && Math.abs(nettezza(a, b)) >= 1.5) cause.push({ nome, diff: d, volte: a.length })
  }
  const daTag = righe.filter((r) => r.s.data >= primoTag)
  for (const t of new Set(daTag.flatMap((r) => [...r.s.tag]))) if (t !== POCO_SONNO && !/gonfi|ritenz/i.test(t)) causa(maiuscola(t), daTag, (s) => s.tag.has(t))
  const conCarbo = righe.filter((r) => r.s.carbo != null && r.s.carbo > 50)
  if (conCarbo.length >= 12) { const s = passo(quarto(conCarbo.map((r) => r.s.carbo!), 0.75), 50); causa(`Carboidrati oltre ${s} g`, conCarbo, (q) => q.carbo! > s) }
  const conSale = righe.filter((r) => r.s.sale)
  if (conSale.length >= 12) { const s = passo(quarto(conSale.map((r) => r.s.sale!), 0.75), 1); causa(`Sale aggiunto oltre ${s} g`, conSale, (q) => q.sale! > s) }
  causa('Meno di 6 h di sonno', righe.filter((r) => r.s.notte.sonno), (s) => s.notte.sonno! < 360)
  causa('Giorno di allenamento', righe, (s) => s.seduta)

  // Col kit e senza: quante mattine per rientrare.
  const usi = (await elencoUsi()).filter((u) => u.kit.misura === 'peso')
  const giorniRientro = (v: (number | null)[]) => { for (let k = 1; k <= 4; k++) if (v[k] != null && v[k]! <= RIENTRATO) return k; return v.length === 5 && v[4] != null ? 5 : null }
  const con: number[] = [], senza: number[] = []
  for (const e of eventi) { const r = giorniRientro(e.v); if (r == null) continue; (usi.some((u) => u.dal >= shiftDate(e.d, 1) && u.dal <= shiftDate(e.d, 2)) ? con : senza).push(r) }
  return {
    volte: eventi.length, curva, banda, normali: piatta, rientro,
    cause: cause.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 6),
    conKit: con.length >= 2 && senza.length >= 2 ? { con: Math.round(media(con) * 10) / 10, senza: Math.round(media(senza) * 10) / 10, volte: con.length } : null,
  }
}

// ---------- gli esperimenti ----------

export type EsitoProva = 'futuro' | 'presto' | 'va' | 'nonva' | 'pari' | 'funziona' | 'peggiora' | 'uguale' | 'rifare'
export interface StatoProva {
  id: string; nome: string; misura: MisuraLab; dal: string; giorni: number
  giorno: number
  finita: boolean
  prima: Partial<Record<MisuraLab, number>>
  durante: Partial<Record<MisuraLab, number>>
  nPrima: number
  nDurante: number
  diff: number | null
  esito: EsitoProva
}
export const MISURE_LAB: { k: MisuraLab; nome: string }[] = [
  { k: 'sonno', nome: 'Sonno' }, { k: 'profondo', nome: 'Profondo' }, { k: 'hrv', nome: 'HRV' }, { k: 'recupero', nome: 'Recupero' }, { k: 'peso', nome: 'Peso' },
]
/** Quanto deve cambiare perche' si dica che funziona. */
const BASTA: Record<MisuraLab, number> = { sonno: 12, profondo: 8, hrv: 3, recupero: 5, peso: -0.4 }

export const fineProva = (p: Prova) => (p.fermata && p.fermata < shiftDate(p.dal, p.giorni - 1) ? p.fermata : shiftDate(p.dal, p.giorni - 1))
export async function elencoProve(): Promise<Prova[]> {
  return (await db.prove.toArray()).filter((p) => p.userId === U && !p.deleted).sort((a, b) => b.dal.localeCompare(a.dal))
}

async function statoProve(oggi: string): Promise<StatoProva[]> {
  const prove = await elencoProve()
  if (!prove.length) return []
  const da = shiftDate(prove.reduce((a, p) => (p.dal < a ? p.dal : a), oggi), -31)
  const [notti, misure] = await Promise.all([
    db.whoopDays.where('date').between(da, oggi, true, true).toArray(),
    db.bodyMeasurements.where('date').between(da, oggi, true, true).toArray(),
  ])
  const valori: Record<MisuraLab, Map<string, number>> = { sonno: new Map(), profondo: new Map(), hrv: new Map(), recupero: new Map(), peso: new Map() }
  for (const n of notti) {
    if (n.sleepHours) valori.sonno.set(n.date, n.sleepHours * 60)
    if (n.sleepDeepMin) valori.profondo.set(n.date, n.sleepDeepMin)
    if (n.hrv) valori.hrv.set(n.date, n.hrv)
    if (n.recovery != null) valori.recupero.set(n.date, n.recovery)
  }
  for (const m of misure) if (m.weight && m.userId === U) valori.peso.set(m.date, m.weight)
  return prove.map((p) => {
    const fine = fineProva(p), quanti = daysBetween(p.dal, fine) + 1
    // Quello che fai la sera si vede la mattina dopo.
    const mattine = (dal: string, n: number, k: MisuraLab) => Array.from({ length: n }, (_, i) => valori[k].get(shiftDate(dal, i + 1))).filter((v): v is number => v != null)
    const prima: StatoProva['prima'] = {}, durante: StatoProva['durante'] = {}
    for (const { k } of MISURE_LAB) {
      const a = mattine(shiftDate(p.dal, -p.giorni), p.giorni, k), b = mattine(p.dal, quanti, k)
      if (a.length) prima[k] = tondo(media(a), k)
      if (b.length) durante[k] = tondo(media(b), k)
    }
    const a = mattine(shiftDate(p.dal, -p.giorni), p.giorni, p.misura), b = mattine(p.dal, quanti, p.misura)
    const finita = fine < oggi, giorno = daysBetween(p.dal, oggi) + 1
    const diff = a.length && b.length ? tondo(media(b) - media(a), p.misura) : null
    const t = a.length >= 3 && b.length >= 3 ? nettezza(b, a) : 0
    const s = BASTA[p.misura], bene = diff != null && (s < 0 ? diff <= s : diff >= s), male = diff != null && (s < 0 ? diff >= -s : diff <= -s)
    const pochi = a.length < 4 || b.length < Math.max(4, Math.ceil(quanti * 0.6))
    const esito: EsitoProva = giorno < 1 ? 'futuro'
      : !finita ? (b.length < 3 || a.length < 3 ? 'presto' : bene ? 'va' : male ? 'nonva' : 'pari')
        : pochi ? 'rifare' : bene || male ? (Math.abs(t) >= 1.5 ? (bene ? 'funziona' : 'peggiora') : 'rifare') : 'uguale'
    return { id: p.id, nome: p.nome, misura: p.misura, dal: p.dal, giorni: quanti, giorno: Math.min(giorno, quanti), finita, prima, durante, nPrima: a.length, nDurante: b.length, diff, esito }
  })
}

/** Uno alla volta: due cose nuove insieme non si distinguono. */
export async function nuovaProva(nome: string, misura: MisuraLab, giorni: number, dal: string): Promise<void> {
  const adesso = nowISO()
  await db.transaction('rw', db.prove, async () => {
    const vive = (await db.prove.toArray()).filter((p) => p.userId === U && !p.deleted)
    if (vive.some((p) => fineProva(p) >= dal)) throw new Error('C’è già un esperimento in corso: uno alla volta, se no non si capisce quale funziona.')
    await db.prove.add({ id: newId(), userId: U, createdAt: adesso, updatedAt: adesso, nome: nome.trim(), misura, dal, giorni })
  })
}
/** Si chiude coi giorni fatti; il primo giorno si toglie e basta. */
export async function fermaProva(p: { id: string; dal: string }, oggi = todayLocal()): Promise<void> {
  await db.prove.update(p.id, p.dal >= oggi ? { deleted: true, updatedAt: nowISO() } : { fermata: shiftDate(oggi, -1), updatedAt: nowISO() })
}
export async function togliProva(id: string): Promise<void> { await db.prove.update(id, { deleted: true, updatedAt: nowISO() }) }
export async function rimettiProva(p: Prova): Promise<void> { await db.prove.put({ ...p, updatedAt: nowISO() }) }

// ---------- tutto insieme ----------

export interface Lab { giorni: number; notti: number; dal: string | null; fattori: Fattore[]; ritenzione: Ritenzione; prove: StatoProva[] }

export async function lab(giorni = 90, oggi = todayLocal()): Promise<Lab> {
  const x = await leggi(giorni, oggi)
  const sere = costruisci(x, oggi), con = sere.filter((s) => s.notte.sonno)
  return { giorni, notti: con.length, dal: con[0]?.data ?? null, fattori: fattoriSonno(sere, x), ritenzione: await ritenzione(sere, x, oggi), prove: await statoProve(oggi) }
}

// ---------- col Cockpit ----------

const MANDATO = 'autog-lab-mandato'
const GIORNI_PC = 180

/** Una volta al giorno, e quando cambiano gli esperimenti: di la' si guarda, i conti si fanno qui. */
export async function mandaLab(): Promise<boolean> {
  if (!collegato()) return false
  try {
    const l = await lab(GIORNI_PC)
    if (l.notti < MINIMO) return false
    const firma = JSON.stringify(l)
    if (localStorage.getItem(MANDATO) === impronta(firma)) return false
    const r = await fetch(`${WORKER}/autogestione/lab`, { method: 'POST', headers: { 'x-device': deviceId(), 'content-type': 'application/json' }, body: firma })
    if (!r.ok) return false
    localStorage.setItem(MANDATO, impronta(firma))
    return true
  } catch { return false }
}
const impronta = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return `${s.length}-${h}` }

/** Gli esami che il Cockpit collega a un tuo integratore: solo valori, mai altro. */
export interface Esame { nome: string; unita: string; prima: { v: number; data: string } | null; dopo: { v: number; data: string } | null; con: string; dal?: string; stato?: 'bene' | 'fuori' }
const ESAMI = 'lab-esami', ESAMI_LETTI = 'lab-esami-letti', OGNI = 6 * 3600_000

export function esamiSalvati(): Esame[] {
  try { const v = JSON.parse(localStorage.getItem(ESAMI) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}
export async function leggiEsami(): Promise<Esame[]> {
  if (collegato() && Date.now() - Number(localStorage.getItem(ESAMI_LETTI) || 0) > OGNI) {
    try {
      const r = await fetch(`${WORKER}/autogestione/extra`, { headers: { 'x-device': deviceId() } })
      localStorage.setItem(ESAMI_LETTI, String(Date.now()))
      if (r.ok) { const j = await r.json() as { esami?: Esame[] }; if (Array.isArray(j.esami)) localStorage.setItem(ESAMI, JSON.stringify(j.esami)) }
    } catch { /* senza rete resta l'ultima lettura */ }
  }
  return esamiSalvati()
}
