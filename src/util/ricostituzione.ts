// Lab › Ricostituzione: i conti per sciogliere un flacone e tirare la dose.
//
// Tutto in tacche della siringa da insulina U-100: 100 tacche = 1 ml. Le dosi
// sono sempre le tue: qui ci sono solo i nomi delle molecole, l'unita' in cui si
// contano e i formati di flacone che si trovano (mockup approvato il 28.12.2026).

export type UnitaFlacone = 'mg' | 'UI'
export type UnitaDose = 'mg' | 'mcg' | 'UI'
export type Siringa = 30 | 50 | 100

export interface Molecola { nome: string; unita: UnitaFlacone; formati: number[] }
export interface GruppoMolecole { nome: string; molecole: Molecola[] }

const m = (nome: string, unita: UnitaFlacone, ...formati: number[]): Molecola => ({ nome, unita, formati })

/** L'elenco deciso con Emanuel il 28.12.2026 (SS-31 aggiunto da lui). */
export const MOLECOLE: GruppoMolecole[] = [
  { nome: 'Ormoni', molecole: [m('GH / somatropina', 'UI', 10, 12, 15, 36), m('hCG', 'UI', 2000, 5000, 10000), m('HMG / menotropina', 'UI', 75, 150)] },
  { nome: 'Recupero e tessuti', molecole: [m('BPC-157', 'mg', 5, 10), m('TB-500 (timosina β4)', 'mg', 5, 10), m('GHK-Cu', 'mg', 50, 100)] },
  { nome: 'Secretagoghi del GH', molecole: [m('Ipamorelin', 'mg', 2, 5), m('CJC-1295', 'mg', 2, 5), m('Tesamorelina', 'mg', 2, 5), m('Sermorelina', 'mg', 2, 5), m('GHRP-2', 'mg', 5), m('GHRP-6', 'mg', 5), m('Hexarelin', 'mg', 2, 5), m('IGF-1 LR3', 'mg', 0.1, 1)] },
  { nome: 'Metabolici', molecole: [m('Semaglutide', 'mg', 2, 5), m('Tirzepatide', 'mg', 5, 10, 15), m('Retatrutide', 'mg', 5, 10), m('AOD-9604', 'mg', 2, 5)] },
  { nome: 'Mitocondri', molecole: [m('SS-31 (elamipretide)', 'mg', 10, 50), m('MOTS-c', 'mg', 10), m('NAD+', 'mg', 500)] },
  { nome: 'Asse ormonale', molecole: [m('Kisspeptina-10', 'mg', 5), m('Gonadorelina', 'mg', 2)] },
  { nome: 'Altri', molecole: [m('PT-141', 'mg', 10), m('Melanotan II', 'mg', 10), m('Epitalon', 'mg', 10, 50), m('Selank', 'mg', 5), m('Semax', 'mg', 5), m('DSIP', 'mg', 5), m('Timosina α1', 'mg', 5)] },
]

export const molecola = (nome: string): Molecola | undefined =>
  MOLECOLE.flatMap((g) => g.molecole).find((x) => x.nome === nome)

/** mg e mcg si convertono fra loro; le UI stanno per conto loro. */
export const compatibili = (f: UnitaFlacone, d: UnitaDose) => (f === 'UI') === (d === 'UI')
/** Nella stessa unita' del flacone: mg (anche se scritta in mcg) o UI. */
export const inBase = (v: number, u: UnitaDose | UnitaFlacone) => (u === 'mcg' ? v / 1000 : v)

/** Quante tacche per la dose, con quella quantita' sciolta in quell'acqua. */
export function tacche(q: number, uq: UnitaFlacone, acquaMl: number, dose: number, ud: UnitaDose): number {
  const qb = inBase(q, uq), db = inBase(dose, ud)
  if (!(qb > 0) || !(acquaMl > 0) || !(db > 0) || !compatibili(uq, ud)) return NaN
  return (100 * acquaMl * db) / qb
}

/** Quanti shot ci sono nel flacone. */
export const shotNelFlacone = (q: number, uq: UnitaFlacone, dose: number, ud: UnitaDose) => inBase(q, uq) / inBase(dose, ud)

export interface OpzioneAcqua { ml: number; tacche: number; punti: number }

const vicino = (x: number, passo: number) => Math.abs(x / passo - Math.round(x / passo)) < 1e-6

/**
 * L'acqua consigliata: a mezzi ml da 0,5 a 3, quella per cui la tua dose cade
 * su un numero di tacche tondo e leggibile (meglio fra 10 e 20, meglio da 1 ml in
 * su). Fuori quelle che non ci stanno nella siringa o sono sotto le 2 tacche.
 */
export function opzioniAcqua(q: number, uq: UnitaFlacone, dose: number, ud: UnitaDose, siringa: Siringa): { opzioni: OpzioneAcqua[]; migliore: OpzioneAcqua | null } {
  const opzioni: OpzioneAcqua[] = []
  for (let i = 1; i <= 6; i++) {
    const ml = i / 2, t = tacche(q, uq, ml, dose, ud)
    if (!Number.isFinite(t) || t < 2 || t > siringa) continue
    let punti = (vicino(t, 1) ? 1 : 0) + (vicino(t, 5) ? 1 : 0) + (vicino(t, 10) ? 1 : 0)
    if (t < 5 || t > siringa * 0.8) punti -= 2
    else if (t >= 10 && t <= 20) punti += 1
    if (ml < 1) punti -= 1
    opzioni.push({ ml, tacche: t, punti })
  }
  const migliore = [...opzioni].sort((a, b) => b.punti - a.punti || Math.abs(a.tacche - 15) - Math.abs(b.tacche - 15))[0] ?? null
  return { opzioni, migliore }
}

export const nomeSiringa = (s: Siringa) => (s === 100 ? '1 ml' : `0,${s / 10} ml`)

/** Numeri all'italiana, senza zeri inutili. */
export const num = (v: number, dec = 2) => String(Math.round(v * 10 ** dec) / 10 ** dec).replace('.', ',')
export const leggi = (s: string) => Number(s.replace(',', '.').trim())
