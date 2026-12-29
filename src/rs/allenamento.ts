// 🦠RS — la seduta nel formato del coach.
//
// Tu registri qui carichi e ripetizioni, una volta sola. Questo modulo prende la
// seduta del giorno, capisce a quale delle sue cinque giornate corrisponde e
// incolonna le serie sotto l'esercizio giusto — usando i nomi TUOI, che sono
// gia' agganciati ai suoi.
//
// Quello che resta tuo: stimolo, pump, tecnica, compensi, feedback di seduta.
// Sono giudizi, e inventarli vorrebbe dire far decidere il coach su un dato falso.

import { db } from '../db/db'
import { LOCAL_USER_ID } from '../db/seed'
import { SEDUTE_RS, RINOMINE, nomeAl } from './protocollo'
import { conNumeri, fonteAl, pezziScheda, rigaTenuta, schedaDiRs } from './fonte'
import type { User, WorkoutTemplate } from '../db/schema'

const U = LOCAL_USER_ID

export interface SerieRs { kg: number; reps: number; rir?: number }
export interface EsercizioSeduta {
  nome: string
  /** la prescrizione del coach, se questo esercizio e' nella sua scheda */
  prescrizione?: string
  serie: SerieRs[]
  /** era previsto dalla sua giornata? */
  previsto: boolean
}
export interface SedutaRs {
  /** la giornata del coach a cui somiglia di piu' (D1…D5), se ne ha una */
  codice: string | null
  nome: string | null
  /** di chi e' la scheda: del coach, o tua se quel giorno comandava EP */
  fonte: 'RS' | 'EP'
  esercizi: EsercizioSeduta[]
  /** quanti esercizi previsti hai davvero fatto, in percentuale */
  aderenzaLogistica: number | null
  serieTotali: number
}

/** previsti per nome (scheda nel codice) o, dopo una revisione, per id (la tua seduta salvata) */
interface Giornata { codice: string; nome: string; previsti: string[]; ids?: string[] }

type Storico = NonNullable<User['rsSeduteStorico']>

/** La versione delle sedute valida quel giorno: l'ultima revisione salvata entro quella data. */
function fotoAl(storico: Storico, data: string): Storico[number] | null {
  let f: Storico[number] | null = null
  for (const x of storico) if (x.dal <= data) f = x
  return f
}

const norm = (s: string) => s.trim().toLowerCase()

/**
 * Gli esercizi di una sua giornata, con i nomi TUOI: l'import li ha rinominati.
 * Una seduta di prima del cambio di scheda si legge con la scheda di allora.
 */
function previstiDi(s: (typeof SEDUTE_RS)[number], data: string): string[] {
  return s.esercizi.map((e) => {
    const nome = nomeAl(e.nome, data)
    const r = RINOMINE[nome]
    return r == null ? nome : Array.isArray(r) ? r[0] : r
  })
}

/** La giornata scritta nel nome del template da cui e' partita la seduta. */
function daTemplate(nomeTemplate: string, data: string, storico: Storico): Giornata | null {
  const codice = nomeTemplate.match(/\bD\d+\b/)?.[0]
  const foto = fotoAl(storico, data)
  if (foto) {
    const x = codice ? foto.sedute[codice] : undefined
    return x && codice ? { codice, nome: x.nome, previsti: [], ids: x.ids } : null
  }
  const s = SEDUTE_RS.find((x) => x.codice === codice)
  return s ? { codice: s.codice, nome: s.nome, previsti: previstiDi(s, data) } : null
}

/**
 * Le sedute vecchie non dicono da dove sono partite: per quelle si guarda se la
 * lista degli esercizi e' ESATTAMENTE una delle sue giornate — tutti i suoi,
 * nessuno in piu'.
 *
 * Non e' una somiglianza, e' un'impronta. La somiglianza l'ho gia' provata e
 * sbagliava: bastava un esercizio in comune, e leg extension e squat li fai
 * anche negli allenamenti tuoi. Se manca o avanza qualcosa, la seduta e' tua.
 */
function impronta(nomiFatti: string[], idsFatti: string[], data: string, storico: Storico): Giornata | null {
  const foto = fotoAl(storico, data)
  if (foto) {
    const fatti = new Set(idsFatti)
    if (!fatti.size) return null
    for (const [codice, x] of Object.entries(foto.sedute)) {
      const suoi = new Set(x.ids)
      if (suoi.size === fatti.size && [...suoi].every((id) => fatti.has(id))) return { codice, nome: x.nome, previsti: [], ids: x.ids }
    }
    return null
  }
  const fatti = new Set(nomiFatti.filter(Boolean).map(norm))
  if (!fatti.size) return null
  for (const s of SEDUTE_RS) {
    const previsti = previstiDi(s, data)
    const suoi = new Set(previsti.map(norm))
    if (suoi.size !== fatti.size) continue
    if ([...suoi].every((p) => fatti.has(p))) return { codice: s.codice, nome: s.nome, previsti }
  }
  return null
}

