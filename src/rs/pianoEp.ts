// Il piano che arriva dal Cockpit: l'interruttore RS | EP e quello che hai
// approvato (macro delle quattro giornate, ciclizzazione, schede).
//
// Il telefono legge e propone; cambia qualcosa solo quando tocchi «Applica»,
// e mai prima della data da cui il piano vale. Non si toccano mai il diario e le
// sedute gia' fatte; i pasti delle giornate tipo cambiano solo se nel Cockpit li
// hai scritti (vedi pastiPiano.ts).
//
// Le schede si riconoscono dal loro id: una scheda che c'era resta la stessa,
// con la sua storia; una nuova si aggiunge; quelle che il piano nuovo non ha
// vanno fra i cicli conservati, con le loro prescrizioni. Niente si cancella.
//
// Passando a EP si tiene una copia del piano di RS com'era sul telefono: se
// giri l'interruttore indietro, torna quella. Le sue giornate tipo e i suoi
// obiettivi restano anche visibili in Cibo, come «RS · LOW ON» e le altre.

import { db, newId, nowISO } from '../db/db'
import { LOCAL_USER_ID } from '../db/seed'
import { WORKER, deviceId } from '../db/whoop'
import { collegato } from '../db/autogestione'
import { todayLocal } from '../util/date'
import { conNumeri, fonteDi, schedaInPiano, pezziScheda, type Fonte } from './fonte'
import { conVersione } from '../db/targetStorico'
import { saleDelPiano } from '../db/diet'
import { pianoDi, applicaPiano, confrontaPiano, acquaSaleAl, type ConfrontoGiornata } from './piano'
import { pastiBuoni, riferimentoDi, cambiPasti, scriviPasti, rimettiPastiRs, type CambioPasto, type PastiPiano } from './pastiPiano'
import { doppioniBuoni, cambiDoppioni, scriviDoppioni, type CambioDoppione, type DoppioniPiano } from './doppioni'
import { cicloValido } from './ciclo'
import { settimaneBuone, programmaBuono, noteCambiate } from './settimane'
import { NOME_CARDIO } from './passiEquivalenti'
import { updateUser } from '../db/repo'
import { STEPS, ensureHabits, getHabit, setHabitTarget } from '../db/habits'
import type {
  CardioType, MovimentoPiano, Exercise, GiornataPianoRs, MuscleGroup, SchedaPiano, SettimanePiano, TemplateItem, User, WorkoutTemplate, WorkoutType,
} from '../db/schema'

const U = LOCAL_USER_ID
const ARRIVATO = 'autog-piano'
const LETTO = 'autog-piano-letto'
const DA_DIRE = 'autog-piano-esito'
const OGNI_MS = 30 * 60 * 1000
export const EVENTO_PIANO = 'piano-arrivato'

type Totali = GiornataPianoRs['targets']

/** Il foglio del Cockpit. Con `fonte: 'RS'` dieta e schede non ci sono: tornano le sue. */
export interface PianoArrivato {
  fonte: Fonte
  n: number
  /** Da quando vale: prima di quel giorno non si applica. */
  dal: string
  at: string
  nota?: string
  dieta?: { giornate: { key: string; targets: Totali }[]; ciclo: string; passi?: number; cardio?: { tipo: string; volte: number; minuti: number }; pasti?: PastiPiano; acqua?: Partial<Record<'ON' | 'OFF' | 'HIGH', { a: number; s: number }>> }
  schede?: { nome: string; giorni: number; lista: SchedaPiano[]; settimane?: SettimanePiano }
  /** Gli alimenti doppi uniti o corretti nel Cockpit. */
  doppioni?: DoppioniPiano
}

const TIPI: WorkoutType[] = ['push', 'pull', 'legs', 'upper', 'lower', 'fullbody', 'brosplit', 'custom']
const MUSCOLI: MuscleGroup[] = ['petto', 'schiena', 'spalle', 'bicipiti', 'tricipiti', 'quadricipiti', 'femorali', 'glutei', 'polpacci', 'core', 'altro']
const CHIAVI = ['rs_low_on', 'rs_low_off', 'rs_high_on', 'rs_high_off']
const n = (s: string) => s.trim().toLowerCase()

