// Le settimane del ciclo: quante serie e quanti kg oggi, esercizio per esercizio.
//
// Il Cockpit manda, per ogni riga di scheda, una casella a settimana («4x5@92.5»,
// «1x3@105+3x4@95»). Qui si legge quella giusta e si propone. Non si scrive
// niente nel diario: i kg li conferma sempre lui, serie per serie.
//
//   - La settimana e' il giro: si va avanti quando le sedute del giro sono fatte
//     tutte, non quando gira il calendario. Se la D4 slitta a lunedi', resta la
//     D4 di quella settimana. Il rientro (settimana 0) va dal suo primo giorno alla
//     settimana 1; prima ancora le schede sono schede normali, senza obiettivi.
//   - Fondamentali (con `passo`): i kg sono quelli del piano. Se una settimana di
//     base o pesante non e' chiusa tutta, quel peso si ripete e le settimane dopo
//     scendono di un passo.
//   - Gli altri: il peso dell'ultima volta nella stessa scheda, saltando gli
//     scarichi; il piano dice solo da dove si comincia.

import { db } from '../db/db'
import { cicloRs, inizioSettimane, type CicloRs } from './cicloSedute'
import { pezziScheda, schedaInPiano } from './fonte'
import { daysBetween, shiftDate, todayLocal } from '../util/date'
import type { FaseSettimana, ProgrammaRiga, SetEntry, SettimanePiano, User, WorkoutSession, WorkoutTemplate } from '../db/schema'

export const NOME_FASE: Record<FaseSettimana, string> = {
  rientro: 'Rientro', misura: 'Misura', base: 'Base', scarico: 'Scarico', pesante: 'Pesante', test: 'Test',
}
export const SOTTO_FASE: Record<FaseSettimana, string> = {
  rientro: 'leggero, circa 80%', misura: '3 serie con margine', base: 'si sale ogni settimana',
  scarico: 'metà serie, −10%', pesante: 'una da 3, poi 3×4', test: 'il tuo miglior 5',
}
const FASI = Object.keys(NOME_FASE) as FaseSettimana[]
/** I testi delle fasi che un piano nuovo cambia, gia' da leggere. */
export const noteCambiate = (ora: SettimanePiano | undefined, dopo: SettimanePiano | undefined): string[] =>
  (['prima', ...FASI] as const).filter((f) => (ora?.note?.[f] ?? '') !== (dopo?.note?.[f] ?? ''))
    .map((f) => `${f === 'prima' ? 'Prima del ciclo' : NOME_FASE[f]}: ${dopo?.note?.[f] || 'senza nota'}`)

export interface SerieObiettivo { k: number | null; r: string; /** in % della prima serie fatta oggi */ pct?: number }
export type Tono = '' | 'ri' | 'su'
export interface Obiettivo {
  codice: string
  /** 0 = rientro */
  settimana: number
  di: number
  fase: FaseSettimana
  serie: SerieObiettivo[]
  rec: string
  nota: string
  fondamentale: boolean
  /** I kg cambiano con la settimana: fondamentali, e il loro giorno leggero. */
  guidato: boolean
  secondi: boolean
  ripete: boolean
  tono: Tono
  perche: string
  /** La settimana dopo, per dirlo a esercizio finito. */
  dopo: { fase: FaseSettimana; seChiusa: number | null; seNo: number | null } | null
}

export const kgTesto = (n: number) => String(n).replace('.', ',')
export const a25 = (n: number) => Math.round(n / 2.5) * 2.5
/** Il −10% dello scarico: a 2,5 dove il peso va a 2,5, altrimenti al chilo (macchine a pacco). */
const menoDieci = (n: number) => (n % 2.5 === 0 ? a25(n * 0.9) : Math.round(n * 0.9))
const minimo = (r: string) => Number(r.split('-')[0])
export const massimo = (r: string) => Number(r.split('-').pop())
const pesante = (f: FaseSettimana) => f === 'base' || f === 'pesante'

// --- Le caselle --------------------------------------------------------------------

