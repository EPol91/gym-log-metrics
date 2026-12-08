import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { montaScena } from './base'
import { DUR, montaCarte } from './carte'
import type { Carta } from '../../scores/riepilogoSettimana'

/**
 * Il riepilogo della domenica (scena 7b del mockup): la settimana a carte,
 * come le storie. Ogni carta entra girando, resta 4,2 secondi, poi passa la
 * mano. Tocco a destra = avanti, a sinistra = indietro. In fondo la spunta
 * e le scintille. Tutti i numeri sono i tuoi, nessun esempio.
 */
export default function Riepilogo3D({ carte, onChiudi }: { carte: Carta[]; onChiudi: () => void }) {
  const el = useRef<HTMLDivElement>(null)
  const barre = useRef<(HTMLElement | null)[]>([])
  const ponte = useRef<{ vai: (n: number) => void; S: { i: number; tI: number; gioca: boolean }; ora: () => number } | null>(null)
  const [gioca, setGioca] = useState(true)
  const [guasto, setGuasto] = useState(false)

  useEffect(() => {
    const box = el.current
    if (!box) return
    let s: ReturnType<typeof montaScena>
    try { s = montaScena(box, { cam: [0, 0.1, 5.4], target: [0, 0.1, 0], fov: 36 }) } catch { setGuasto(true); return }
    const m = montaCarte(s, carte, () => barre.current)
    ponte.current = { vai: m.vai, S: m.S, ora: s.ora }
    return () => { ponte.current = null; s.smonta() }
  }, [carte])

  const pausa = () => {
    const p = ponte.current; if (!p) return
    p.S.gioca = !p.S.gioca
    // Si riparte da dove era arrivata la barra.
    if (p.S.gioca) p.S.tI = p.ora() - (parseFloat(barre.current[p.S.i]?.style.width ?? '0') || 0) / 100 * DUR
    setGioca(p.S.gioca)
  }
  const daCapo = () => { const p = ponte.current; if (!p) return; p.S.gioca = true; setGioca(true); p.vai(0) }

  const chip: CSSProperties = { background: '#0d0c0acc', backdropFilter: 'blur(6px)' }
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#0a0a09' }}>
      <div ref={el} style={{ position: 'absolute', inset: 0 }} />
      {guasto && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--muted)', fontSize: 13 }}>Il telefono non mostra il 3D.</div>}
      <div style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 10px)', left: 12, right: 12, display: 'flex', gap: 4, zIndex: 3 }}>
        {carte.map((_, j) => (
          <i key={j} style={{ flex: 1, height: 3, borderRadius: 2, background: '#ffffff26', overflow: 'hidden', display: 'block' }}>
            <b ref={(b) => { barre.current[j] = b }} style={{ display: 'block', height: '100%', width: 0, background: 'var(--gold)' }} />
          </i>
        ))}
      </div>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', zIndex: 2 }}>
        <div style={{ flex: 1 }} onClick={() => ponte.current?.vai(ponte.current.S.i - 1)} />
        <div style={{ flex: 2 }} onClick={() => ponte.current?.vai(ponte.current.S.i + 1)} />
      </div>
      <button onClick={onChiudi} aria-label="Chiudi"
        style={{ position: 'absolute', top: 'calc(env(safe-area-inset-top) + 22px)', right: 10, zIndex: 4, width: 36, height: 36, borderRadius: 18, border: 'none', background: '#0d0c0a99', color: '#f3f1ec', fontSize: 18, lineHeight: '36px', padding: 0 }}>✕</button>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 'calc(env(safe-area-inset-bottom) + 14px)', display: 'flex', justifyContent: 'center', gap: 8, zIndex: 4 }}>
        <button className={gioca ? 'chip on' : 'chip'} style={chip} onClick={pausa}>{gioca ? '❚❚ Pausa' : '▶ Avanti'}</button>
        <button className="chip" style={chip} onClick={daCapo}>↺ Da capo</button>
      </div>
    </div>
  )
}