/** Passi e cardio del foglio; un numero che non torna e' come se non ci fosse. */
export function movimentoDi(p: PianoArrivato): MovimentoPiano | null {
  const passi = Number(p.dieta?.passi), c = p.dieta?.cardio
  if (p.fonte !== 'EP' || !(passi >= 500 && passi <= 50000)) return null
  const tipo = c && c.tipo in NOME_CARDIO ? c.tipo as CardioType : null
  return { passi: Math.round(passi), ...(c && tipo && c.volte > 0 && c.minuti > 0 ? { cardio: { tipo, volte: c.volte, minuti: c.minuti } } : {}) }
}

/** Acqua e sale di una giornata nel foglio; un numero che non torna e' come se non ci fosse. */
const TIPO_DI: Record<string, 'ON' | 'OFF' | 'HIGH'> = { rs_low_on: 'ON', rs_low_off: 'OFF', rs_high_on: 'HIGH', rs_high_off: 'HIGH' }
function acquaSaleDi(p: PianoArrivato, key: string): { acqua: number; sale: number } | null {
  const x = p.fonte === 'EP' ? p.dieta?.acqua?.[TIPO_DI[key]] : undefined, acqua = Number(x?.a), sale = Number(x?.s)
  return x && acqua > 0 && acqua <= 15 && sale >= 0 && sale <= 50 ? { acqua, sale } : null
}

/** La versione nuova vale da oggi: i giorni prima tengono la loro. */
function conAcquaSale(g: GiornataPianoRs, nuovo: { acqua: number; sale: number } | null): Pick<GiornataPianoRs, 'acquaSale'> {
  const oggi = todayLocal(), ora = acquaSaleAl(g, oggi)
  if (!nuovo || (ora && ora.acqua === nuovo.acqua && ora.sale === nuovo.sale)) return {}
  return { acquaSale: [...(g.acquaSale ?? []).filter((v) => v.dal < oggi), { dal: oggi, ...nuovo }] }
}

/** Un foglio a meta' non si propone: o e' intero, o e' come se non fosse arrivato. */
export function foglioBuono(p: Partial<PianoArrivato> | null): p is PianoArrivato {
  if (!p || !(p.fonte === 'RS' || p.fonte === 'EP') || !Number.isInteger(p.n) || !/^\d{4}-\d{2}-\d{2}$/.test(p.dal ?? '') || !p.at) return false
  if (p.fonte === 'RS') return true
  const g = p.dieta?.giornate, l = p.schede?.lista, w = p.schede?.settimane
  if (w && !settimaneBuone(w)) return false
  if (p.dieta?.pasti && !pastiBuoni(p.dieta.pasti, CHIAVI)) return false
  if (p.doppioni && !doppioniBuoni(p.doppioni)) return false
  return Array.isArray(g) && CHIAVI.every((k) => g.some((x) => x.key === k && ['kcal', 'carbs', 'protein', 'fat'].every((m) => Number(x.targets?.[m as keyof Totali]) > 0)))
    && Array.isArray(l) && l.length > 0 && new Set(l.map((s) => s.uid)).size === l.length && new Set(l.map((s) => s.codice)).size === l.length
    && l.every((s) => !!s.uid && /^D\d+$/.test(s.codice) && !!s.nome?.trim() && Array.isArray(s.righe) && s.righe.length > 0 && s.righe.every((r) => !!r.nome?.trim())
      && [...s.righe, ...(s.soloAlcune ?? [])].every((r) => !r.programma || (!!w && programmaBuono(r.programma, w.fasi.length))))
}

/** L'ultimo foglio arrivato, applicato o no. */
export function pianoArrivato(): PianoArrivato | null {
  try { const p = JSON.parse(localStorage.getItem(ARRIVATO) || 'null'); return foglioBuono(p) ? p : null } catch { return null }
}

/** Quello ancora da applicare. Un «torna a RS» quando si e' gia' con RS non dice niente. */
export function daApplicare(u: User | null | undefined, p = pianoArrivato()): PianoArrivato | null {
  if (!p) return null
  const f = u?.pianoFonte
  // Applicato con una versione dell'app che i pasti o i doppioni non li conosceva: restano da applicare quelli.
  const resto = p.fonte === 'EP' && f?.fonte === 'EP' && p.n === f.n && ((!!p.dieta?.pasti && f.pasti !== p.n) || (!!p.doppioni && f.doppioni !== p.n))
  if (p.n <= (f?.n ?? 0) && !resto) return null
  if (p.fonte === 'RS' && fonteDi(u) === 'RS') return null
  return p
}