const PEZZO = /^(\d{1,2})x(\d+(?:-\d+)?)(?:@(-?\d+(?:\.\d+)?)(%)?)?$/

/** «1x3@105+3x4@95» → le quattro serie. Null se la casella non si legge. */
export function serieDi(casella: string | null | undefined): SerieObiettivo[] | null {
  if (!casella) return null
  const out: SerieObiettivo[] = []
  for (const p of casella.split('+')) {
    const m = p.match(PEZZO)
    if (!m || Number(m[1]) < 1) return null
    const s: SerieObiettivo = m[4] ? { k: null, r: m[2], pct: Number(m[3]) } : { k: m[3] ? Number(m[3]) : null, r: m[2] }
    for (let i = 0; i < Number(m[1]); i++) out.push({ ...s })
  }
  // Le serie in percentuale partono dalla prima; quando la fai, vale quella vera.
  const prima = out[0]?.k
  return out.map((s) => (s.pct != null && prima != null ? { ...s, k: a25(prima * (1 + s.pct / 100)) } : s))
}

export function settimaneBuone(s: unknown): s is SettimanePiano {
  const x = s as SettimanePiano | null
  return !!x && /^\d{4}-\d{2}-\d{2}$/.test(x.dal ?? '') && Array.isArray(x.fasi) && x.fasi.length > 1 && x.fasi.every((f) => FASI.includes(f))
}
export const programmaBuono = (p: ProgrammaRiga | undefined, quante: number): boolean =>
  !p || (Array.isArray(p.w) && p.w.length === quante && p.w.every((c) => c === null || !!serieDi(c)))

/** Una riga senza tabella: le serie della prescrizione ogni settimana, la meta' negli scarichi. */
function daPrescrizione(sr: string, fasi: FaseSettimana[]): ProgrammaRiga | null {
  const n = sr.match(/^@([A-Z](?:\|[A-Z])*)/)?.[1].split('|').length
  const r = sr.split(' · ').find((x) => /^\d/.test(x) && !/kg/i.test(x))?.match(/^\d+(?:-\d+)?/)?.[0]
  if (!n || !r) return null
  return { w: fasi.map((f) => `${f === 'scarico' ? Math.ceil(n / 2) : f === 'rientro' ? Math.min(2, n) : n}x${r}`) }
}

const casella = (p: ProgrammaRiga, w: number) => serieDi(p.w[w]) ?? (w === 0 ? serieDi(p.w[1]) : null)

/** Gli esercizi della scheda in quella settimana: quelli di solo rientro entrano, quelli senza casella escono. */
export function righeSettimana(t: WorkoutTemplate, w: number): { exerciseId: string; coppia?: string }[] {
  const items = [...t.items].sort((a, b) => a.order - b.order)
  const saltato = (id: string) => !!t.programma?.[id] && !t.programma[id].w[w]
  const vivi = items.filter((x) => !saltato(x.exerciseId))
  const righe: { exerciseId: string; coppia?: string }[] = (vivi.length ? vivi : items).map((x) => ({ exerciseId: x.exerciseId, ...(x.coppia ? { coppia: x.coppia } : {}) }))
  for (const x of t.soloAlcune ?? []) if (x.programma.w[w]) righe.splice(Math.min(x.dopo, righe.length), 0, { exerciseId: x.exerciseId })
  return righe
}

// --- Il contesto: scheda, settimana, cosa c'e' stato prima ---------------------------

interface Contesto {
  t: WorkoutTemplate
  codice: string
  w: number
  settimane: SettimanePiano
  ciclo: CicloRs
  /** Per ogni giro prima di questo, la seduta di questa scheda (l'ultima, se rifatta). */
  passate: Map<number, { id: string; date: string }>
  oggi: string
  /** Le sedute iniziate dopo non contano. */
  finoA: string
}

/**
 * La nota di una scheda per il periodo prima del ciclo («prova 97,5 × 5-6, poi 3×5 a 85»):
 * dal primo giorno del ciclo comanda il piano delle settimane e la nota sparisce da sola.
 */
