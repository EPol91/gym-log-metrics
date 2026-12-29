import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import { useIndietroSe } from './useBloccoScroll'
import { lunediDi, todayLocal } from '../util/date'
import { riepilogoSettimana, settimanaIso, type Carta } from '../scores/riepilogoSettimana'

const Riepilogo3D = lazy(() => import('./3d/Riepilogo3D').catch(() => ({
  default: ({ onChiudi }: { onChiudi: () => void }) => (
    <div onClick={onChiudi} style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--muted)', fontSize: 13 }}>
      Il 3D non si e' caricato. Tocca per chiudere.
    </div>
  ),
})))

/**
 * La domenica, in Oggi: una riga sottile che apre il riepilogo della
 * settimana a carte (a tutto schermo, come le storie). Gli altri giorni non
 * c'e'. Le carte si calcolano solo quando la apri.
 */
export function RiepilogoDomenica() {
  const oggi = todayLocal()
  const prova = import.meta.env.DEV && location.search.includes('riepilogo')
  const [carte, setCarte] = useState<Carta[] | null>(null)
  const [carico, setCarico] = useState(false)
  useIndietroSe(!!carte, () => setCarte(null))
  if (new Date(oggi + 'T00:00:00').getDay() !== 0 && !prova) return null

  const apri = async () => {
    if (carico) return
    setCarico(true)
    try { setCarte(await riepilogoSettimana(oggi)) } finally { setCarico(false) }
  }

  return (
    <>
      <button onClick={apri} className="card"
        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', margin: 0, padding: '8px 12px', borderColor: '#4a3e18', textAlign: 'left', color: 'inherit' }}>
        <span style={{ width: 26, height: 26, borderRadius: 13, background: 'var(--gold-bg)', color: 'var(--gold)', display: 'grid', placeItems: 'center', fontSize: 11, flex: 'none' }}>▶</span>
        <span style={{ minWidth: 0, flex: 1 }}>
          <b style={{ fontSize: 14 }}>Settimana {settimanaIso(lunediDi(oggi))} · riepilogo</b>
          <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>peso · dieta · allenamento · sonno</span>
        </span>
        <span style={{ color: 'var(--gold)', fontSize: 12, flex: 'none' }}>{carico ? '…' : 'Guarda'}</span>
      </button>
      {carte && createPortal(
        <div style={{ position: 'fixed', left: 0, right: 0, top: 'var(--vvtop, 0px)', height: 'var(--vvh, 100dvh)', zIndex: 1000, background: '#0a0a09' }}>
          <Suspense fallback={null}>
            <Riepilogo3D carte={carte} onChiudi={() => setCarte(null)} />
          </Suspense>
        </div>,
        document.body,
      )}
    </>
  )
}
