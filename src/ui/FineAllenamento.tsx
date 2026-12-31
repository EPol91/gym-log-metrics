import { useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { useIndietroSe } from './useBloccoScroll'

/** Gli esercizi con almeno una serie vera, sul totale della seduta. */
async function conta(sessionId: string): Promise<{ fatti: number; tot: number }> {
  const entries = await db.exerciseEntries.where({ sessionId }).toArray()
  const serie = await db.sets.where('entryId').anyOf(entries.map((e) => e.id)).toArray()
  const con = new Set(serie.filter((s) => !s.isWarmup).map((s) => s.entryId))
  return { fatti: con.size, tot: entries.length }
}

/**
 * Chiude la seduta. Non e' oro: era uguale a «Registra serie» e si premeva per
 * sbaglio, chiudendo tutto al primo tocco. Ora si distingue e chiede conferma,
 * con l'oro sulla scelta che non chiude niente.
 */
export function FineAllenamento({ sessionId, onFine, className = '', style }: {
  sessionId: string; onFine: () => void; className?: string; style?: CSSProperties
}) {
  const [aperta, setAperta] = useState(false)
  useIndietroSe(aperta, () => setAperta(false))
  const conto = useLiveQuery(async () => (aperta ? conta(sessionId) : undefined), [aperta, sessionId])

  return (
    <>
      <button className={`fine-seduta ${className}`} style={style} onClick={() => setAperta(true)}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
          <path d="M4 22V3M4 4h16v11H4" />
          <path d="M4 4h4v3.7H4zM12 4h4v3.7h-4zM8 7.7h4v3.7H8zM16 7.7h4v3.7h-4zM4 11.4h4V15H4zM12 11.4h4V15h-4z" fill="currentColor" stroke="none" />
        </svg>
        Fine allenamento
      </button>
      {aperta && createPortal(
        <div role="dialog" aria-label="Chiudere la seduta?" onClick={() => setAperta(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 1150, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="card" style={{ width: 'min(420px, calc(100% - 24px))', margin: 0, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 19, margin: '4px 0 2px' }}>Chiudere la seduta?</h2>
            <p className="muted small" style={{ margin: 0 }}>
              {!conto ? '\u00a0' : conto.tot ? `${conto.fatti} ${conto.fatti === 1 ? 'esercizio' : 'esercizi'} su ${conto.tot} ${conto.fatti === 1 ? 'fatto' : 'fatti'}.` : 'Quello che hai fatto resta salvato.'}
            </p>
            <div className="row" style={{ marginTop: 14 }}>
              <button className="pieno-rosso" style={{ flex: '1 1 0' }} onClick={() => { setAperta(false); onFine() }}>Sì, chiudi</button>
              <button className="primary" style={{ flex: '1 1 0' }} onClick={() => setAperta(false)}>Resto in seduta</button>
            </div>
          </div>
        </div>, document.body)}
    </>
  )
}