type Schede = Map<string, WorkoutTemplate>
type Provenienza = { srcTemplateId?: string | null; date: string }

/** Una scheda di RS fatta in un giorno in cui il piano era gia' il tuo. */
const dopoRs = (s: Provenienza, schede: Schede, u?: User | null): boolean =>
  !!s.srcTemplateId && fonteAl(u, s.date) === 'EP' && schedaDiRs(u, schede.get(s.srcTemplateId))

/**
 * La giornata del coach di questa seduta, se e' davvero sua.
 *
 * Il template di partenza e' una prova; l'impronta degli esercizi vale solo
 * dove la prova manca, e mai prima del giorno in cui il protocollo e' entrato
 * nell'app. Tutto il resto e' tuo.
 */
function giornataDi(sess: Provenienza, nomi: string[], ids: string[], schede: Schede, inizioRs: string | null, storico: Storico, u?: User | null): Giornata | null {
  const t = sess.srcTemplateId ? schede.get(sess.srcTemplateId) : undefined, tpl = t?.name
  // Una scheda di RS rifatta quando comandi gia' tu: la fotografia di quel giorno
  // e' del piano nuovo, che ha un altro D1. Vale la scheda com'e'.
  if (t && dopoRs(sess, schede, u)) {
    const codice = t.name.match(/\bD\d+\b/)?.[0]
    return codice ? { codice, nome: t.name, previsti: [], ids: t.items.map((x) => x.exerciseId) } : null
  }
  if (tpl != null) return tpl.trimStart().startsWith('🦠') ? daTemplate(tpl, sess.date, storico) : null
  if (!inizioRs || sess.date < inizioRs) return null
  return impronta(nomi, ids, sess.date, storico)
}

/** La riga 🦠 di quella seduta («🦠 D2 · …»); senza seduta, la prima che c'è. */
function rigaPrescrizione(settings: string | undefined, codice: string | null): string | undefined {
  const righe = (settings ?? '').split('\n').map((r) => r.trimStart()).filter((r) => r.startsWith('🦠'))
  const r = (codice && righe.find((x) => x.startsWith(`🦠 ${codice} ·`))) || righe[0]
  return r?.replace(/^🦠\s*/, '')
}

/** Il nome del template da cui e' partita la seduta: e' come la chiami tu. */
function nomeTuo(sess: Provenienza, schede: Schede): string | null {
  const tpl = sess.srcTemplateId ? schede.get(sess.srcTemplateId)?.name : undefined
  return tpl && !tpl.trimStart().startsWith('🦠') ? tpl : null
}

/**
 * Da quando il protocollo esiste dentro l'app: il giorno dell'import.
 *
 * Non la settimana 1 del coach — quella e' una data che scegli tu e che puo'
 * stare nel futuro, mentre le sue sedute le stai gia' facendo. Qui serve un
 * fatto, e il fatto e' che prima dell'import quelle schede non c'erano: tutto
 * cio' che hai allenato prima e' roba tua.
 */
async function inizioProtocollo(): Promise<string | null> {
  const u = await db.users.get(U)
  if (u?.rsActive === false) return null
  const suoi = (await db.templates.where('userId').equals(U).toArray())
    .filter((t) => t.name.trimStart().startsWith('🦠'))
    .map((t) => t.createdAt)
    .sort()
  return suoi.length ? suoi[0].slice(0, 10) : null
}

async function leSchede(): Promise<Schede> {
  return new Map((await db.templates.where('userId').equals(U).toArray()).map((t) => [t.id, t]))
}

/** Quali template sono "solo cardio": lo decidi tu dalla scheda. */
async function templateCardio(): Promise<Set<string>> {
  const t = await db.templates.where('userId').equals(U).toArray()
  return new Set(t.filter((x) => x.cardio).map((x) => x.id))
}