/** Gli alimenti che i pasti del foglio usano: quelli non si nascondono. */
const nelFoglio = (p: PianoArrivato) => new Set((p.dieta?.pasti?.alimenti ?? []).map((a) => a.id))

export type EsitoLettura = 'nuovo' | 'uguale' | 'niente' | 'errore' | 'scollegato' | 'presto'

/** Chiede il foglio al Worker, al massimo ogni mezz'ora; se non arriva resta quello che c'era. */
export async function leggiPiano(forza = false): Promise<EsitoLettura> {
  if (!collegato()) return 'scollegato'
  try {
    await mandaEsito()
    if (!forza && Date.now() - Number(localStorage.getItem(LETTO) || 0) < OGNI_MS) return 'presto'
    const r = await fetch(`${WORKER}/autogestione/piano`, { headers: { 'x-device': deviceId() } })
    if (r.status === 404) { localStorage.setItem(LETTO, String(Date.now())); return 'niente' }
    if (!r.ok) return 'errore'
    const p = await r.json() as Partial<PianoArrivato>
    if (!foglioBuono(p)) return 'errore'
    localStorage.setItem(LETTO, String(Date.now()))
    const prima = pianoArrivato()
    // Cloudflare puo' ridare per un minuto quello di prima: non si torna indietro.
    if (prima && p.at <= prima.at) return 'uguale'
    localStorage.setItem(ARRIVATO, JSON.stringify(p))
    window.dispatchEvent(new Event(EVENTO_PIANO))
    return 'nuovo'
  } catch { return 'errore' }
}

/** Dice al Cockpit cosa e' in uso qui. Se la rete manca, riprova alla prossima apertura. */
async function mandaEsito(): Promise<void> {
  const testo = localStorage.getItem(DA_DIRE)
  if (!testo || !collegato()) return
  const r = await fetch(`${WORKER}/autogestione/piano-esito`, {
    method: 'POST', headers: { 'x-device': deviceId(), 'content-type': 'application/json' }, body: testo,
  })
  if (r.ok && localStorage.getItem(DA_DIRE) === testo) localStorage.removeItem(DA_DIRE)
}

// --- Le righe 🦠 nelle note dell'esercizio ---------------------------------------

const RIGA = /^🦠\s*(D\d+)\s*·\s*(.*)$/
const righe = (settings?: string) => (settings ?? '').split('\n').map((r) => r.trimEnd()).filter((r) => r.trim())

/** Il recupero, quando ne e' scritto uno solo («rec 120″»; non «rec 90-120″»). */
const recupero = (sr: string) => { const m = sr.match(/\brec (\d+)″/); return m ? Number(m[1]) : undefined }

/** Le schede come sono adesso sul telefono, nella forma in cui viaggiano. */
export function schedeDi(templates: WorkoutTemplate[], esercizi: Map<string, Exercise>): SchedaPiano[] {
  return templates.map((t) => {
    const p = pezziScheda(t.name)
    if (!p) return null
    return {
      uid: t.id, codice: p.codice, nome: p.nome, tipo: t.type, ...(t.focus ? { focus: t.focus } : {}), ...(t.notaSeduta ? { nota: t.notaSeduta } : {}),
      righe: [...t.items].sort((a, b) => a.order - b.order).map((it) => {
        const e = esercizi.get(it.exerciseId)
        const sr = t.prescrizioni?.[it.exerciseId]
          ?? righe(e?.settings).map((r) => r.trim().match(RIGA)).find((m) => m?.[1] === p.codice)?.[2] ?? ''
        return { id: it.exerciseId, nome: e?.name ?? '', muscolo: e?.muscle, sr, ...(it.coppia ? { coppia: it.coppia } : {}), ...(t.programma?.[it.exerciseId] ? { programma: t.programma[it.exerciseId] } : {}), ...(t.notePrima?.[it.exerciseId] ? { notaPrima: t.notePrima[it.exerciseId] } : {}) }
      }),
    }
  }).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => Number(a.codice.slice(1)) - Number(b.codice.slice(1)))
}

/** Righe del piano su esercizi che quella scheda non ha (piu'). */
async function righeSciolte(schede: SchedaPiano[]): Promise<{ id: string; righe: string[] }[]> {
  return (await db.exercises.toArray()).flatMap((e) => {
    const r = righe(e.settings).filter((x) => {
      const codice = x.trim().match(RIGA)?.[1]
      return codice && !schede.some((s) => s.codice === codice && s.righe.some((y) => y.id === e.id))
    })
    return r.length ? [{ id: e.id, righe: r }] : []
  })
}

