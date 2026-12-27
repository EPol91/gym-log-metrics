// Il registro delle letture dei passi.
//
// Quando i passi di ieri restano fermi le cause possibili sono due — il WHOOP
// non li ha ancora scritti in Health Connect, oppure la lettura e' fallita — e
// dalla schermata sembravano identiche. Qui resta scritto cosa ha trovato ogni
// lettura e a che ora: la volta dopo si guarda, non si indovina.
//
// Sta solo su questo telefono e si puo' perdere senza danni.

const CHIAVE = 'etp:passi-registro'
const EVENTO = 'passi-registro'
const MASSIMO = 40

export interface LetturaPassi {
  /** prima lettura con questo risultato */
  dalle: string
  /** ultima lettura identica: le ripetizioni non riempiono il registro */
  alle: string
  volte: number
  /** la giornata chiusa che si stava aspettando */
  ieri: string
  /** null = il WHOOP non aveva scritto quella giornata */
  whoop: number | null
  /** il conteggio piu' alto fra le altre app; null = nessuna */
  telefono: number | null
  /** i record non si leggevano e si e' usato il totale di Health Connect */
  ripiego?: boolean
  errore?: string
}

export function registroPassi(): LetturaPassi[] {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch { return [] }
}

/** Aggiunge una lettura; se e' uguale all'ultima, ne allunga solo l'orario. */
export function annotaLettura(l: Omit<LetturaPassi, 'dalle' | 'alle' | 'volte'>, adesso = new Date().toISOString()): void {
  try {
    const r = registroPassi()
    const u = r[0]
    const uguale = u && u.ieri === l.ieri && u.whoop === l.whoop && u.telefono === l.telefono
      && !!u.ripiego === !!l.ripiego && (u.errore ?? '') === (l.errore ?? '')
    const nuovo = uguale
      ? [{ ...u, alle: adesso, volte: u.volte + 1 }, ...r.slice(1)]
      : [{ ...l, dalle: adesso, alle: adesso, volte: 1 }, ...r]
    localStorage.setItem(CHIAVE, JSON.stringify(nuovo.slice(0, MASSIMO)))
    window.dispatchEvent(new Event(EVENTO))
  } catch { /* il registro non deve mai fermare la lettura dei passi */ }
}

export function ascoltaRegistro(cb: () => void): () => void {
  window.addEventListener(EVENTO, cb)
  return () => window.removeEventListener(EVENTO, cb)
}

const due = (n: number) => String(n).padStart(2, '0')
const ora = (iso: string) => { const d = new Date(iso); return `${due(d.getHours())}:${due(d.getMinutes())}` }
const giorno = (iso: string) => { const d = new Date(iso); return `${due(d.getDate())}.${due(d.getMonth() + 1)}` }
const num = (n: number) => n.toLocaleString('it-IT', { useGrouping: 'always' } as Intl.NumberFormatOptions)

/** «27.12 09:10 – 11:20 · 12 letture» */
export function quandoLettura(l: LetturaPassi): string {
  if (l.volte < 2) return `${giorno(l.dalle)} ${ora(l.dalle)}`
  const fine = giorno(l.alle) === giorno(l.dalle) ? ora(l.alle) : `${giorno(l.alle)} ${ora(l.alle)}`
  const inizio = `${giorno(l.dalle)} ${ora(l.dalle)}`
  if (fine === ora(l.dalle)) return `${inizio} · ${l.volte} letture`
  return `${inizio} – ${fine} · ${l.volte} letture`
}

/** «Passi del 26.12: WHOOP non arrivato · telefono 6.900» */
export function cosaLettura(l: LetturaPassi): string {
  if (l.errore && l.whoop == null && l.telefono == null && !l.ripiego) return `Lettura non riuscita: ${l.errore}`
  const g = `${l.ieri.slice(8, 10)}.${l.ieri.slice(5, 7)}`
  // Col totale unico non si sa chi ha contato: dire «WHOOP non arrivato» sarebbe inventare.
  if (l.ripiego) return `Passi del ${g}: solo il totale unico, senza sapere chi ha contato${l.errore ? ` (${l.errore})` : ''}`
  return `Passi del ${g}: WHOOP ${l.whoop == null ? 'non arrivato' : num(l.whoop)} · ${l.telefono == null ? 'telefono niente' : `telefono ${num(l.telefono)}`}`
}

/**
 * L'avviso da mostrare sotto i passi, o null.
 *
 * Vale solo la lettura piu' recente e solo se parlava di ieri: una di due
 * giorni fa non dice niente su adesso. `usaWhoop` evita di aspettare la fascia
 * a chi non ce l'ha.
 */
export function avvisoPassi(u: LetturaPassi | undefined, ieri: string, usaWhoop: boolean): string | null {
  if (!u || u.ieri !== ieri) return null
  const h = ora(u.alle)
  if (u.ripiego) return `Alle ${h} Health Connect non ha dato il dettaglio per app: il numero di ieri può non essere quello del WHOOP.`
  if (u.errore) return `Lettura dei passi non riuscita alle ${h}: ${u.errore}`
  if (!usaWhoop || u.whoop != null) return null
  return `WHOOP non ha ancora mandato i passi di ieri (letto alle ${h}). ${u.telefono != null ? 'Per ora vale il conteggio del telefono. ' : ''}Apri WHOOP e lascialo sincronizzare, poi premi ↻.`
}