/** La seduta del giorno, pronta per il coach. */
export async function sedutaRs(date: string): Promise<SedutaRs | null> {
  const sessioni = (await db.sessions.where('userId').equals(U).toArray())
    .filter((s) => s.date === date && s.finishedAt)
  if (!sessioni.length) return null

  const esercizi: EsercizioSeduta[] = []
  const meta: { id: string; settings?: string }[] = []
  const tuttiEsercizi = await db.exercises.where('userId').equals(U).toArray()

  for (const sess of sessioni) {
    const entrate = (await db.exerciseEntries.where('userId').equals(U).toArray())
      .filter((e) => e.sessionId === sess.id)
      .sort((a, b) => a.order - b.order)
    for (const e of entrate) {
      const ex = tuttiEsercizi.find((x) => x.id === e.exerciseId)
      if (!ex) continue
      const sets = (await db.sets.where('entryId').equals(e.id).toArray())
        .filter((s) => !s.isWarmup)
        .sort((a, b) => a.order - b.order)
      meta.push({ id: ex.id, settings: ex.settings })
      esercizi.push({
        nome: ex.name,
        serie: sets.map((s) => ({ kg: s.weight, reps: s.reps, ...(s.rir != null ? { rir: s.rir } : {}) })),
        previsto: false,
      })
    }
  }

  const nomiTpl = await leSchede()
  const inizio = await inizioProtocollo()
  const utente = await db.users.get(U)
  const storico = utente?.rsSeduteStorico ?? []
  const nomi = esercizi.map((e) => e.nome)
  const ids = meta.map((m) => m.id)
  const g = sessioni.map((s) => giornataDi(s, nomi, ids, nomiTpl, inizio, storico, utente)).find(Boolean) ?? null
  const rifatta = sessioni.find((s) => dopoRs(s, nomiTpl, utente)), tenuta = rifatta && nomiTpl.get(rifatta.srcTemplateId!)

  // La prescrizione sta nelle note dell'esercizio: quella della seduta giusta.
  // Un giorno di RS riletto dopo il passaggio a te: nelle note adesso ci sono le righe
  // del piano nuovo, le sue stanno nelle schede conservate (la sua, poi le altre).
  const mia = !rifatta && fonteAl(utente, date) === 'EP'
  const sue = mia ? [] : [...nomiTpl.values()].filter((t) => schedaDiRs(utente, t))
    .sort((a, b) => Number(b === tenuta || pezziScheda(b.name)?.codice === g?.codice) - Number(a === tenuta || pezziScheda(a.name)?.codice === g?.codice))
  esercizi.forEach((e, k) => {
    const riga = sue.length ? sue.map((t) => rigaTenuta(t, meta[k].id)).find(Boolean) ?? '' : meta[k].settings
    const p = rigaPrescrizione(riga, g?.codice ?? null)
    e.prescrizione = p && mia ? conNumeri(p) : p
  })

  let aderenza: number | null = null
  if (g?.ids) {
    // Dopo una revisione: la tua seduta salvata, esercizio per esercizio.
    const previsti = new Set(g.ids)
    esercizi.forEach((e, k) => { e.previsto = previsti.has(meta[k].id) })
    const fatti = new Set(meta.filter((m, k) => previsti.has(m.id) && esercizi[k].serie.length > 0).map((m) => m.id))
    aderenza = previsti.size ? Math.round((fatti.size / previsti.size) * 100) : null
  } else if (g) {
    const previsti = new Set(g.previsti.map((p) => p.trim().toLowerCase()))
    for (const e of esercizi) e.previsto = previsti.has(e.nome.trim().toLowerCase())
    const fattiPrevisti = esercizi.filter((e) => e.previsto && e.serie.length > 0).length
    aderenza = Math.round((fattiPrevisti / g.previsti.length) * 100)
  }

  return {
    codice: g?.codice ?? null,
    nome: g?.nome ?? null,
    fonte: rifatta ? 'RS' : fonteAl(utente, date),
    esercizi,
    aderenzaLogistica: aderenza,
    serieTotali: esercizi.reduce((s, e) => s + e.serie.length, 0),
  }
}

/** Una riga di testo per seduta: serve alla nota e all'anteprima. */
export function riassunto(s: SedutaRs): string {
  const parti = s.esercizi
    .filter((e) => e.serie.length)
    .map((e) => `${e.nome}: ${e.serie.map((x) => `${x.kg}×${x.reps}`).join(', ')}`)
  return parti.join(' · ')
}

export interface GiornoCalendario {
  /** la seduta: in un giorno ce ne puo' essere piu' di una */
  id: string
  date: string
  /** orario registrato dall app, correggibile a mano dal dettaglio seduta */
  dalle: string
  alle: string | null
  /** nome della seduta: quella del coach se riconosciuta, altrimenti la tua */
  nome: string
  /** viene dal piano: del coach, o tuo se quel giorno comandava EP */
  delCoach: boolean
  fonte: 'RS' | 'EP'
  /** seduta di solo cardio: non e' un allenamento coi pesi, e si vede */
  soloCardio: boolean
  serie: number
}

