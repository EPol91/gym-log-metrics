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
/** Un nome o una riga del piano in solo testo (tendine, messaggi): con EP senza 🦠. */
export const segno = (testo: string): string => (conEp() ? testo.replace(/🦠\s*/g, '') : testo)
/**
 * Le giornate e gli obiettivi di RS tenuti da parte si vedono solo mentre comandi
 * tu: con RS sarebbero il doppione di quelli in uso.
 */
export const siVede = (x: { conservata?: boolean }): boolean => !x.conservata || conEp()
/** «riga del piano del coach» o «riga del tuo piano». */
export const delPiano = (): string => (conEp() ? 'del tuo piano' : 'del piano del coach')
