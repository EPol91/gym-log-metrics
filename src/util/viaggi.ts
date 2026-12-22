// I viaggi: giorni in cui il telefono non chiede pesata, foto e uscita dall'ufficio.
//
// Le date le tiene l'Autogestione sul PC e arrivano qui insieme agli avvisi del
// check-in (vedi db/avvisiRegole.ts): nel codice non ce ne sono. Senza avvisi
// non c'e' nessun viaggio, e l'app fa come sempre.

import { shiftDate } from './date'

export interface Viaggio { nome: string; dal: string; al: string }

const CHIAVE = 'autog-avvisi'
let letto: { testo: string | null; viaggi: Viaggio[] } = { testo: null, viaggi: [] }

export function viaggi(): Viaggio[] {
  let testo: string | null = null
  try { testo = localStorage.getItem(CHIAVE) } catch { /* senza memoria, nessun viaggio */ }
  if (testo !== letto.testo) {
    let v: unknown = null
    try { v = testo ? (JSON.parse(testo) as { viaggi?: unknown }).viaggi : null } catch { /* ignore */ }
    const data = (x: unknown) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)
    letto = { testo, viaggi: Array.isArray(v) ? (v as Viaggio[]).filter((x) => data(x?.dal) && data(x?.al) && x.dal <= x.al) : [] }
  }
  return letto.viaggi
}

/** Il viaggio di quel giorno, partenza e rientro compresi. */
export const viaggioDi = (data: string): Viaggio | null => viaggi().find((v) => v.dal <= data && data <= v.al) ?? null
/** Un viaggio che tocca quei giorni. */
export const viaggioFra = (dal: string, al: string): Viaggio | null => viaggi().find((v) => v.dal <= al && v.al >= dal) ?? null
/** Quel giorno, o il primo dopo il rientro se cade in viaggio. */
export const dopoIlViaggio = (data: string): string => { const v = viaggioDi(data); return v ? shiftDate(v.al, 1) : data }