export function notaPrima(u: User | null | undefined, t: WorkoutTemplate | null | undefined, exerciseId: string, giorno: string): { al: string; testo: string } | null {
  const s = u?.pianoFonte?.settimane, testo = t && schedaInPiano(t) ? t.notePrima?.[exerciseId] : undefined
  if (!s || !testo) return null
  const al = inizioSettimane(s)
  return giorno < al ? { al, testo } : null
}

/** `anchePrima`: serve anche se il ciclo non e' cominciato, per guardare le settimane in anticipo. */
export async function contestoScheda(templateId: string, sessione?: WorkoutSession, anchePrima = false): Promise<Contesto | null> {
  const oggi = todayLocal()
  const [u, t] = await Promise.all([db.users.toCollection().first(), db.templates.get(templateId)])
  const settimane = u?.pianoFonte?.fonte === 'EP' ? u.pianoFonte.settimane : undefined
  const codice = t ? pezziScheda(t.name)?.codice : undefined
  if (!settimane || !t || !codice || !schedaInPiano(t)) return null
  if (sessione && sessione.date < inizioSettimane(settimane)) return null
  const ciclo = await cicloRs(oggi)
  if (!ciclo) return null
  const suo = sessione && ciclo.giri.find((g) => g.sedute.some((s) => s.id === sessione.id))?.numero
  if (!sessione && ciclo.parte && !anchePrima) return null
  const dalRientro = sessione ? sessione.date < settimane.dal : ciclo.settimana === 0 || !!ciclo.parte
  if (sessione && u!.pianoFonte!.cicloDal && sessione.date < u!.pianoFonte!.cicloDal) return null
  const w = dalRientro ? 0 : suo ?? ciclo.settimana
  if (w == null || w >= settimane.fasi.length) return null
  const passate = new Map<number, { id: string; date: string }>()
  if (w > 0) for (const g of ciclo.giri) if (g.numero < w) for (const s of g.sedute) if (s.codice === codice) passate.set(g.numero, { id: s.id, date: s.date })
  return { t, codice, w, settimane, ciclo, passate, oggi: sessione?.date ?? oggi, finoA: sessione?.startedAt ?? '9999' }
}

/** La riga della fase per una seduta, o per quella che stai per iniziare. Null = niente da dire. */
export async function notaFase(templateId: string, sessione?: WorkoutSession): Promise<{ nome: string; testo: string } | null> {
  const [u, t] = await Promise.all([db.users.toCollection().first(), db.templates.get(templateId)])
  const s = u?.pianoFonte?.fonte === 'EP' ? u.pianoFonte.settimane : undefined
  if (!s?.note || !t || !schedaInPiano(t)) return null
  const al = inizioSettimane(s)
  if ((sessione?.date ?? todayLocal()) < al) return s.note.prima ? { nome: `Fino al ${ggmm(al)}`, testo: s.note.prima } : null
  const c = await contestoScheda(templateId, sessione), fase = c?.settimane.fasi[c.w]
  const testo = fase && s.note[fase]
  return testo ? { nome: NOME_FASE[fase], testo } : null
}

const diLavoro = async (entryId: string) => (await db.sets.where({ entryId }).sortBy('order')).filter((s) => !s.isWarmup)

async function serieIn(sessionId: string, exerciseId: string): Promise<SetEntry[]> {
  const entries = (await db.exerciseEntries.where({ sessionId }).toArray()).filter((e) => e.exerciseId === exerciseId)
  return (await Promise.all(entries.map((e) => diLavoro(e.id)))).flat()
}

/** L'ultima volta in assoluto, qualunque scheda: serve solo quando il piano non ha un peso. */
async function ultimaQualsiasi(exerciseId: string, finoA: string): Promise<SetEntry[]> {
  let meglio: { quando: string; sets: SetEntry[] } | null = null
  for (const e of await db.exerciseEntries.where({ exerciseId }).toArray()) {
    const s = await db.sessions.get(e.sessionId)
    if (!s?.finishedAt || s.startedAt >= finoA || (meglio && s.startedAt <= meglio.quando)) continue
    const sets = await diLavoro(e.id)
    if (sets.length) meglio = { quando: s.startedAt, sets }
  }
  return meglio?.sets ?? []
}

