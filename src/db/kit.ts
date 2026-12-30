// I kit: giornate pronte per quando serve (gonfio, dormito male, pancia, scarico).
//
// Le scrivi tu, qui o nel Cockpit. L'app non mette dosi ne' farmaci, e nei
// modelli di partenza i numeri mancano apposta: sono i tuoi. Un kit non parte
// mai da solo, e non tocca diario, scheda o piano: si appoggia a quello che gia'
// segni (acqua e sale in Cibo, passi, WHOOP, integratori) e lo legge soltanto.

import { db, newId, nowISO } from './db'
import { LOCAL_USER_ID } from './seed'
import { getUser } from './repo'
import { saleDelDiario } from './diet'
import { STEPS } from './habits'
import { integratoriDel } from './integratori'
import { WORKER, deviceId } from './whoop'
import { collegato } from './autogestione'
import { pianoDi as pianoInUso, giornataDelPiano, acquaSaleAl } from '../rs/piano'
import { fasceDeiPasti, minuti, orariDi } from '../tempo/orari'
import { daysBetween, shiftDate, todayLocal } from '../util/date'
import type { BodyMeasurement, Kit, KitUso, MisuraKit, SezioneKit, ValoriKit, VoceKit, WhoopDay } from './schema'

const U = LOCAL_USER_ID

export const SEZIONI: { k: SezioneKit; nome: string }[] = [
  { k: 'mattino', nome: 'Mattino' }, { k: 'pasti', nome: 'Pasti' },
  { k: 'integratori', nome: 'Integratori' }, { k: 'movimento', nome: 'Movimento e riposo' },
]

// ---------- i modelli di partenza ----------

const v = (id: string, sezione: SezioneKit, testo: string, resto: Partial<VoceKit> = {}): VoceKit => ({ id, sezione, testo, ...resto })
const DI_SEMPRE = v('integ', 'integratori', 'I tuoi di sempre', { dato: 'integratori' })

/** Data fissa e vecchia: qualsiasi tua modifica, qui o nel Cockpit, vince. */
const NATI = '2026-12-14T00:00:00.000Z'
const modello = (n: number, id: string, k: Omit<Kit, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'bozza'>): Kit =>
  ({ id, userId: U, createdAt: NATI.replace('00.000', `0${n}.000`), updatedAt: NATI, bozza: true, ...k })

const MODELLI: Kit[] = [
  modello(0, 'kit-sgonfiante', {
    nome: 'Sgonfiante', icona: 'goccia', giorniMin: 1, giorniMax: 2, acqua: true, misura: 'peso',
    voci: [
      v('a1', 'mattino', 'Acqua appena sveglio'),
      v('a2', 'mattino', 'Peso a digiuno', { dato: 'pesata' }),
      v('b1', 'pasti', 'Sale aggiunto', { dato: 'sale' }),
      v('b2', 'pasti', 'Cibi ricchi di potassio', { sotto: 'banana, patate, spinaci' }),
      v('b3', 'pasti', 'Niente di troppo salato', { sotto: 'sushi, salumi, cibi pronti, alcol' }),
      DI_SEMPRE,
      v('d1', 'movimento', 'Passi', { dato: 'passi' }),
      v('d2', 'movimento', 'A letto', { dato: 'letto' }),
    ],
  }),
  modello(1, 'kit-sonno', {
    nome: 'Sonno', icona: 'luna', giorniMin: 1, giorniMax: 3, acqua: false, misura: 'sonno',
    voci: [
      v('b1', 'pasti', 'Cena', { dato: 'cena' }),
      v('b2', 'pasti', 'Ultimo caffè presto'),
      DI_SEMPRE,
      v('d1', 'movimento', 'Schermi spenti prima di dormire'),
      v('d2', 'movimento', 'A letto', { dato: 'letto' }),
      v('d3', 'movimento', 'Ore di sonno', { dato: 'sonno' }),
    ],
  }),
  modello(2, 'kit-digestione', {
    nome: 'Digestione', icona: 'foglia', giorniMin: 1, giorniMax: 1, acqua: true,
    voci: [
      v('b1', 'pasti', 'Pasti semplici'),
      v('b2', 'pasti', 'Verdure cotte'),
      v('b3', 'pasti', 'Cena', { dato: 'cena' }),
      DI_SEMPRE,
      v('d1', 'movimento', 'Camminata dopo i pasti'),
    ],
  }),
  modello(3, 'kit-recupero', {
    nome: 'Recupero', icona: 'cuore', giorniMin: 1, giorniMax: 2, acqua: true, misura: 'hrv',
    voci: [
      DI_SEMPRE,
      v('d1', 'movimento', 'Passi leggeri', { dato: 'passi' }),
      v('d2', 'movimento', 'A letto', { dato: 'letto' }),
      v('d3', 'movimento', 'Ore di sonno', { dato: 'sonno' }),
    ],
  }),
]

