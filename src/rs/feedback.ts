// 🦠RS — ogni quanto il coach vuole il feedback.
//
// Fino al 06.12.2026 ogni domenica; da li' in poi una domenica ogni due (20.12,
// 03.01, …). Se RS cambia di nuovo il giro si cambia QUI e nel check-in del
// Cockpit, che ha la stessa data: Autogestione/script/checkin.mjs.

import { daysBetween, shiftDate } from '../util/date'
import { viaggioDi } from '../util/viaggi'

/** L'ultima domenica del giro settimanale, e la prima di quello a due settimane. */
export const FEEDBACK_DAL = '2026-12-06'
/** Giorni fra un feedback e l'altro, da FEEDBACK_DAL in poi. */
export const FEEDBACK_OGNI = 14

/**
 * Con EP il check non ha una domenica fissa: foto e misure le fai quando decidi
 * tu, almeno due settimane dopo l'ultimo. Lo stesso minimo sta in
 * Autogestione/script/foto.mjs.
 */
export const CHECK_MINIMO = 14

const giornoDellaSettimana = (iso: string) => new Date(iso + 'T12:00:00').getDay()

/** Vero se quella domenica e' nel giro dei feedback, viaggi o no: serve a raggruppare le settimane del check. */
export function nelGiro(data: string): boolean {
  if (giornoDellaSettimana(data) !== 0) return false
  const d = daysBetween(FEEDBACK_DAL, data)
  return d <= 0 || d % FEEDBACK_OGNI === 0
}

/** Vero se quel giorno toccano foto e circonferenze. In viaggio no: si va alla domenica dopo del giro. */
export const eFeedback = (data: string): boolean => nelGiro(data) && !viaggioDi(data)

/** La prima domenica di feedback da `data` in poi (compresa). */
export function prossimoFeedback(data: string): string {
  let d = shiftDate(data, (7 - giornoDellaSettimana(data)) % 7)
  while (!eFeedback(d)) d = shiftDate(d, 7)
  return d
}