// --- Chiusa o no --------------------------------------------------------------------

type Fatta = Pick<SetEntry, 'weight' | 'reps'>

/** Le serie previste che mancano: ognuna vuole una serie fatta con quel peso e quelle ripetizioni. */
function mancanti(piano: SerieObiettivo[], fatte: Fatta[]): SerieObiettivo[] {
  const libere = [...fatte]
  return [...piano].sort((a, b) => (b.k ?? 0) - (a.k ?? 0)).filter((p) => {
    const i = libere.findIndex((f) => f.reps >= minimo(p.r) && (p.k == null || f.weight >= p.k - 0.01))
    if (i < 0) return true
    libere.splice(i, 1)
    return false
  })
}
export const chiusa = (piano: SerieObiettivo[], fatte: Fatta[]) => mancanti(piano, fatte).length === 0

function perCosa(piano: SerieObiettivo[], fatte: Fatta[]): string {
  if (!fatte.length) return 'non l’hai fatto'
  const m = mancanti(piano, fatte)[0]
  const i = fatte.reduce((x, f, j) => (f.reps < minimo(m.r) && f.weight >= (m.k ?? 0) - 0.01 ? j : x), -1)
  if (i >= 0) return `${i === fatte.length - 1 ? 'l’ultima' : `la ${i + 1}ª`} serie si è fermata a ${fatte[i].reps}`
  if (fatte.length < piano.length) return `${fatte.length === 1 ? 'c’è una serie' : `ci sono ${fatte.length} serie`} su ${piano.length}`
  return `non tutte le serie erano a ${kgTesto(m.k ?? 0)} kg`
}