/** I modelli compaiono una volta: se uno lo elimini, non torna. */
export async function mettiModelli(): Promise<void> {
  await db.transaction('rw', db.kit, async () => {
    const ci = new Set(await db.kit.toCollection().primaryKeys())
    await db.kit.bulkAdd(MODELLI.filter((k) => !ci.has(k.id)))
  })
}

// ---------- elenco e modifica ----------

const vivi = <T extends { userId: string; deleted?: boolean }>(r: T[]) => r.filter((x) => x.userId === U && !x.deleted)

export async function elencoKit(): Promise<Kit[]> {
  return vivi(await db.kit.toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}
export async function elencoUsi(): Promise<KitUso[]> {
  return vivi(await db.kitUsi.toArray()).sort((a, b) => a.dal.localeCompare(b.dal) || a.createdAt.localeCompare(b.createdAt))
}

export function kitNuovo(): Kit {
  const ora = nowISO()
  return { id: newId(), userId: U, createdAt: ora, updatedAt: ora, nome: '', icona: 'valigia', giorniMin: 1, giorniMax: 1, acqua: false, voci: [] }
}
export const voceNuova = (sezione: SezioneKit): VoceKit => ({ id: newId().slice(0, 8), sezione, testo: '' })

/** Salvarlo e' anche il «l'ho visto»: da qui non e' piu' una bozza. */
export async function salvaKit(k: Kit): Promise<void> {
  const voci = k.voci.map((x) => ({ ...x, testo: x.testo.trim(), ...(x.sotto?.trim() ? { sotto: x.sotto.trim() } : { sotto: undefined }) })).filter((x) => x.testo)
  await db.kit.put({ ...k, nome: k.nome.trim() || 'Kit', nota: k.nota?.trim() || undefined, voci, bozza: undefined, updatedAt: nowISO() })
}
export async function eliminaKit(id: string): Promise<void> { await db.kit.update(id, { deleted: true, updatedAt: nowISO() }) }
export async function rimettiKit(id: string): Promise<void> { await db.kit.update(id, { deleted: false, updatedAt: nowISO() }) }

// ---------- usarne uno ----------

export const ultimoGiorno = (u: Pick<KitUso, 'dal' | 'giorni'>) => shiftDate(u.dal, u.giorni - 1)
/** In corso, o che parte domani. */
export const inCorso = (u: KitUso, oggi = todayLocal()) => ultimoGiorno(u) >= oggi

export async function kitAttivo(oggi = todayLocal()): Promise<KitUso | null> {
  return (await elencoUsi()).filter((u) => inCorso(u, oggi)).pop() ?? null
}

const NOMI_PERCHE = 3
/** Il motivo, dai tag tuoi dei due giorni prima: serve a capire poi quando un kit funziona. */
async function perche(dal: string): Promise<string | undefined> {
  const righe = await db.bodyMeasurements.where('date').between(shiftDate(dal, -2), dal, true, true).toArray()
  const tag = [...new Set(vivi(righe).flatMap((m) => (m.tags ?? []).map((t) => t.t)))].slice(0, NOMI_PERCHE)
  return tag.length ? tag.join(', ') : undefined
}

/** Lo avvii tu. Uno alla volta. */
export async function avviaKit(k: Kit, giorni: number, dal: string): Promise<string> {
  const motivo = await perche(dal)
  return db.transaction('rw', db.kitUsi, async () => {
    if (vivi(await db.kitUsi.toArray()).some((u) => inCorso(u, dal) || inCorso(u))) throw new Error('C’è già un kit in corso.')
    const ora = nowISO(), id = newId()
    await db.kitUsi.add({
      id, userId: U, createdAt: ora, updatedAt: ora, kitId: k.id,
      kit: { nome: k.nome, icona: k.icona, acqua: k.acqua, voci: k.voci, nota: k.nota, misura: k.misura },
      dal, giorni, perche: motivo, segni: {},
    })
    return id
  })
}

export async function segnaVoce(id: string, data: string, voce: string, si: boolean): Promise<void> {
  await db.transaction('rw', db.kitUsi, async () => {
    const u = await db.kitUsi.get(id)
    if (!u) return
    const altre = (u.segni[data] ?? []).filter((x) => x !== voce)
    await db.kitUsi.update(id, { segni: { ...u.segni, [data]: si ? [...altre, voce] : altre }, updatedAt: nowISO() })
  })
}

/** Lo chiudi prima: resta coi giorni fatti. Il giorno stesso dell'avvio si toglie e basta. */
export async function fermaKit(u: KitUso, oggi = todayLocal()): Promise<void> {
  const fatti = daysBetween(u.dal, oggi)
  if (fatti <= 0) await db.kitUsi.update(u.id, { deleted: true, updatedAt: nowISO() })
  else await db.kitUsi.update(u.id, { giorni: Math.min(u.giorni, fatti), updatedAt: nowISO() })
}
export async function rimettiUso(u: KitUso): Promise<void> { await db.kitUsi.put({ ...u, updatedAt: nowISO() }) }
export async function giudicaUso(id: string, giudizio: KitUso['giudizio']): Promise<void> {
  await db.kitUsi.update(id, { giudizio, updatedAt: nowISO() })
}

// ---------- la giornata del kit ----------

export interface StatoVoce {
  voce: VoceKit
  fatta: boolean
  /** la spunta viene dai dati, non da te */
  daDati: boolean
  /** i dati dicono gia' di no: a mano non si forza */
  no?: boolean
  testo?: string
  perc?: number
}
export interface GiornoKit {
  data: string
  voci: StatoVoce[]
  acqua: { litri: number; obiettivo: number | null } | null
  fatte: number
  totali: number
}

const virgola = (n: number, d = 1) => n.toFixed(d).replace('.', ',').replace(/,0+$/, '')
const puntini = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const oreMin = (ore: number) => { const m = Math.round(ore * 60); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` }
/** Minuti dalla mezzanotte di `data`; le ore piccole sono ancora quella sera. */
const sera = (hm: string) => { const m = minuti(hm); return m < 360 ? m + 1440 : m }
const orario = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`

/** L'obiettivo d'acqua di quel giorno: quello del piano, se no il tuo. */
async function obiettivoAcqua(data: string): Promise<number | null> {
  const [utente, riga, tipi] = await Promise.all([getUser(), db.nutrition.where('date').equals(data).first(), db.dayTypes.toArray()])
  const tipo = riga?.dayType ? tipi.find((t) => t.key === riga.dayType) : undefined
  const g = tipo ? giornataDelPiano(pianoInUso(utente), tipo.name) : undefined
  return acquaSaleAl(g, data)?.acqua ?? g?.acqua ?? utente?.waterTarget ?? null
}

/** Com'e' messo il kit in un giorno: le voci lette dai dati e quelle spuntate da te. */
export async function giornoKit(u: KitUso, data: string, oggi = todayLocal()): Promise<GiornoKit> {
  const dopo = shiftDate(data, 1)
  // Tutte le letture partono insieme: cosi' la schermata le segue tutte.
  const [misure, sale, righe, passi, abitudine, notti, voci, pasti, nutri, litriObiettivo, utente] = await Promise.all([
    db.bodyMeasurements.where('date').equals(data).toArray(),
    saleDelDiario(data), db.foodLogs.where('date').equals(data).count(),
    db.habitEntries.where('date').equals(data).toArray(), db.habits.where('key').equals(STEPS).first(),
    db.whoopDays.where('date').equals(dopo).toArray(), integratoriDel(data),
    db.meals.where('date').equals(data).toArray(), db.nutrition.where('date').equals(data).first(),
    obiettivoAcqua(data), getUser(),
  ])
  const peso = vivi(misure).find((m) => m.weight)
  const notte = vivi(notti)[0] as WhoopDay | undefined
  const mano = new Set(u.segni[data] ?? [])
  const passato = data < oggi

  const stato = (voce: VoceKit): StatoVoce => {
    const aMano: StatoVoce = { voce, fatta: mano.has(voce.id), daDati: false }
    const dati = (fatta: boolean, testo?: string, perc?: number): StatoVoce => ({ voce, fatta, daDati: true, no: !fatta, testo, perc })
    switch (voce.dato) {
      case 'pesata': return peso ? dati(true, `${virgola(peso.weight)} kg${peso.waist ? ` · ${virgola(peso.waist)} cm` : ''}`) : { ...aMano, testo: 'si segna in Oggi, sul riquadro Corpo' }
      case 'sale': {
        const t = `${passato ? '' : 'finora '}${virgola(sale)} g, da Cibo`
        return righe && voce.numero != null ? dati(sale <= voce.numero, t) : { ...aMano, testo: righe ? t : undefined }
      }
      case 'passi': {
        const n = vivi(passi).find((x) => x.habitKey === STEPS)?.value, meta = voce.numero ?? abitudine?.target
        if (n == null || !meta) return aMano
        return dati(n >= meta, `${puntini(n)}${passato ? '' : ' ora'}`, Math.min(100, Math.round((n / meta) * 100)))
      }
      case 'integratori': {
        if (!voci?.length) return aMano
        const presi = voci.filter((x) => x.presa).length
        return dati(presi === voci.length, `da Integrazione · ${presi}/${voci.length} presi`)
      }
      case 'cena': {
        const fasce = orariDi(utente).pasti, perFascia = fasceDeiPasti(vivi(pasti), fasce)
        const cena = vivi(pasti).find((m) => perFascia.get(m.id)?.indice === fasce.length - 1 && m.ora && !m.saltato)
        if (!cena?.ora) return { ...aMano, testo: voce.ora ? 'si legge dall’ora del pasto, in Cibo' : undefined }
        return voce.ora ? dati(sera(cena.ora) <= sera(voce.ora), `finita alle ${cena.ora}`) : { ...aMano, testo: `finita alle ${cena.ora}` }
      }
      case 'letto': {
        if (!notte?.sleepStart) return { ...aMano, testo: 'lo dice WHOOP la mattina dopo' }
        const m = Math.round((new Date(notte.sleepStart).getTime() - new Date(data + 'T00:00:00').getTime()) / 60_000)
        return voce.ora ? dati(m <= sera(voce.ora), `alle ${orario(m)}`) : { ...aMano, testo: `alle ${orario(m)}` }
      }
      case 'sonno': {
        if (!notte?.sleepHours) return { ...aMano, testo: 'lo dice WHOOP la mattina dopo' }
        return voce.numero ? dati(notte.sleepHours >= voce.numero, oreMin(notte.sleepHours)) : { ...aMano, testo: oreMin(notte.sleepHours) }
      }
      default: return aMano
    }
  }
  const tutte = u.kit.voci.map(stato)
  const acqua = u.kit.acqua ? { litri: nutri?.water ?? 0, obiettivo: litriObiettivo } : null
  const conAcqua = acqua?.obiettivo != null
  return {
    data, voci: tutte, acqua,
    fatte: tutte.filter((x) => x.fatta).length + (conAcqua && acqua!.litri >= acqua!.obiettivo! ? 1 : 0),
    totali: tutte.length + (conAcqua ? 1 : 0),
  }
}

/** «Sale aggiunto massimo 3 g», «A letto entro le 23:00»: il testo della voce col suo limite. */
export function testoVoce(x: VoceKit, passiDiSempre?: number): string {
  switch (x.dato) {
    case 'sale': return x.numero != null ? `${x.testo}: massimo ${virgola(x.numero)} g` : x.testo
    case 'passi': { const n = x.numero ?? passiDiSempre; return n ? `${x.testo}: ${puntini(n)}` : x.testo }
    case 'sonno': return x.numero != null ? `${x.testo}: almeno ${virgola(x.numero)}` : x.testo
    case 'cena': case 'letto': return x.ora ? `${x.testo} entro le ${x.ora}` : x.testo
    default: return x.testo
  }
}

// ---------- prima e dopo ----------

const media = (xs: (number | undefined | null)[]) => {
  const b = xs.filter((x): x is number => x != null && x > 0)
  return b.length ? b.reduce((a, c) => a + c, 0) / b.length : undefined
}
const tondo = (n: number | undefined, d = 0) => (n == null ? undefined : Math.round(n * 10 ** d) / 10 ** d)

/**
 * Peso e vita: la mattina in cui parti e la mattina dopo la fine (o quella
 * accanto, se quel giorno non ti sei pesato). Battito, HRV e sonno: la media
 * delle tre notti prima contro quella delle notti del kit. Una notte sola
 * direbbe poco.
 */
export async function primaDopo(u: KitUso): Promise<{ prima: ValoriKit; dopo: ValoriKit }> {
  const fine = shiftDate(u.dal, u.giorni)
  const [misure, notti] = await Promise.all([
    db.bodyMeasurements.where('date').between(shiftDate(u.dal, -2), shiftDate(fine, 1), true, true).toArray(),
    db.whoopDays.where('date').between(shiftDate(u.dal, -2), fine, true, true).toArray(),
  ])
  const m = vivi(misure).sort((a, b) => a.date.localeCompare(b.date)), n = vivi(notti)
  const valore = (k: 'weight' | 'waist', righe: BodyMeasurement[]) => righe.find((x) => x[k])?.[k]
  const prima = m.filter((x) => x.date <= u.dal).reverse(), dopo = m.filter((x) => x.date >= fine)
  const nPrima = n.filter((x) => x.date <= u.dal), nDopo = n.filter((x) => x.date > u.dal && x.date <= fine)
  const notte = (r: WhoopDay[]): ValoriKit => ({
    fc: tondo(media(r.map((x) => x.restingHr))), hrv: tondo(media(r.map((x) => x.hrv))),
    sonno: tondo(media(r.map((x) => (x.sleepHours ? x.sleepHours * 60 : undefined)))),
  })
  return {
    prima: { peso: valore('weight', prima), vita: valore('waist', prima), ...notte(nPrima) },
    dopo: { peso: valore('weight', dopo), vita: valore('waist', dopo), ...notte(nDopo) },
  }
}

/** Da quanto in su il cambiamento conta, e da quanto conta poco. Sotto, e' rumore. */
const SOGLIE: Record<MisuraKit, { bene: number; poco: number }> = {
  peso: { bene: -0.5, poco: -0.2 }, sonno: { bene: 20, poco: 8 }, hrv: { bene: 4, poco: 1.5 },
}
export const differenza = (u: KitUso, k: keyof ValoriKit): number | null =>
  u.prima?.[k] != null && u.dopo?.[k] != null ? Math.round((u.dopo[k]! - u.prima[k]!) * 10) / 10 : null

/** Quello che dici tu; se non lo dici, il conto. Null = non si sa ancora. */
export function giudizioDi(u: KitUso): { e: 'si' | 'poco' | 'no'; tuo: boolean } | null {
  if (u.giudizio) return { e: u.giudizio, tuo: true }
  const k = u.kit.misura
  const d = k ? differenza(u, k) : null
  if (!k || d == null) return null
  const s = SOGLIE[k], oltre = (x: number) => (s.bene < 0 ? d <= x : d >= x)
  return { e: oltre(s.bene) ? 'si' : oltre(s.poco) ? 'poco' : 'no', tuo: false }
}

/** Per quanti giorni dopo la fine si ricalcola: poi i dati ci sono tutti, e resta com'e'. */
const ASSESTA = 3

/** I kit finiti da poco: prima, dopo e voci fatte, finche' arrivano gli ultimi dati. */
export async function aggiornaFiniti(oggi = todayLocal()): Promise<void> {
  for (const u of await elencoUsi()) {
    const fine = shiftDate(u.dal, u.giorni)
    if (fine > oggi || (u.prima && daysBetween(fine, oggi) > ASSESTA)) continue
    const { prima, dopo } = await primaDopo(u)
    let fatte = 0, totali = 0
    for (let k = 0; k < u.giorni; k++) { const g = await giornoKit(u, shiftDate(u.dal, k), oggi); fatte += g.fatte; totali += g.totali }
    const nuovo = { prima: pulisci(prima), dopo: pulisci(dopo), fatte, totali }
    if (JSON.stringify(nuovo) === JSON.stringify({ prima: u.prima, dopo: u.dopo, fatte: u.fatte, totali: u.totali })) continue
    await db.kitUsi.update(u.id, { ...nuovo, updatedAt: nowISO() })
  }
}
const pulisci = (x: ValoriKit): ValoriKit => Object.fromEntries(Object.entries(x).filter(([, n]) => n != null))

/** Le volte passate di un kit, per la sua riga nell'elenco. */
export function riassuntoUsi(usi: KitUso[], k: Pick<Kit, 'id' | 'misura'>, oggi = todayLocal()): { volte: number; media: number | null; testo: string } {
  const suoi = usi.filter((u) => u.kitId === k.id && !inCorso(u, oggi))
  const d = k.misura ? suoi.map((u) => differenza(u, k.misura!)).filter((x): x is number => x != null) : []
  const m = d.length ? d.reduce((a, b) => a + b, 0) / d.length : null
  const volte = suoi.length === 0 ? 'mai usato' : suoi.length === 1 ? 'usato 1 volta' : `usato ${suoi.length} volte`
  return { volte: suoi.length, media: m, testo: volte }
}
const unDec = (n: number) => n.toFixed(1).replace('.', ',')
/** «−1,0 kg», «+22′», «+6 ms»: il cambiamento con la sua unita'. */
export function testoDiff(k: keyof ValoriKit, d: number): string {
  const s = d > 0 ? '+' : d < 0 ? '−' : '', a = Math.abs(d)
  if (k === 'peso') return `${s}${unDec(a)} kg`
  if (k === 'vita') return `${s}${unDec(a)} cm`
  if (k === 'sonno') return a >= 60 ? `${s}${oreMin(a / 60)}` : `${s}${Math.round(a)}′`
  return `${s}${Math.round(a)}${k === 'hrv' ? ' ms' : ''}`
}
export function testoValore(k: keyof ValoriKit, x: number): string {
  return k === 'sonno' ? oreMin(x / 60) : k === 'peso' || k === 'vita' ? unDec(x) : String(Math.round(x))
}

// ---------- la proposta in Oggi ----------

/** I tag tuoi che spiegano un peso salito per l'acqua. */
export const SALATI = /salat|sushi|ayce|ristorante|pizza|alcol|pasto libero|serata|piccante/i
const VIA = 'kit-proposta-via'

export interface Proposta { testo: string; kit: Kit | null; prima: string | null }

/** «Non ora»: per tre giorni non lo richiede. */
export function rimandaProposta(oggi = todayLocal()): void {
  try { localStorage.setItem(VIA, shiftDate(oggi, 3)) } catch { /* storage assente */ }
}

const GIORNI_NOMI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']
const mediana = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2 }

/**
 * Stai trattenendo? Il peso di oggi contro la mediana delle pesate della
 * settimana prima: almeno 0,7 kg in piu' da due mattine, o 1 kg in una con una
 * sera salata alle spalle. Sotto e' l'oscillazione di tutti i giorni.
 */
export async function proposta(oggi = todayLocal()): Promise<Proposta | null> {
  try { if ((localStorage.getItem(VIA) ?? '') > oggi) return null } catch { /* storage assente */ }
  const [misure, notti, kit, usi] = await Promise.all([
    db.bodyMeasurements.where('date').between(shiftDate(oggi, -10), oggi, true, true).toArray(),
    db.whoopDays.where('date').between(shiftDate(oggi, -10), oggi, true, true).toArray(),
    elencoKit(), elencoUsi(),
  ])
  // Uno in corso o finito da poco: si lascia lavorare.
  if (usi.some((u) => shiftDate(u.dal, u.giorni + 3) > oggi)) return null
  const pesi = vivi(misure).filter((m) => m.weight).sort((a, b) => a.date.localeCompare(b.date))
  const di = (d: string) => pesi.find((m) => m.date === d)
  const adesso = di(oggi), ieri = di(shiftDate(oggi, -1))
  const base = pesi.filter((m) => m.date < shiftDate(oggi, -1) && m.date >= shiftDate(oggi, -9)).map((m) => m.weight)
  if (!adesso || base.length < 4) return null
  const b = mediana(base), su = adesso.weight - b, suIeri = ieri ? ieri.weight - b : 0
  const salata = pesi.filter((m) => m.date >= shiftDate(oggi, -2)).reverse()
    .flatMap((m) => (m.tags ?? []).map((t) => ({ t: t.t, d: t.ieri ? shiftDate(m.date, -1) : m.date }))).find((x) => SALATI.test(x.t))
  const due = su >= 0.7 && suIeri >= 0.7
  if (!due && !(su >= 1 && salata)) return null

  const buone = vivi(notti).filter((n) => n.restingHr)
  const stanotte = buone.find((n) => n.date === oggi)?.restingHr
  const solito = buone.filter((n) => n.date < shiftDate(oggi, -1)).map((n) => n.restingHr!)
  const fc = stanotte && solito.length >= 4 ? Math.round(stanotte - mediana(solito)) : 0
  const suo = kit.find((k) => k.misura === 'peso' && !k.bozza) ?? kit.find((k) => k.misura === 'peso') ?? null
  const r = suo && !suo.bozza ? riassuntoUsi(usi, suo, oggi) : null
  return {
    testo: `${due ? 'Da 2 giorni pesi' : 'Stamattina pesi'} +${virgola(su)} kg rispetto alla tua settimana`
      + (salata ? `, dopo «${salata.t}» di ${salata.d === oggi ? 'oggi' : salata.d === shiftDate(oggi, -1) ? 'ieri' : GIORNI_NOMI[new Date(salata.d + 'T12:00:00').getDay()]}` : '')
      + `.${fc >= 3 ? ` Battito a riposo +${fc}.` : ''}`,
    kit: suo,
    prima: r && r.volte && r.media != null ? `${r.volte === 1 ? 'L’altra volta' : `Le altre ${r.volte} volte`} il kit ${suo!.nome} ha fatto ${testoDiff('peso', r.media)}${r.volte > 1 ? ' in media' : ''}.` : null,
  }
}

// ---------- telefono ↔ Cockpit ----------

const GIRO = 'autog-kit-letto'
const OGNI_MS = 30 * 60 * 1000
interface Riga { id: string; mod: string }

let giro: Promise<boolean> = Promise.resolve(false)

/**
 * Manda kit, kit usati ed esperimenti e riceve l'unione: di ogni voce vale la
 * modifica piu' recente. Vero se e' arrivato qualcosa di nuovo.
 */
export function pariKit(forza = false): Promise<boolean> {
  giro = giro.then(async () => {
    if (!collegato()) return false
    if (!forza && Date.now() - Number(localStorage.getItem(GIRO) || 0) < OGNI_MS) return false
    const tab = { kit: db.kit, usi: db.kitUsi, prove: db.prove }
    const corpo = Object.fromEntries(await Promise.all(Object.entries(tab).map(async ([k, t]) =>
      [k, (await t.toArray()).map(({ updatedAt, userId: _u, ...r }) => ({ ...r, mod: updatedAt }))] as const)))
    const r = await fetch(`${WORKER}/autogestione/kit`, {
      method: 'POST', headers: { 'x-device': deviceId(), 'content-type': 'application/json' }, body: JSON.stringify(corpo),
    })
    if (!r.ok) return false
    const unito = await r.json() as Record<string, (Riga & Record<string, unknown>)[]>
    localStorage.setItem(GIRO, String(Date.now()))
    let nuovo = false
    await db.transaction('rw', db.kit, db.kitUsi, db.prove, async () => {
      for (const [k, t] of Object.entries(tab)) {
        for (const { mod, ...x } of unito[k] ?? []) {
          const qui = await t.get(x.id)
          if (qui && qui.updatedAt >= mod) continue
          if (k !== 'prove' && k !== 'usi' && !Array.isArray(x.voci)) continue
          await (t as typeof db.kit).put({ ...x, userId: U, createdAt: (x.createdAt as string) ?? mod, updatedAt: mod } as unknown as Kit)
          nuovo = true
        }
      }
    })
    return nuovo
  }).catch(() => false)
  return giro
}