/**
 * Le sedute di un periodo, con dentro cosa hai fatto.
 *
 * Una passata sola su tutte le tabelle invece di una interrogazione per giorno:
 * il calendario copre un mese e chiedere trenta volte le stesse cose lo
 * renderebbe lento proprio dove deve solo apparire.
 */
export async function calendario(da: string, a: string): Promise<GiornoCalendario[]> {
  const sessioni = (await db.sessions.where('userId').equals(U).toArray())
    .filter((s) => s.date >= da && s.date <= a && s.finishedAt)
  if (!sessioni.length) return []

  const ids = new Set(sessioni.map((s) => s.id))
  const entrate = (await db.exerciseEntries.where('userId').equals(U).toArray()).filter((e) => ids.has(e.sessionId))
  const esercizi = await db.exercises.where('userId').equals(U).toArray()
  const perId = new Map(esercizi.map((e) => [e.id, e.name]))
  const sets = await db.sets.where('userId').equals(U).toArray()
  const serieDi = new Map<string, number>()
  for (const s of sets) serieDi.set(s.entryId, (serieDi.get(s.entryId) ?? 0) + 1)
  const nomiTpl = await leSchede()
  const inizio = await inizioProtocollo()
  const soloCardio = await templateCardio()
  const utente = await db.users.get(U)
  const storico = utente?.rsSeduteStorico ?? []

  const TIPI: Record<string, string> = {
    push: 'Push', pull: 'Pull', legs: 'Legs', upper: 'Upper',
    lower: 'Lower', fullbody: 'Full Body', brosplit: 'Bro Split', custom: 'Custom',
  }

  return sessioni.map((s) => {
    const mie = entrate.filter((e) => e.sessionId === s.id)
    const nomi = mie.map((e) => perId.get(e.exerciseId) ?? '')
    const g = giornataDi(s, nomi, mie.map((e) => e.exerciseId), nomiTpl, inizio, storico, utente)
    const ora = (iso: string | null): string | null => {
      if (!iso) return null
      const d = new Date(iso)
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    }
    return {
      id: s.id,
      date: s.date,
      dalle: ora(s.startedAt) ?? '',
      alle: ora(s.finishedAt),
      // Se la seduta e' tua, si chiama come l'hai chiamata tu: il tipo
      // (Legs, Push) e' l'ultima spiaggia, non il titolo che meriti.
      nome: g?.nome ?? nomeTuo(s, nomiTpl) ?? TIPI[s.type] ?? s.type,
      delCoach: !!g,
      fonte: dopoRs(s, nomiTpl, utente) ? 'RS' : fonteAl(utente, s.date),
      soloCardio: !!s.srcTemplateId && soloCardio.has(s.srcTemplateId),
      serie: mie.reduce((n, e) => n + (serieDi.get(e.id) ?? 0), 0),
    }
  })// Dentro lo stesso giorno contano gli orari: la prima seduta e' quella
  // della mattina, non quella che capita per prima nel database.
  .sort((x, y) => x.date.localeCompare(y.date) || x.dalle.localeCompare(y.dalle))
}

/** Quante sedute prevedeva il piano quel giorno: con RS cinque, con EP quante ne ha il tuo ciclo. */
export async function sedutePreviste(date: string): Promise<number> {
  const u = await db.users.get(U)
  if (fonteAl(u, date) === 'RS') return 5
  return Object.keys(fotoAl(u?.rsSeduteStorico ?? [], date)?.sedute ?? {}).length || 5
}

/**
 * L'aderenza logistica NELLA FORMULA DEL COACH.
 *
 * Lui la calcola cosi', e l'ha scritto nel suo tooltip: sedute inviate negli
 * ultimi sette giorni sulle cinque previste dalla scheda, cardio e riposo
 * esclusi. Non e' la mia — io guardo quanti esercizi di una giornata hai
 * davvero fatto — ma il campo va nella sua tabella e deve parlare la sua
 * lingua: due numeri diversi sotto lo stesso nome sono peggio di nessun numero.
 *
 * Il mio calcolo resta dov'era, per l'app.
 */
export async function aderenzaDelCoach(date: string, previste = 5): Promise<number> {
  const da = new Date(date + 'T00:00:00')
  da.setDate(da.getDate() - 6)
  const dal = da.toISOString().slice(0, 10)

  const soloCardio = await templateCardio()
  const sedute = (await db.sessions.where('userId').equals(U).toArray()).filter((s) =>
    s.finishedAt && s.date >= dal && s.date <= date &&
    !(s.srcTemplateId && soloCardio.has(s.srcTemplateId)),
  )
  return Math.round((sedute.length / previste) * 100)
}