async function schedeAdesso(): Promise<SchedaPiano[]> {
  const e = new Map((await db.exercises.toArray()).map((x) => [x.id, x]))
  return schedeDi((await db.templates.where('userId').equals(U).toArray()).filter(schedaInPiano), e)
}

// --- Cosa cambierebbe ------------------------------------------------------------

export interface CambioScheda { codice: string; nome: string; stato: 'nuova' | 'cambia' | 'uguale' | 'esce'; dettagli: string[] }
export interface Anteprima {
  piano: PianoArrivato
  /** Si puo' applicare solo dal giorno da cui vale. */
  pronto: boolean
  dieta: ConfrontoGiornata[]
  /** I pasti delle giornate tipo che cambiano, e gli alimenti che sul telefono non ci sono ancora. */
  pasti: CambioPasto[]
  alimentiNuovi: string[]
  /** Gli alimenti doppi che spariscono dall'elenco, e quelli che ci tornano. */
  doppioni: { uniti: CambioDoppione[]; tornano: string[] }
  /** Acqua e sale delle giornate in cui cambiano. */
  acquaSale: { nome: string; prima: { acqua: number; sale: number | null }; dopo: { acqua: number; sale: number } }[]
  ciclo: { prima: string; dopo: string } | null
  schede: CambioScheda[]
  /** Il nome del ciclo e i giorni di un giro. */
  giro: { nome: string; giorni: number; settimane?: SettimanePiano } | null
  /** I testi delle fasi, quelli che cambiano. */
  noteFasi: string[]
  /** L'obiettivo passi, se cambia; e il cardio del piano (null = niente cardio). */
  passi: { prima: number; dopo: number } | null
  cardio: MovimentoPiano['cardio'] | null
}

/** Dieta e schede che questo foglio porta davvero: per RS, la copia tenuta quando sei passato a EP. */
function contenuto(p: PianoArrivato, u?: User | null): { giornate: GiornataPianoRs[]; ciclo?: string; lista: SchedaPiano[] } {
  if (p.fonte === 'RS') {
    const t = u?.pianoRsTenuto
    return { giornate: t?.piano?.giornate ?? [], ...(t?.ciclo ? { ciclo: t.ciclo } : {}), lista: t?.schede ?? [] }
  }
  // Dal Cockpit arrivano i macro; i pasti di riferimento restano quelli in uso, se non li hai scritti.
  const giornate = pianoDi(u).flatMap((g) => {
    const x = p.dieta!.giornate.find((y) => y.key === g.key)
    return x ? [{ ...g, targets: { ...x.targets }, ...conAcquaSale(g, acquaSaleDi(p, g.key)), ...(p.dieta!.pasti ? { pasti: riferimentoDi(p.dieta!.pasti, g) } : {}) }] : []
  })
  return { giornate, ciclo: p.dieta!.ciclo, lista: p.schede!.lista }
}

function confrontaScheda(a: SchedaPiano, b: SchedaPiano): string[] {
  const out: string[] = []
  if (a.codice !== b.codice) out.push(`era ${a.codice}`)
  if (n(a.nome) !== n(b.nome)) out.push(`si chiamava ${a.nome}`)
  if (n(a.nota ?? '') !== n(b.nota ?? '')) out.push(b.nota ? `nota della seduta: «${b.nota}»` : 'senza nota della seduta')
  // Un esercizio nuovo viaggia senza id e sul telefono ne prende uno: se il nome e' lo stesso, e' lui.
  const ids = new Set(b.righe.map((r) => r.id).filter(Boolean)), daNome = new Map(a.righe.filter((r) => !r.id || !ids.has(r.id)).map((r) => [n(r.nome), r.id ?? n(r.nome)]))
  const suoi = new Set(a.righe.map((r) => r.id).filter(Boolean))
  const ch = (r: SchedaPiano['righe'][number]) => (r.id && suoi.has(r.id) ? r.id : daNome.get(n(r.nome)) ?? r.id ?? n(r.nome))
  const prima = new Map(a.righe.map((r) => [ch(r), r])), dopo = new Map(b.righe.map((r) => [ch(r), r]))
  for (const r of b.righe) {
    const v = prima.get(ch(r))
    if (!v) out.push(`+ ${r.nome}`)
    else if (n(v.sr) !== n(r.sr)) out.push(`${r.nome}: ${r.sr || 'senza prescrizione'}`)
    else if (JSON.stringify(v.programma ?? null) !== JSON.stringify(r.programma ?? null)) out.push(`${r.nome}: ${r.programma ? 'cambiano le settimane' : 'senza settimane'}`)
    else if (n(v.notaPrima ?? '') !== n(r.notaPrima ?? '')) out.push(`${r.nome}: ${r.notaPrima ? `nota «${r.notaPrima}»` : 'senza nota'}`)
    else if (!!v.coppia !== !!r.coppia) out.push(`${r.nome}: ${r.coppia ? 'in superset' : 'non più in superset'}`)
  }
  for (const r of a.righe) if (!dopo.has(ch(r))) out.push(`− ${r.nome}`)
  const comuni = (s: SchedaPiano, altra: Map<string, unknown>) => s.righe.map(ch).filter((k) => altra.has(k)).join('|')
  if (comuni(a, dopo) !== comuni(b, prima)) out.push('ordine diverso')
  return out
}

