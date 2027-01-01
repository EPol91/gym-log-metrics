// Una pagina privata dentro l'app: si vede solo dopo l'impronta o il codice del
// telefono. Si richiude uscendo dall'app o cambiando pagina.
// Nasconde a chi ha in mano il telefono; non cifra i dati (il backup resta leggibile).

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { nascondiAnteprima, sblocca, statoLucchetto, type Esito } from '../util/lucchetto'

const messaggio = (e: Esito | null): string | null =>
  !e || e.ok || e.motivo === 'annullato' ? null
    : e.motivo === 'senza-blocco' ? 'Sul telefono non c’è un blocco schermo. Imposta impronta o codice nelle impostazioni di Android, poi riprova.'
      : `Lo sblocco non è riuscito${e.testo ? `: ${e.testo}` : ''}. Riprova.`

export function Lucchetto({ titolo, children }: { titolo: string; children: ReactNode }) {
  const [stato] = useState(statoLucchetto)
  const [aperta, setAperta] = useState(false)
  // Dopo il primo sblocco la pagina resta montata ma nascosta: se lo schermo si
  // spegne a meta', al rientro ritrovi i numeri che stavi guardando.
  const [vista, setVista] = useState(false)
  const [esito, setEsito] = useState<Esito | null>(null)
  const inCorso = useRef(false)
  const eraAperta = useRef(false)
  const chiusaUscendo = useRef(false)
  const montata = useRef(false)

  const chiedi = useCallback(async () => {
    if (inCorso.current) return
    inCorso.current = true
    const e = await sblocca(titolo)
    inCorso.current = false
    if (!montata.current) return
    setEsito(e)
    if (e.ok) { setVista(true); setAperta(true); eraAperta.current = true }
  }, [titolo])

  useEffect(() => {
    if (stato !== 'pronto') return
    montata.current = true
    nascondiAnteprima(true)
    void chiedi()
    const cambia = () => {
      if (document.visibilityState === 'hidden') {
        // Subito, senza aspettare: Android congela la pagina appena esci.
        if (eraAperta.current) chiusaUscendo.current = true
        eraAperta.current = false
        flushSync(() => setAperta(false))
      } else if (chiusaUscendo.current) {
        // Al rientro si richiede da sola una volta; se annulli resta il tasto.
        // Solo se l'ha chiusa l'uscita: anche la schermata del codice puo'
        // coprire l'app, e li' non va chiesto una seconda volta.
        chiusaUscendo.current = false
        void chiedi()
      }
    }
    document.addEventListener('visibilitychange', cambia)
    return () => { montata.current = false; nascondiAnteprima(false); document.removeEventListener('visibilitychange', cambia) }
  }, [stato, chiedi])

  if (stato === 'vecchia') return <>{children}</>

  const avviso = messaggio(esito)
  return (
    <>
      {vista && <div style={{ display: aperta ? undefined : 'none' }}>{children}</div>}
      {!aperta && (
        <div className="card lucchetto">
          <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.3a4 4 0 0 1 8 0v3.2" /><path d="M12 14.5v2.2" />
          </svg>
          <b>{titolo} è chiusa</b>
          {stato === 'browser'
            ? <p>Si apre solo dall’app sul telefono, con l’impronta.</p>
            : <>
                {avviso && <p className="male">{avviso}</p>}
                <button className="primary" onClick={() => void chiedi()}>Sblocca</button>
              </>}
        </div>
      )}
    </>
  )
}
