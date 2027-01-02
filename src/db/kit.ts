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
import { SALATI, pesiDi, sereSalate, solitoRientro } from './rientro'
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
    nome: 'Sgonfiante / drenante', icona: 'goccia', giorniMin: 2, giorniMax: 2, acqua: true, misura: 'peso', corpo: true,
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
  const [motivo, sere] = await Promise.all([perche(dal), sereSalate()])
  const cena = sere.filter((s) => s.d < dal && s.d >= shiftDate(dal, -2)).pop()
  return db.transaction('rw', db.kitUsi, async () => {
    if (vivi(await db.kitUsi.toArray()).some((u) => inCorso(u, dal) || inCorso(u))) throw new Error('C’è già un kit in corso.')
    const ora = nowISO(), id = newId()
    await db.kitUsi.add({
      id, userId: U, createdAt: ora, updatedAt: ora, kitId: k.id,
      kit: { nome: k.nome, icona: k.icona, acqua: k.acqua, voci: k.voci, nota: k.nota, misura: k.misura, ...(k.litri ? { litri: k.litri } : {}), ...(k.corpo ? { corpo: true } : {}) },
      dal, giorni, perche: motivo, segni: {},
      ...(k.corpo ? { sera: cena?.d ?? shiftDate(dal, -1), sushi: !!cena?.sushi } : {}),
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
  /** il numero letto dai dati: grammi, passi, minuti */
  n?: number
}
export interface GiornoKit {
  data: string
  /** ON o OFF; `certo` e' falso finche' non hai scelto la giornata e non c'e' una seduta */
  tipo: 'ON' | 'OFF'
  certo: boolean
  voci: StatoVoce[]
  acqua: { litri: number; obiettivo: number | null; piano: number | null; fatta: boolean } | null
  salePiano: number | null
  fatte: number
  totali: number
}

const virgola = (n: number, d = 1) => n.toFixed(d).replace('.', ',').replace(/,0+$/, '')
const puntini = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const oreMin = (ore: number) => { const m = Math.round(ore * 60); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` }
/** Minuti dalla mezzanotte di `data`; le ore piccole sono ancora quella sera. */
const sera = (hm: string) => { const m = minuti(hm); return m < 360 ? m + 1440 : m }
const orario = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`

/**
 * Che giorno e': quello scelto in Cibo; se no una seduta di quel giorno; se no
 * come va di solito quel giorno della settimana nelle ultime quattro. Con
 * l'acqua e il sale del piano, per dire quanto il kit se ne discosta.
 */
async function tipoDelGiorno(data: string): Promise<{ tipo: 'ON' | 'OFF'; certo: boolean; acqua: number | null; sale: number | null }> {
  const settimane = [1, 2, 3, 4].map((k) => shiftDate(data, -7 * k))
  const [utente, righe, tipi, sedute] = await Promise.all([getUser(), db.nutrition.where('date').equals(data).toArray(), db.dayTypes.toArray(), db.sessions.where('date').anyOf([data, ...settimane]).toArray()])
  const chiave = vivi(righe).find((r) => r.dayType)?.dayType
  const scelta = chiave ? tipi.find((t) => t.key === chiave) : undefined
  const fatte = new Set(vivi(sedute).map((s) => s.date))
  const tipo = scelta ? (/off/i.test(scelta.name) ? 'OFF' : 'ON') : fatte.has(data) || settimane.filter((d) => fatte.has(d)).length >= 2 ? 'ON' : 'OFF'
  const piano = pianoInUso(utente)
  const g = scelta ? giornataDelPiano(piano, scelta.name) : piano.find((x) => new RegExp(`LOW ${tipo}$`).test(x.nome))
  const as = acquaSaleAl(g, data)
  return { tipo, certo: !!scelta || fatte.has(data), acqua: as?.acqua ?? g?.acqua ?? utente?.waterTarget ?? null, sale: as?.sale ?? null }
}

/** La spunta dell'acqua, per chi non conta i bicchieri. Nel diario non scrive niente. */
export const ACQUA = 'acqua'

/** Com'e' messo il kit in un giorno: le voci lette dai dati e quelle spuntate da te. */
export async function giornoKit(u: KitUso, data: string, oggi = todayLocal()): Promise<GiornoKit> {
  const dopo = shiftDate(data, 1)
  // Tutte le letture partono insieme: cosi' la schermata le segue tutte.
  const [misure, sale, righe, passi, abitudine, notti, voci, pasti, nutri, giorno, utente, cardio, sedute] = await Promise.all([
    db.bodyMeasurements.where('date').equals(data).toArray(),
    saleDelDiario(data), db.foodLogs.where('date').equals(data).count(),
    db.habitEntries.where('date').equals(data).toArray(), db.habits.where('key').equals(STEPS).first(),
    db.whoopDays.where('date').equals(dopo).toArray(), integratoriDel(data),
    db.meals.where('date').equals(data).toArray(), db.nutrition.where('date').equals(data).first(),
    tipoDelGiorno(data), getUser(),
    db.cardio.where('date').equals(data).toArray(), db.sessions.where('date').equals(data).toArray(),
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
        const perc = voce.numero ? Math.min(100, Math.round((sale / voce.numero) * 100)) : undefined
        // Col corpo la giornata si chiude la sera: prima, «sotto il massimo» non vuol dire ancora fatto.
        if (righe && voce.numero != null && u.kit.corpo && !passato && sale <= voce.numero) return { voce, fatta: false, daDati: true, testo: t, perc, n: sale }
        return righe && voce.numero != null ? { ...dati(sale <= voce.numero, t, perc), n: sale } : { ...aMano, testo: righe ? t : undefined }
      }
      case 'passi': {
        const n = vivi(passi).find((x) => x.habitKey === STEPS)?.value, meta = voce.numero ?? abitudine?.target
        if (n == null || !meta) return aMano
        return { ...dati(n >= meta, `${puntini(n)}${passato ? '' : ' ora'}`, Math.min(100, Math.round((n / meta) * 100))), n }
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
      case 'sudore': {
        const min = Math.round(vivi(cardio).reduce((a, c) => a + (c.durationMin || 0), 0))
        if (!min || !voce.numero) return aMano
        return min >= voce.numero ? dati(true, `${min} min`) : { ...aMano, testo: `finora ${min} min` }
      }
      case 'seduta': return vivi(sedute).some((s) => s.finishedAt) ? dati(true, 'fatta') : aMano
      default: return aMano
    }
  }
  const tutte = u.kit.voci.filter((x) => !x.solo || x.solo === giorno.tipo).map(stato)
  const obiettivo = u.kit.litri?.[giorno.tipo] ?? giorno.acqua, litri = nutri?.water ?? 0
  const acqua = u.kit.acqua ? { litri, obiettivo, piano: giorno.acqua, fatta: mano.has(ACQUA) || (obiettivo != null && litri >= obiettivo) } : null
  const conAcqua = acqua?.obiettivo != null
  return {
    data, tipo: giorno.tipo, certo: giorno.certo, voci: tutte, acqua, salePiano: giorno.sale,
    fatte: tutte.filter((x) => x.fatta).length + (conAcqua && acqua!.fatta ? 1 : 0),
    totali: tutte.length + (conAcqua ? 1 : 0),
  }
}

/** «Sale aggiunto massimo 3 g», «A letto entro le 23:00»: il testo della voce col suo limite. */
export function testoVoce(x: VoceKit, passiDiSempre?: number): string {
  switch (x.dato) {
    case 'sale': return x.numero != null ? `${x.testo}: massimo ${virgola(x.numero)} g` : x.testo
    case 'passi': { const n = x.numero ?? passiDiSempre; return n ? `${x.testo}: ${puntini(n)}` : x.testo }
    case 'sonno': return x.numero != null ? `${x.testo}: almeno ${virgola(x.numero)}` : x.testo
    case 'sudore': return x.numero != null ? `${x.testo}: ${puntini(x.numero)} min` : x.testo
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
  // Col corpo conta se sei rientrato prima delle altre volte, non se il peso e' sceso: quello scende comunque.
  if (u.kit.corpo) {
    if (u.rientro?.solito == null) return null
    const d = u.rientro.extra - u.rientro.solito
    return { e: d <= -0.3 ? 'si' : d <= -0.1 ? 'poco' : 'no', tuo: false }
  }
  const k = u.kit.misura
  const d = k ? differenza(u, k) : null
  if (!k || d == null) return null
  const s = SOGLIE[k], oltre = (x: number) => (s.bene < 0 ? d <= x : d >= x)
  return { e: oltre(s.bene) ? 'si' : oltre(s.poco) ? 'poco' : 'no', tuo: false }
}

/** Il peso mattina per mattina dalla cena, contro le altre volte senza kit. */
export interface Andamento {
  sera: string
  /** il peso della mattina della cena, o l'ultimo nei tre giorni prima */
  base: number | null
  /** chili in piu' a ogni mattina, 0 = quella della cena; null = non ti sei pesato */
  suo: (number | null)[]
  pesi: (number | null)[]
  solito: (number | null)[]
  volte: number
}
export async function andamento(u: KitUso, oggi = todayLocal()): Promise<Andamento> {
  const sera = u.sera ?? shiftDate(u.dal, -1), n = daysBetween(sera, shiftDate(u.dal, u.giorni))
  const mattine = Array.from({ length: n + 1 }, (_, k) => shiftDate(sera, k))
  const [mappa, s] = await Promise.all([pesiDi([...mattine, ...[1, 2, 3].map((k) => shiftDate(sera, -k))]), solitoRientro(!!u.sushi, sera)])
  const base = [0, 1, 2, 3].map((k) => mappa.get(shiftDate(sera, -k))).find((x) => x) ?? null
  const pesi = mattine.filter((d) => d <= oggi).map((d) => mappa.get(d) ?? null)
  return { sera, base, pesi, suo: pesi.map((p) => (p && base ? Math.round((p - base) * 100) / 100 : null)), solito: s.curva, volte: s.volte }
}
async function rientroDi(u: KitUso): Promise<{ extra?: number; solito?: number } | null> {
  if (!u.kit.corpo) return null
  const a = await andamento(u), k = daysBetween(a.sera, shiftDate(u.dal, u.giorni))
  return { extra: a.suo[k] ?? undefined, solito: a.solito[k] ?? undefined }
}
/** Le volte finite col corpo: quanto meglio (sotto zero) o peggio del solito, in media. */
export function controIlSolito(usi: KitUso[], kitId: string): { volte: number; media: number } | null {
  const d = usi.filter((u) => u.kitId === kitId && u.rientro?.solito != null).map((u) => u.rientro!.extra - u.rientro!.solito!)
  return d.length ? { volte: d.length, media: d.reduce((a, b) => a + b, 0) / d.length } : null
}

/** Finito da poco e non ancora chiuso: in Oggi resta la riga «com'e' andata». */
export async function kitDaChiudere(oggi = todayLocal()): Promise<KitUso | null> {
  return (await elencoUsi()).filter((u) => u.kit.corpo && !u.chiuso && !inCorso(u, oggi) && daysBetween(shiftDate(u.dal, u.giorni), oggi) <= 2).pop() ?? null
}
export async function chiudiUso(id: string): Promise<void> { await db.kitUsi.update(id, { chiuso: true, updatedAt: nowISO() }) }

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
    const r = await rientroDi(u)
    const nuovo = { prima: pulisci(prima), dopo: pulisci(dopo), fatte, totali, ...(r?.extra != null ? { rientro: { extra: r.extra, ...(r.solito != null ? { solito: r.solito } : {}) } } : {}) }
    if (JSON.stringify(nuovo) === JSON.stringify({ prima: u.prima, dopo: u.dopo, fatte: u.fatte, totali: u.totali, ...(u.rientro ? { rientro: u.rientro } : {}) })) continue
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

export { SALATI }
const VIA = 'kit-proposta-via'

export interface Proposta { kit: Kit | null; su: number; prima: number; adesso: number; cena: string; quando: string; altre: string | null }

/** «Non ora»: per tre giorni non lo richiede. */
export function rimandaProposta(oggi = todayLocal()): void {
  try { localStorage.setItem(VIA, shiftDate(oggi, 3)) } catch { /* storage assente */ }
}

const GIORNI_NOMI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']
/** Da quanto in su una cena salata si vede davvero: sotto e' l'oscillazione di tutti i giorni. */
const SOGLIA = 0.8

/**
 * Stai trattenendo? Il peso di stamattina contro la mattina della cena: almeno
 * otto etti in piu', e una cena salata segnata coi tag una o due sere fa.
 */
export async function proposta(oggi = todayLocal()): Promise<Proposta | null> {
  try { if ((localStorage.getItem(VIA) ?? '') > oggi) return null } catch { /* storage assente */ }
  const giorni = [0, 1, 2, 3, 4, 5].map((k) => shiftDate(oggi, -k))
  const [pesi, sere, kit, usi] = await Promise.all([pesiDi(giorni), sereSalate(), elencoKit(), elencoUsi()])
  // Uno in corso o finito da poco: si lascia lavorare.
  if (usi.some((u) => shiftDate(u.dal, u.giorni + 3) > oggi)) return null
  const cena = sere.filter((s) => s.tag && s.d < oggi && s.d >= shiftDate(oggi, -2)).pop()
  const adesso = pesi.get(oggi)
  if (!cena || !adesso) return null
  const prima = [0, 1, 2, 3].map((k) => pesi.get(shiftDate(cena.d, -k))).find((x) => x)
  if (!prima || adesso - prima < SOGLIA - 0.001) return null
  const delPeso = kit.filter((k) => k.misura === 'peso')
  const suo = delPeso.find((k) => !k.bozza && k.corpo) ?? delPeso.find((k) => !k.bozza) ?? delPeso[0] ?? null
  const c = suo ? controIlSolito(usi, suo.id) : null
  return {
    kit: suo, su: adesso - prima, prima, adesso, cena: cena.sushi ? 'sushi' : cena.tag!.toLowerCase(),
    quando: GIORNI_NOMI[new Date(cena.d + 'T12:00:00').getDay()],
    altre: c ? `${c.volte === 1 ? 'L’altra volta' : `Le altre ${c.volte} volte, in media,`} col kit ${Math.abs(c.media) < 0.1 ? 'come al solito' : `${virgola(Math.abs(c.media))} kg ${c.media < 0 ? 'meglio' : 'peggio'} del solito`}.` : null,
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