export async function anteprimaPiano(p: PianoArrivato): Promise<Anteprima> {
  const u = await db.users.get(U)
  const c = contenuto(p, u), adesso = await schedeAdesso()
  const vecchie = new Map(adesso.map((s) => [s.uid, s])), nuove = new Set(c.lista.map((s) => s.uid))
  const mov = movimentoDi(p), passiOra = (await getHabit(STEPS))?.target, passiDopo = mov?.passi ?? (p.fonte === 'RS' ? u?.pianoRsTenuto?.passi : undefined)
  const cicloOra = cicloValido(u?.rsCiclo), cicloNuovo = c.ciclo ? cicloValido(c.ciclo) : cicloOra
  const tuoi = p.fonte === 'EP' && p.dieta?.pasti ? await cambiPasti(p.dieta.pasti, c.giornate) : { pasti: [], nuovi: [] }
  const acquaSale: Anteprima['acquaSale'] = []
  for (const g of pianoDi(u)) {
    const dopo = acquaSaleDi(p, g.key), ora = acquaSaleAl(g, todayLocal())
    const prima = ora ?? { acqua: g.acqua, sale: await saleDelPiano(g.nome) }
    if (dopo && g.key !== 'rs_high_off' && (dopo.acqua !== prima.acqua || dopo.sale !== prima.sale)) acquaSale.push({ nome: g.nome, prima, dopo })
  }
  const stessi = (g: ConfrontoGiornata) => (['kcal', 'carbs', 'protein', 'fat'] as const).every((k) => g.prima[k] === g.dopo[k])
  return {
    piano: p,
    pronto: todayLocal() >= p.dal,
    // Coi pasti scritti da te qui restano i macro: gli alimenti stanno in `pasti`, a confronto coi tuoi di adesso.
    dieta: (await confrontaPiano(c.giornate)).filter((g) => (p.dieta?.pasti ? !stessi(g) : g.cambiata)),
    pasti: tuoi.pasti, alimentiNuovi: tuoi.nuovi, acquaSale,
    doppioni: p.fonte === 'EP' && p.doppioni ? await cambiDoppioni(p.doppioni, nelFoglio(p)) : { uniti: [], tornano: [] },
    ciclo: cicloOra === cicloNuovo ? null : { prima: cicloOra, dopo: cicloNuovo },
    schede: [
      ...c.lista.map((s): CambioScheda => {
        const v = vecchie.get(s.uid)
        const dettagli = v ? confrontaScheda(v, s) : s.righe.map((r) => `${r.nome}${r.sr ? ` · ${r.sr}` : ''}`)
        return { codice: s.codice, nome: s.nome, stato: !v ? 'nuova' : dettagli.length ? 'cambia' : 'uguale', dettagli: p.fonte === 'EP' ? dettagli.map(conNumeri) : dettagli }
      }),
      ...adesso.filter((s) => !nuove.has(s.uid)).map((s): CambioScheda => ({ codice: s.codice, nome: s.nome, stato: 'esce', dettagli: [] })),
    ],
    giro: p.schede ? { nome: p.schede.nome, giorni: p.schede.giorni, ...(p.schede.settimane ? { settimane: p.schede.settimane } : {}) } : null,
    noteFasi: p.schede ? noteCambiate(u?.pianoFonte?.settimane, p.schede.settimane) : [],
    passi: passiOra != null && passiDopo != null && passiOra !== passiDopo ? { prima: passiOra, dopo: passiDopo } : null,
    cardio: mov?.cardio ?? null,
  }
}

