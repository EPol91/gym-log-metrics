// La tabella degli integratori: il portapillole scritto nel Cockpit.
//
// La scrive il Cockpit e la manda al Worker; qui si legge e basta, uno
// scomparto per voce, coi posti suoi (mai riordinarli: e' il portapillole vero).
// Nome, dose e momento sono i suoi: l'app non aggiunge e non corregge niente.
// L'ultima letta resta nel telefono, cosi' c'e' anche senza rete.

import { WORKER, deviceId } from './whoop'
import { collegato } from './autogestione'

export interface Integratore {
  /** il numero dello scomparto, da 1, riga per riga */
  n: number
  nome: string
  dose: string
  /** «Colazione», «Pranzo + Cena»…: due momenti uniti da « + » = due volte al giorno */
  momento: string
  /** true col pasto, false lontano dai pasti, null non conta */
  pasto: boolean | null
}

export interface TabellaIntegratori {
  /** la versione: l'ora in cui e' stata salvata nel Cockpit */
  ver: string
  /** quando e' arrivata al Worker, e da quale sede */
  at: string
  da: string
  cfg: { cols: number; rows: number; w: number; h: number; etOn: boolean; etC: string[]; etR: string[] }
  celle: Integratore[]
}

const CHIAVE = 'autog-integratori'
const LETTO = 'autog-integratori-letto'
/** Cambia di rado: una lettura ogni mezz'ora basta e avanza. */
const OGNI_MS = 30 * 60 * 1000

export function integratoriSalvati(): TabellaIntegratori | null {
  try { const v = localStorage.getItem(CHIAVE); return v ? JSON.parse(v) as TabellaIntegratori : null } catch { return null }
}

/** Chiede la tabella al Worker; se non arriva resta quella che c'era. */
export async function aggiornaIntegratori(forza = false): Promise<void> {
  if (!collegato()) return
  try {
    const ultima = Number(localStorage.getItem(LETTO) || 0)
    if (!forza && Date.now() - ultima < OGNI_MS) return
    const r = await fetch(`${WORKER}/autogestione/integratori`, { headers: { 'x-device': deviceId() } })
    localStorage.setItem(LETTO, String(Date.now()))
    if (!r.ok) return
    const t = await r.json() as TabellaIntegratori
    if (!t.ver || !t.at || !t.cfg || !Array.isArray(t.celle)) return
    // Cloudflare puo' ridare per un minuto quella di prima: non si torna indietro.
    const prima = integratoriSalvati()
    if (prima && t.at <= prima.at) return
    localStorage.setItem(CHIAVE, JSON.stringify(t))
    window.dispatchEvent(new Event('autog-integratori'))
  } catch { /* senza rete resta l'ultima letta */ }
}