const GIORNI = ['domenica scorsa', 'lunedì scorso', 'martedì scorso', 'mercoledì scorso', 'giovedì scorso', 'venerdì scorso', 'sabato scorso']
const ggmm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`
const quando = (data: string, oggi: string) => {
  const g = daysBetween(data, oggi)
  return g >= 1 && g <= 8 ? GIORNI[new Date(`${data}T12:00`).getDay()] : `il ${ggmm(data)}`
}
const maiuscola = (s: string) => s[0].toUpperCase() + s.slice(1)

// --- L'obiettivo --------------------------------------------------------------------

const giu = (s: SerieObiettivo[], sotto: number): SerieObiettivo[] => {
  if (!sotto) return s
  const prima = (s[0].k ?? 0) - sotto
  return s.map((x) => ({ ...x, k: x.k == null ? null : x.pct != null ? a25(prima * (1 + x.pct / 100)) : x.k - sotto }))
}

function prescrizione(sr: string): { rec: string; nota: string } {
  const p = sr.split(' · '), i = p.findIndex((x) => /^rec\b/.test(x))
  return { rec: i >= 0 ? p[i].replace(/^rec\s+/, '') : '', nota: i >= 0 ? p.slice(i + 1).join(' · ') : '' }
}

async function rigaDi(c: Contesto, exerciseId: string): Promise<{ p: ProgrammaRiga; sr: string } | null> {
  const extra = c.t.soloAlcune?.find((x) => x.exerciseId === exerciseId)
  const inScheda = c.t.items.some((x) => x.exerciseId === exerciseId)
  if (extra && !inScheda) return { p: extra.programma, sr: extra.sr }
  if (!inScheda) return null
  const riga = ((await db.exercises.get(exerciseId))?.settings ?? '').split('\n').map((x) => x.trim()).find((x) => x.startsWith(`🦠 ${c.codice} ·`))
  const sr = riga?.replace(/^🦠\s*D\d+\s*·\s*/, '') ?? ''
  const p = c.t.programma?.[exerciseId] ?? daPrescrizione(sr, c.settimane.fasi)
  return p ? { p, sr } : null
}

/** Come sono andate le settimane prima: quanto si e' scesi dal piano, e il peso di riferimento. */
async function percorso(c: Contesto, exerciseId: string, p: ProgrammaRiga) {
  const sotto: number[] = [0, 0]
  let ultima: { w: number; date: string; piano: SerieObiettivo[]; fatte: SetEntry[]; ok: boolean } | null = null
  let riferimento: { date: string; fatte: SetEntry[] } | null = null
  for (let v = 1; v < c.w; v++) {
    const s = c.passate.get(v), cella = serieDi(p.w[v]), fase = c.settimane.fasi[v]
    const fatte = s ? await serieIn(s.id, exerciseId) : []
    let scende = 0
    if (cella) {
      const piano = p.passo ? giu(cella, sotto[v]) : cella
      const ok = chiusa(piano, fatte)
      if (p.passo && pesante(fase) && !ok) scende = p.passo
      ultima = { w: v, date: s?.date ?? '', piano, fatte, ok }
      if (fatte.length && fase !== 'scarico') riferimento = { date: s!.date, fatte }
    }
    sotto[v + 1] = sotto[v] + scende
  }
  return { sotto, ultima, riferimento }
}
type Percorso = Awaited<ReturnType<typeof percorso>>

/** Le serie di una settimana, coi kg veri: del piano per i fondamentali, dell'ultima volta per gli altri. */
function serieSettimana(c: Contesto, p: ProgrammaRiga, w: number, x: Percorso, senzaPeso: SetEntry[]): SerieObiettivo[] | null {
  const cella = casella(p, w), fase = c.settimane.fasi[w]
  if (!cella) return null
  if (p.passo) return giu(cella, x.sotto[Math.min(w, c.w)] ?? 0)
  if (p.guidata) return cella
  const rif = x.riferimento?.fatte ?? (cella[0].k == null ? senzaPeso : [])
  const di = (i: number) => (rif[i] ?? rif[rif.length - 1])?.weight
  if (fase === 'rientro') return cella.map((s) => ({ ...s, k: s.k ?? (rif.length ? menoDieci(di(0) * 0.89) : null) }))
  if (!rif.length) return cella
  return cella.map((s, i) => ({ ...s, k: fase === 'scarico' ? menoDieci(di(0)) : di(i) }))
}

export async function obiettivoDi(c: Contesto, exerciseId: string, alPostoDi?: string): Promise<Obiettivo | null> {
  const riga = await rigaDi(c, alPostoDi ?? exerciseId)
  if (!riga) return null
  const { p } = riga, fase = c.settimane.fasi[c.w]
  const base = { codice: c.codice, settimana: c.w, di: c.settimane.fasi.length - 1, fase, ...prescrizione(riga.sr), guidato: !!(p.passo || p.guidata), secondi: !!p.secondi, ripete: false, dopo: null }

  // Sostituito per oggi: serie e ripetizioni della scheda, il peso e' un'altra storia.
  if (alPostoDi && alPostoDi !== exerciseId) {
    const cella = casella(p, c.w)
    if (!cella) return null
    const ultime = await ultimaQualsiasi(exerciseId, c.finoA)
    return {
      ...base, fondamentale: false, tono: '',
      serie: cella.map((s, i) => ({ r: s.r, k: (ultime[i] ?? ultime[ultime.length - 1])?.weight ?? null })),
      perche: ultime.length ? 'Al posto di quello della scheda: il peso è l’ultimo che hai usato.' : 'Al posto di quello della scheda: parti leggero.',
    }
  }

  const [x, senzaPeso] = await Promise.all([percorso(c, exerciseId, p), ultimaQualsiasi(exerciseId, c.finoA)])
  const serie = serieSettimana(c, p, c.w, x, senzaPeso)
  if (!serie) return null
  const max = massimo(serie[0].r), k = serie[0].k
  const u = x.ultima, quandoU = u?.date ? quando(u.date, c.oggi) : 'la settimana scorsa'

  if (p.passo) {
    const prima = c.w > 1 ? c.settimane.fasi[c.w - 1] : null
    const ripete = !!u && !u.ok && prima === fase && pesante(fase)
    let tono: Tono = '', perche: string
    if (ripete) { tono = 'ri'; perche = `Ripeti ${kgTesto(k!)}: ${quandoU} ${perCosa(u.piano, u.fatte)}.` }
    else if (fase === 'rientro') perche = 'Primo giro dopo il viaggio: leggero, senza forzare.'
    else if (fase === 'misura') perche = 'Trovi il peso giusto: devono avanzarti 2-3 ripetizioni.'
    else if (fase === 'scarico') perche = 'Settimana di scarico: serve a recuperare, non a spingere.'
    else if (fase === 'test') perche = `Il tuo miglior 5 pulito, obiettivo ${kgTesto(k!)}. Le altre due a −10% di quello che fai.`
    else if (prima !== fase) perche = fase === 'base' ? 'Si parte con la base: fermati quando la ripetizione rallenta.' : 'Prima quella da 3, poi scendi e fai 3 serie da 4.'
    else {
      const d = +(k! - Math.max(...u!.fatte.map((s) => s.weight))).toFixed(2)
      if (d > 0) { tono = 'su'; perche = `+${kgTesto(d)} kg: ${quandoU} tutte le serie pulite.` }
      else perche = d === 0 ? `Lo stesso peso di ${quandoU}: è quello del piano.` : `È il peso del piano: ${quandoU} sei andato più su.`
    }
    const cellaDopo = serieDi(p.w[c.w + 1])
    const sotto = x.sotto[c.w] ?? 0
    const dopo = cellaDopo ? { fase: c.settimane.fasi[c.w + 1], seChiusa: giu(cellaDopo, sotto)[0].k, seNo: giu(cellaDopo, sotto + p.passo)[0].k } : null
    return { ...base, serie, fondamentale: true, ripete, tono, perche, dopo }
  }

  let tono: Tono = '', perche: string
  const rif = x.riferimento
  if (k == null) perche = 'Prima volta: parti leggero. Quello che segni oggi diventa il riferimento.'
  else if (fase === 'scarico') perche = 'Scarico: metà serie, circa −10%.'
  else if (fase === 'rientro') perche = 'Rientro: circa 80%.'
  else if (p.guidata) perche = 'Quello leggero: veloce e pulito.'
  else if (p.max != null && k >= p.max) perche = 'Il peso è il massimo della palestra: contano le ripetizioni.'
  else if (rif && rif.fatte.length >= serie.length && rif.fatte.slice(0, serie.length).every((s) => s.reps >= max)) {
    tono = 'su'; perche = `${maiuscola(quando(rif.date, c.oggi))} ${max}${p.secondi ? '″' : ''} in tutte le serie: sali di un passo.`
  } else perche = `Stesso peso finché non fai ${max}${p.secondi ? '″' : ''} in tutte le serie, poi sali di un passo.`
  return { ...base, serie, fondamentale: false, tono, perche }
}

/** L'obiettivo di un esercizio in una seduta. Null = niente settimane: tutto resta com'era. */
export async function obiettivoEntry(sessionId: string, exerciseId: string, alPostoDi?: string): Promise<Obiettivo | null> {
  const s = await db.sessions.get(sessionId)
  const c = s?.srcTemplateId ? await contestoScheda(s.srcTemplateId, s) : null
  return c ? obiettivoDi(c, exerciseId, alPostoDi) : null
}

/** La scheda di oggi, prima di iniziarla. */
export async function schedaDiOggi(templateId: string): Promise<{ c: Contesto; righe: { exerciseId: string; coppia?: string; ob: Obiettivo | null }[] } | null> {
  const c = await contestoScheda(templateId)
  if (!c) return null
  const righe = []
  for (const r of righeSettimana(c.t, c.w)) righe.push({ ...r, ob: await obiettivoDi(c, r.exerciseId) })
  return { c, righe }
}

// --- Nella seduta --------------------------------------------------------------------

/** I kg del piano per la serie che stai per fare. Null = da trovare. */
export function pesoPiano(ob: Obiettivo, fatte: Fatta[]): number | null {
  const x = ob.serie[Math.min(fatte.length, ob.serie.length - 1)]
  return x.pct != null && fatte[0] ? a25(fatte[0].weight * (1 + x.pct / 100)) : x.k
}
/** La serie `i` e' venuta come previsto? */
export function serieFatta(ob: Obiettivo, i: number, fatte: Fatta[]): boolean {
  const x = ob.serie[i], f = fatte[i]
  return f.reps >= minimo(x.r) && (!ob.fondamentale || x.pct != null || x.k == null || f.weight >= x.k - 0.01)
}

/** Da che numeri parte la serie `n` (da 0). Null nei kg = li scrive lui. */
export function partenzaObiettivo(ob: Obiettivo, fatte: Fatta[], scorsa: Fatta[]): { peso: number | null; reps: number } {
  const n = fatte.length, i = Math.min(n, ob.serie.length - 1), x = ob.serie[i]
  let peso = pesoPiano(ob, fatte)
  // Se oggi hai cambiato peso, la serie dopo parte da quello di oggi.
  if (n > 0 && x.pct == null && (x.k == null || ob.serie[Math.min(n, ob.serie.length) - 1].k === x.k)) peso = fatte[n - 1].weight
  const max = massimo(x.r), min = minimo(x.r), q = scorsa[n] ?? scorsa[scorsa.length - 1]
  return { peso, reps: ob.fondamentale ? max : q ? Math.min(max, Math.max(min, q.reps)) : min }
}

/** I gruppi di serie uguali: uno solo, o due nella pesante e nel test. */
export function gruppi(ob: Obiettivo, fatte: Fatta[] = []): { n: number; r: string; k: number | null }[] {
  if (!ob.fondamentale) return [{ n: ob.serie.length, r: ob.serie[0].r, k: ob.serie[0].k }]
  const out: { n: number; r: string; k: number | null }[] = []
  for (const s of ob.serie) {
    const k = s.pct != null && fatte[0] ? a25(fatte[0].weight * (1 + s.pct / 100)) : s.k
    const g = out[out.length - 1]
    if (g && g.k === k && g.r === s.r) g.n++
    else out.push({ n: 1, r: s.r, k })
  }
  return out
}
const unita = (ob: Obiettivo) => (ob.secondi ? '″' : '')
/** «4×5 · 92,5 kg», «1×3 · 105  +  3×4 · 95». */
export function testoObiettivo(ob: Obiettivo): string {
  const g = gruppi(ob)
  if (g.length === 1) return `${g[0].n}×${g[0].r}${unita(ob)}${g[0].k == null ? '' : ` · ${kgTesto(g[0].k)} kg`}`
  return g.map((x) => `${x.n}×${x.r}${x.k == null ? '' : ` · ${kgTesto(x.k)}`}`).join('  +  ')
}

/** Cosa dire a esercizio finito. */
export function aFine(ob: Obiettivo, fatte: Fatta[]): { tono: Tono; testo: string } {
  const max = massimo(ob.serie[0].r)
  if (ob.fondamentale && pesante(ob.fase)) {
    const ok = chiusa(ob.serie, fatte), d = ob.dopo, uguale = d?.fase === ob.fase
    if (ok) return { tono: 'su', testo: `Fatto, tutte pulite.${uguale ? ` Prossima volta ${kgTesto(d!.seChiusa!)} kg.` : d ? ' La prossima è di scarico.' : ''}` }
    return { tono: 'ri', testo: uguale ? `Fatto. Non tutte chiuse: prossima volta ripeti ${kgTesto(d!.seNo!)} kg.` : 'Fatto. Non tutte chiuse; la prossima è di scarico, poi riparti un passo sotto.' }
  }
  if (ob.fondamentale && ob.fase === 'test') return { tono: 'su', testo: `Fatto. La tua serie di oggi: ${kgTesto(fatte[0].weight)} × ${fatte[0].reps}.` }
  if (!ob.fondamentale && ob.serie[0].k == null) return { tono: 'su', testo: `Fatto. Il riferimento per la prossima volta è ${kgTesto(fatte[fatte.length - 1].weight)} kg.` }
  if (/^Stesso peso|sali di un passo/.test(ob.perche) && fatte.every((s) => s.reps >= max)) return { tono: 'su', testo: `Fatto, ${max}${unita(ob)} in tutte le serie: la prossima volta sali di un passo.` }
  return { tono: 'su', testo: 'Fatto.' }
}

// --- Le date e le 12 settimane ---------------------------------------------------------

/** Il giorno previsto per una scheda nella settimana `w`. Null senza giorno scritto nel Cockpit. */
function previsto(c: Pick<Contesto, 'ciclo' | 'settimane' | 'codice'>, giorno: number | undefined, w: number): string | null {
  if (w === 0) return c.settimane.rientro?.[c.codice] ?? null
  if (!giorno) return null
  const ora = c.ciclo.parte ? 0 : c.ciclo.settimana ?? 1
  if (ora === 0) return shiftDate(c.settimane.dal, (w - 1) * 7 + giorno - 1)
  // Il giro nuovo comincia di lunedi'; se quello prima si e' chiuso tardi, le sedute scorrono.
  const g = new Date(`${c.ciclo.dal}T12:00`).getDay()
  const inizio = shiftDate(c.ciclo.dal, [1, 0, -1, -1, -1, 3, 2][g])
  return shiftDate(inizio, (w - ora) * 7 + giorno - 1)
}

const CORTI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab']
/** Per la striscia di Allena: che giorno tocca alle sedute che mancano. */
export async function giorniPrevisti(ciclo: CicloRs): Promise<Record<string, string>> {
  const u = await db.users.toCollection().first(), settimane = u?.pianoFonte?.settimane
  if (!settimane || ciclo.settimana == null) return {}
  const out: Record<string, string> = {}, oggi = todayLocal()
  for (const p of ciclo.passi) {
    const id = ciclo.schede[p.codice]?.templateId, t = id ? await db.templates.get(id) : undefined
    const d = previsto({ ciclo, settimane, codice: p.codice }, t?.giorno, ciclo.settimana)
    if (d && d > oggi) out[p.codice] = CORTI[new Date(`${d}T12:00`).getDay()]
  }
  return out
}

export interface RigaSettimana { w: number; data: string; fase: FaseSettimana; testo: string; ora: boolean }
export async function quadroSettimane(templateId: string, exerciseId: string | null, sessionId?: string): Promise<{ righe: RigaSettimana[]; exerciseId: string; ob: Obiettivo | null } | null> {
  const s = sessionId ? await db.sessions.get(sessionId) : undefined
  const c = await contestoScheda(templateId, s, true)
  if (!c) return null
  const ora = c.ciclo.parte ? 0 : c.ciclo.settimana
  const es = exerciseId ?? c.t.items.find((x) => c.t.programma?.[x.exerciseId]?.passo)?.exerciseId ?? c.t.items[0]?.exerciseId
  const riga = es ? await rigaDi(c, es) : null
  if (!es || !riga) return null
  const [x, senzaPeso, ob] = await Promise.all([percorso(c, es, riga.p), ultimaQualsiasi(es, c.finoA), obiettivoDi(c, es)])
  const vere = new Map(c.ciclo.giri.map((g) => [g.numero, g.sedute.filter((y) => y.codice === c.codice).pop()?.date]))
  const righe: RigaSettimana[] = []
  for (let w = 1; w < c.settimane.fasi.length; w++) {
    const serie = serieSettimana(c, riga.p, w, x, senzaPeso), fase = c.settimane.fasi[w]
    const d = (ora ? vere.get(w) : undefined) ?? (w >= (ora ?? 99) ? previsto(c, c.t.giorno, w) : null)
    const testo = !serie ? '—' : testoObiettivo({ serie, fondamentale: !!riga.p.passo, secondi: !!riga.p.secondi } as Obiettivo).replace(' kg', '')
    righe.push({ w, data: d ? ggmm(d) : '', fase, testo, ora: w === c.w })
  }
  return { righe, exerciseId: es, ob }
}