// --- Applicare ---------------------------------------------------------------------

/** L'esercizio di una riga: per id, poi per nome esatto; se non c'e' si crea col suo nome. */
async function esercizioDi(r: SchedaPiano['righe'][number], tutti: Map<string, Exercise>, ts: string): Promise<string> {
  if (r.id && tutti.has(r.id)) return r.id
  const stesso = [...tutti.values()].find((e) => n(e.name) === n(r.nome))
  if (stesso) return stesso.id
  const muscolo = MUSCOLI.includes(r.muscolo as MuscleGroup) ? r.muscolo as MuscleGroup : 'altro'
  const e: Exercise = { id: r.id || newId(), userId: U, createdAt: ts, updatedAt: ts, name: r.nome.trim(), muscle: muscolo, isCustom: true, aliases: [] }
  await db.exercises.add(e)
  tutti.set(e.id, e)
  return e.id
}

/** Scrive le schede del piano. Dice se il ciclo e' un altro (schede diverse, non solo ritoccate). */
async function scriviSchede(lista: SchedaPiano[], ts: string, sciolte: { id: string; righe: string[] }[] = []): Promise<{ altroCiclo: boolean; foto: Record<string, { nome: string; ids: string[] }> }> {
  const esercizi = new Map((await db.exercises.toArray()).map((e) => [e.id, e]))
  const templates = await db.templates.where('userId').equals(U).toArray()
  const prima = templates.filter(schedaInPiano)
  const uids = new Set(lista.map((s) => s.uid))

  // Le schede che escono si portano via le loro prescrizioni, prima che le note cambino.
  for (const s of schedeDi(prima.filter((t) => !uids.has(t.id)), esercizi)) {
    await db.templates.update(s.uid, {
      fuoriPiano: true, updatedAt: ts,
      prescrizioni: Object.fromEntries(s.righe.filter((r) => r.id && r.sr).map((r) => [r.id!, r.sr])),
    })
  }

  // Le note: via tutte le righe del piano, dentro quelle nuove. Le tue restano.
  const nuove = new Map<string, string[]>()
  const foto: Record<string, { nome: string; ids: string[] }> = {}
  for (const s of [...lista].sort((a, b) => Number(a.codice.slice(1)) - Number(b.codice.slice(1)))) {
    const items: TemplateItem[] = []
    const programma: NonNullable<WorkoutTemplate['programma']> = {}
    const notePrima: Record<string, string> = {}
    for (const r of s.righe) {
      const id = await esercizioDi(r, esercizi, ts)
      items.push({ exerciseId: id, order: items.length, ...(r.coppia ? { coppia: r.coppia } : {}) })
      if (r.programma) programma[id] = r.programma
      if (r.notaPrima?.trim()) notePrima[id] = r.notaPrima.trim()
      if (r.sr.trim()) nuove.set(id, [...(nuove.get(id) ?? []), `🦠 ${s.codice} · ${r.sr.trim()}`])
    }
    // Gli esercizi di alcune settimane soltanto non sono righe della scheda: restano a parte.
    const soloAlcune: NonNullable<WorkoutTemplate['soloAlcune']> = []
    for (const r of s.soloAlcune ?? []) if (r.programma) soloAlcune.push({ exerciseId: await esercizioDi(r, esercizi, ts), dopo: r.dopo, sr: r.sr, programma: r.programma })
    const settimane = {
      ...(Object.keys(programma).length ? { programma } : {}), ...(soloAlcune.length ? { soloAlcune } : {}), ...(s.giorno ? { giorno: s.giorno } : {}),
      ...(Object.keys(notePrima).length ? { notePrima } : {}), ...(s.nota?.trim() ? { notaSeduta: s.nota.trim() } : {}),
    }
    const nome = `🦠 ${s.codice} · ${s.nome.trim()}`
    const tipo = TIPI.includes(s.tipo as WorkoutType) ? s.tipo as WorkoutType : 'custom'
    foto[s.codice] = { nome, ids: items.map((x) => x.exerciseId) }
    const t = templates.find((x) => x.id === s.uid)
    if (t) {
      // put e non update: `fuoriPiano` e `prescrizioni` devono sparire, non restare a undefined.
      const { fuoriPiano: _f, prescrizioni: _p, focus: _m, programma: _w, soloAlcune: _s, giorno: _g, notePrima: _n, notaSeduta: _d, ...resto } = t
      await db.templates.put({ ...resto, name: nome, type: s.tipo ? tipo : t.type, items, ...(s.focus ? { focus: s.focus } : {}), ...settimane, updatedAt: ts })
    } else await db.templates.add({ id: s.uid, userId: U, createdAt: ts, updatedAt: ts, name: nome, type: tipo, items, ...(s.focus ? { focus: s.focus } : {}), ...settimane })
  }

  for (const x of sciolte) if (esercizi.has(x.id)) nuove.set(x.id, [...x.righe, ...(nuove.get(x.id) ?? [])])

  for (const e of esercizi.values()) {
    const ora = righe(e.settings), sue = ora.filter((r) => RIGA.test(r.trim())), dopo = nuove.get(e.id) ?? []
    if (sue.length === dopo.length && sue.every((r) => dopo.some((x) => n(x) === n(r)))) continue
    const cambiate = dopo.filter((x) => !sue.some((r) => n(r) === n(x)))
    const rec = cambiate.map(recupero).find((x) => x != null)
    await db.exercises.update(e.id, {
      settings: [...ora.filter((r) => !RIGA.test(r.trim())), ...dopo].join('\n'), ...(rec ? { restSec: rec } : {}), updatedAt: ts,
    })
  }

  const eraNelPiano = new Set(prima.map((t) => t.id))
  return { altroCiclo: eraNelPiano.size !== uids.size || [...uids].some((x) => !eraNelPiano.has(x)), foto }
}

