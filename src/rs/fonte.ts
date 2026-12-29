// Chi comanda il piano: RS (il coach) o EP (tu).
//
// La fonte la decide l'interruttore nel Cockpit; qui cambia solo quando sul
// telefono tocchi «Applica» (vedi pianoEp.ts). Il 🦠 dentro i nomi resta il
// segno interno di «giornata o scheda del piano», chiunque lo comandi: quello
// che si legge a schermo passa da `<Nome>` (ui/SegnoPiano), che con EP al posto
// del 🦠 disegna l'enneagramma, o da `segno()` dove ci va solo testo.

import type { User, WorkoutTemplate } from '../db/schema'

export type Fonte = 'RS' | 'EP'

export const fonteDi = (u?: User | null): Fonte => u?.pianoFonte?.fonte ?? 'RS'

/** Chi comandava quel giorno: le sedute fatte col coach restano sue. */
export function fonteAl(u: User | null | undefined, data: string): Fonte {
  let f: Fonte = 'RS'
  for (const x of u?.pianoFonte?.storia ?? []) if (x.dal <= data) f = x.fonte
  return f
}

/** Una scheda del piano in uso; quelle di un ciclo conservato no. */
export const schedaInPiano = (t: WorkoutTemplate): boolean => /^🦠/.test(t.name.trimStart()) && !t.fuoriPiano

/**
 * Una scheda di RS tenuta da parte da quando comandi tu. Resta sua: col virus,
 * in rosso (classe `di-rs`) e con le prescrizioni di allora, non con quelle del
 * piano nuovo che adesso stanno nelle note degli esercizi.
 */
export const schedaDiRs = (u: User | null | undefined, t: WorkoutTemplate | null | undefined): boolean =>
  !!t?.fuoriPiano && !!u?.pianoRsTenuto?.schede.some((s) => s.uid === t.id)

/** La riga 🦠 di un esercizio in una scheda messa da parte; null se la scheda non ce l'ha. */
export function rigaTenuta(t: WorkoutTemplate, exerciseId: string): string | null {
  const sr = t.prescrizioni?.[exerciseId], codice = pezziScheda(t.name)?.codice
  return sr && codice ? `🦠 ${codice} · ${sr}` : null
}

/**
 * Le TUE serie si leggono coi numeri: «@A|B|C|D · 5 · rec 180″» diventa «4×5 · rec 180″»,
 * e se le serie sono diverse fra loro «2 serie · 6-9 top set / 9-12 back-off». Solo a
 * schermo: nei dati resta la forma con le lettere, che e' quella che telefono, Cockpit e
 * check-in sanno rileggere. Le prescrizioni di RS restano scritte come le scrive lui.
 */
export const conNumeri = (riga: string): string =>
  riga.replace(/@([A-Z](?:\|[A-Z])*)( · (?=\d)(?![^·]*(?:\/|\bkg\b)))?/, (_, l: string, rip?: string) => `${l.split('|').length}${rip ? '×' : ' serie'}`)

/** «🦠 D4 · UPPER B» → D4 e UPPER B. */
export function pezziScheda(nome: string): { codice: string; nome: string } | null {
  const m = nome.trim().match(/^🦠\s*(D\d+)\s*·\s*(.+)$/)
  return m ? { codice: m[1], nome: m[2] } : null
}

/** «PULL A» diventa «Pull A», «ARMS + BACK C» «Arms + Back C». */
export const comeTitolo = (nome: string): string =>
  nome.split(' ').map((p) => (p.length > 1 ? p[0] + p.slice(1).toLowerCase() : p)).join(' ')

/** Lo segna App a ogni disegno: cosi' il colore e i testi seguono la fonte ovunque. */
export function segnaFonte(f: Fonte) {
  if (document.documentElement.dataset.piano !== f) document.documentElement.dataset.piano = f
}
export const conEp = (): boolean => typeof document !== 'undefined' && document.documentElement.dataset.piano === 'EP'
/**
 * Le giornate del piano quando comandi tu: ON, OFF e un HIGH solo. Nei dati e
 * nel viaggio verso il Cockpit restano le quattro di sempre («🦠 LOW ON» …).
 */
export const giornataMia = (testo: string): string =>
  testo.replace(/(🦠\s*)LOW (ON|OFF)\b/gu, '$1$2').replace(/(🦠\s*)HIGH (?:ON|OFF)\b/gu, '$1HIGH')
/** Un nome o una riga del piano in solo testo (tendine, messaggi): con EP senza 🦠. */
export const segno = (testo: string): string => (conEp() ? giornataMia(testo).replace(/🦠\s*/g, '') : testo)
/** Il nome della giornata senza il segno, con RS e con EP. */
export const nomeGiornata = (nome: string): string => (conEp() ? giornataMia(nome) : nome).replace(/^🦠\s*/u, '')
/** HIGH con la seduta e HIGH di riposo hanno gli stessi numeri: con EP se ne vede uno. */
const DOPPIONE = '🦠 HIGH OFF'
/**
 * Le giornate e gli obiettivi di RS tenuti da parte si vedono solo mentre comandi
 * tu: con RS sarebbero il doppione di quelli in uso.
 */
export const siVede = (x: { conservata?: boolean; name?: string }): boolean => (conEp() ? x.name !== DOPPIONE : !x.conservata)
/** «riga del piano del coach» o «riga del tuo piano». */
export const delPiano = (): string => (conEp() ? 'del tuo piano' : 'del piano del coach')