/**
 * Uscendo da RS, le sue quattro giornate restano a portata di mano: obiettivi e
 * giornate tipo copiati com'erano, col nome «RS · LOW ON». Sono copie a parte,
 * senza 🦠: si scelgono in Cibo come le tue, ma il piano resta quello di EP.
 */
async function conservaGiornateRs(ts: string, oggi: string): Promise<void> {
  const tipi = await db.dayTypes.where('userId').equals(U).toArray()
  const modelli = await db.dayTemplates.where('userId').equals(U).toArray()
  for (const [i, chiave] of CHIAVI.entries()) {
    const tipo = tipi.find((t) => t.key === chiave)
    if (!tipo) continue
    const id = `tenuta-${chiave}`, name = tipo.name.replace(/^🦠\s*/u, 'RS · ')
    const gia = tipi.find((t) => t.id === id)
    await db.dayTypes.put({
      id, userId: U, createdAt: gia?.createdAt ?? ts, updatedAt: ts, key: id, name, order: 100 + i, manual: true, conservata: true,
      ...(gia ? conVersione(gia, tipo.targets, oggi) : { targets: tipo.targets }),
    })
    const modello = modelli.find((m) => m.name === tipo.name)
    if (modello) {
      await db.dayTemplates.put({
        id, userId: U, createdAt: modelli.find((m) => m.id === id)?.createdAt ?? ts, updatedAt: ts, name, meals: modello.meals, conservata: true,
        ...(modello.modificata ? { modificata: true } : {}),
      })
    }
  }
}

/** Applica il foglio: tutto o niente. Il diario e le sedute fatte non si toccano. */
export async function applicaPianoArrivato(p: PianoArrivato): Promise<void> {
  const oggi = todayLocal(), ts = nowISO()
  if (oggi < p.dal) throw new Error('Questo piano parte più avanti.')
  await ensureHabits()
  let settimanale: number | undefined
  await db.transaction('rw', [db.users, db.dayTypes, db.dayTemplates, db.foods, db.templates, db.exercises, db.habits], async () => {
    const u = await db.users.get(U)
    if (!daApplicare(u, p)) return
    const c = contenuto(p, u)
    if (!c.lista.length) throw new Error('Manca la copia delle schede di RS.')

    // La copia di RS si fa una volta sola, uscendo da RS.
    const adesso = await schedeAdesso(), passi = (await getHabit(STEPS))?.target, mov = movimentoDi(p)
    const tenuto = p.fonte === 'EP' && fonteDi(u) === 'RS'
      ? { il: oggi, piano: { aggiornato: u?.rsPiano?.aggiornato ?? oggi, giornate: pianoDi(u), ...(u?.rsPiano?.pubblicato ? { pubblicato: u.rsPiano.pubblicato } : {}) }, ciclo: cicloValido(u?.rsCiclo), schede: adesso, sciolte: await righeSciolte(adesso), ...(passi ? { passi } : {}),
          ...(u ? { obiettivo: { cicloSedute: u.cicloSedute, cicloGiorni: u.cicloGiorni, cicloInizio: u.cicloInizio, weeklyTarget: u.weeklyTarget } } : {}) }
      : null

    if (tenuto) await conservaGiornateRs(ts, oggi)

    const inUso = pianoDi(u)
    const cambia = (await confrontaPiano(c.giornate)).some((g) => g.cambiata)
      || c.giornate.some((g) => JSON.stringify(g.acquaSale ?? null) !== JSON.stringify(inUso.find((x) => x.key === g.key)?.acquaSale ?? null))
    if (cambia) await applicaPiano(c.giornate, p.fonte === 'RS' ? u?.pianoRsTenuto?.piano?.pubblicato : null, oggi)
    const pasti = p.fonte === 'EP' ? p.dieta?.pasti : undefined
    if (pasti) await scriviPasti(pasti, c.giornate, p.n, ts)
    const doppioni = p.fonte === 'EP' ? p.doppioni : undefined
    if (doppioni) await scriviDoppioni(doppioni, nelFoglio(p), ts)
    if (p.fonte === 'RS') await rimettiPastiRs(c.giornate, ts)
    const { altroCiclo, foto } = await scriviSchede(c.lista, ts, p.fonte === 'RS' ? u?.pianoRsTenuto?.sciolte : [])

    // L'obiettivo passi segue il piano; tornando a RS torna quello di prima.
    const nuoviPassi = mov?.passi ?? (p.fonte === 'RS' ? u?.pianoRsTenuto?.passi : undefined)
    if (nuoviPassi) await setHabitTarget(STEPS, nuoviPassi)

    // Cosi' anche le sedute per ciclo: la costanza si misura sul piano che stai seguendo.
    const s = p.schede
    const { weeklyTarget, ...ciclo } = s
      ? { cicloSedute: s.lista.length, cicloGiorni: s.giorni, cicloInizio: s.settimane?.dal ?? oggi, weeklyTarget: Math.max(1, Math.round((s.lista.length / s.giorni) * 7)) }
      : u?.pianoRsTenuto?.obiettivo ?? { weeklyTarget: undefined }
    settimanale = weeklyTarget

    const passo = { fonte: p.fonte, n: p.n, dal: oggi, ...(p.schede?.nome ? { ciclo: p.schede.nome } : {}), ...(p.nota ? { nota: p.nota } : {}) }
    const cicloDal = altroCiclo ? oggi : u?.pianoFonte?.cicloDal
    const storia = u?.pianoFonte?.storia ?? []
    await db.users.update(U, {
      ...(c.ciclo ? { rsCiclo: cicloValido(c.ciclo) } : {}),
      ...ciclo,
      ...(tenuto ? { pianoRsTenuto: tenuto } : {}),
      // L'aderenza delle sedute da oggi si conta su queste schede; prima, su quelle di allora.
      rsSeduteStorico: [...(u?.rsSeduteStorico ?? []).filter((x) => x.dal !== oggi), { dal: oggi, sedute: foto }].sort((a, b) => a.dal.localeCompare(b.dal)),
      pianoFonte: {
        fonte: p.fonte, n: p.n, dal: oggi, applicato: ts,
        ...(p.schede ? { ciclo: p.schede.nome, giorni: p.schede.giorni, ...(p.schede.settimane ? { settimane: p.schede.settimane } : {}) } : {}),
        ...(cicloDal ? { cicloDal } : {}),
        ...(mov ? { movimento: mov } : {}),
        ...(pasti ? { pasti: p.n } : {}),
        ...(doppioni ? { doppioni: p.n } : {}),
        storia: storia.some((x) => x.n === p.n && x.fonte === p.fonte) ? storia : [...storia, passo],
      },
      updatedAt: ts,
    })
  })
  // Passa da qui e non dalla transazione: il cambio va scritto anche nello storico degli obiettivi.
  if (settimanale) await updateUser({ weeklyTarget: settimanale })
  try { localStorage.setItem(DA_DIRE, JSON.stringify({ fonte: p.fonte, n: p.n, applicato: ts })) } catch { /* storage pieno */ }
  window.dispatchEvent(new Event(EVENTO_PIANO))
  void mandaEsito().catch(() => { /* riparte alla prossima apertura */ })
}
