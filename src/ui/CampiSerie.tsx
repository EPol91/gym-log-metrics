// I campi della serie che stai per fare: i kg con − e + grandi, le reps come
// striscia di numeri, il RIR in un foglio a parte.
//
// Prima erano tre riquadri uguali, kg · reps · RIR, coi tasti piccoli: il RIR
// non si usa quasi mai e si prendeva un terzo della riga.

import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useBloccoScroll, useIndietro } from './useBloccoScroll'
import { useTrascinaGiu } from './useTrascinaGiu'
import { parseNum } from '../util/validate'

const virgola = (n: number) => String(n).replace('.', ',')

/** Quanto sale o scende il carico a ogni tocco. */
export const PASSO_KG = 2.5

/**
 * Un tasto che, tenuto premuto, corre.
 *
 * Il tocco singolo conta al rilascio, non alla pressione: se il dito e' li' per
 * scorrere la pagina il telefono annulla il tocco, e il carico non si muove.
 */
function TastoCorre({ onPasso, children, etichetta }: { onPasso: () => void; children: React.ReactNode; etichetta: string }) {
  const passo = useRef(onPasso)
  passo.current = onPasso
  const attesa = useRef(0)
  const corsa = useRef(0)
  const haCorso = useRef(false)
  const ferma = () => { clearTimeout(attesa.current); clearInterval(corsa.current) }
  useEffect(() => ferma, [])
  return (
    <button aria-label={etichetta} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={() => {
        ferma()
        haCorso.current = false
        attesa.current = window.setTimeout(() => {
          haCorso.current = true
          passo.current()
          corsa.current = window.setInterval(() => passo.current(), 110)
        }, 420)
      }}
      onPointerUp={ferma} onPointerCancel={ferma} onPointerLeave={ferma}
      onClick={() => { if (haCorso.current) haCorso.current = false; else passo.current() }}>
      {children}
    </button>
  )
}

/** I kg: − e + grandi, il numero in mezzo si tocca e si scrive. */
export function RigaKg({ valore, onSet, onPasso, scorsa, piano, warmup }: {
  valore: string; onSet: (v: string) => void; onPasso: (dir: number) => void
  /** il carico della stessa serie, la volta scorsa */
  scorsa: number | null
  /** i kg del piano per questa serie: se ci sono, il confronto e' con quelli. null = da trovare */
  piano?: number | null
  warmup?: boolean
}) {
  const campo = useRef<HTMLInputElement>(null)
  const testo = valore.replace('.', ',')
  const n = parseNum(valore, { min: 0 })
  const conPiano = piano !== undefined
  const rif = conPiano ? piano : scorsa
  const d = n != null && rif != null ? +(n - rif).toFixed(2) : null
  const passo = (dir: number) => { campo.current?.blur(); onPasso(dir) }
  return (
    <div className="card kg-riga">
      <TastoCorre etichetta="Meno 2,5 kg" onPasso={() => passo(-1)}>−<small>{virgola(PASSO_KG)}</small></TastoCorre>
      <div className="kg-mezzo">
        <span>
          {/* Largo quanto il numero, cosi' «kg» gli resta accanto. */}
          <input ref={campo} inputMode="decimal" aria-label="kg" value={testo} placeholder="—"
            style={{ width: [...(testo || '—')].reduce((a, c) => a + (c === ',' ? 9 : 18), 4) }}
            onFocus={(e) => e.currentTarget.select()} onChange={(e) => onSet(e.target.value)} />
          <em>kg</em>
        </span>
        <i className={d == null || warmup ? '' : d > 0 ? 'su' : d < 0 ? 'giu' : ''}>
          {warmup ? 'riscaldamento' : d == null ? (conPiano ? (n ? 'peso da trovare' : 'scrivi il carico') : scorsa == null ? 'prima volta' : 'scrivi il carico')
            : d === 0 ? (conPiano ? 'come da piano' : 'come la scorsa') : `${d > 0 ? '+' : '−'}${virgola(Math.abs(d))} ${conPiano ? 'sul piano' : 'sulla scorsa'}`}
        </i>
      </div>
      <TastoCorre etichetta="Più 2,5 kg" onPasso={() => passo(1)}>＋<small>{virgola(PASSO_KG)}</small></TastoCorre>
    </div>
  )
}

const REPS_MAX = 60

/**
 * Le reps: un tocco sul numero e fatto. Il puntino segna quelle della volta
 * scorsa. La striscia si centra da sola quando il numero arriva da fuori (la
 * volta scorsa, la voce); quando lo tocchi tu resta ferma sotto il dito.
 */
export function StrisciaReps({ valore, onSet, scorsa }: { valore: string; onSet: (v: string) => void; scorsa: number | null }) {
  const striscia = useRef<HTMLDivElement>(null)
  const toccato = useRef<number | null>(null)
  const n = parseNum(valore, { min: 1, int: true })
  useLayoutEffect(() => {
    if (n != null && toccato.current === n) return
    toccato.current = null
    const s = striscia.current
    const b = s?.children[Math.min(REPS_MAX, n ?? scorsa ?? 10) - 1] as HTMLElement | undefined
    if (s && b) s.scrollLeft = b.offsetLeft - (s.clientWidth - b.offsetWidth) / 2
  }, [n, scorsa])
  return (
    <div className="card reps-riga">
      <em>reps</em>
      <div className="reps-striscia" ref={striscia}>
        {Array.from({ length: REPS_MAX }, (_, i) => i + 1).map((v) => (
          <button key={v} aria-label={`${v} reps`} aria-pressed={v === n}
            className={`${v === n ? 'on' : ''}${v === scorsa ? ' scorsa' : ''}`}
            onClick={() => { toccato.current = v; onSet(String(v)) }}>{v}</button>
        ))}
      </div>
    </div>
  )
}

/** Il guscio dei fogli dal basso della seduta. */
export function FoglioSeduta({ titolo, sotto, onClose, children }: {
  titolo: string; sotto: string; onClose: () => void; children: React.ReactNode
}) {
  useBloccoScroll()
  useIndietro(onClose)
  const foglio = useTrascinaGiu(onClose)
  return createPortal(
    <div onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div ref={foglio} className="foglio-seduta" role="dialog" aria-label={titolo} onClick={(e) => e.stopPropagation()}>
        <div style={{ width: 38, height: 4, borderRadius: 4, background: '#3a3730', margin: '0 auto 10px' }} />
        <div className="row spread">
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: 23, margin: 0 }}>{titolo}</h2>
            <div className="muted small">{sotto}</div>
          </div>
          <button className="ghost" aria-label="Chiudi" onClick={onClose}
            style={{ width: 36, height: 36, padding: 0, borderRadius: '50%', flex: 'none' }}>✕</button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** Il RIR di questa serie. Vuoto vale 0, cioe' a esaurimento: come prima. */
export function FoglioRir({ valore, onSet, onClose }: { valore: number | null; onSet: (v: number | null) => void; onClose: () => void }) {
  return (
    <FoglioSeduta titolo="RIR" sotto="ripetizioni che avevi ancora, solo per questa serie" onClose={onClose}>
      <div className="rir-griglia">
        {[0, 1, 2, 3, 4, 5].map((v) => (
          <button key={v} className={valore === v ? 'on' : ''} onClick={() => { onSet(v); onClose() }}>{v}</button>
        ))}
      </div>
      {valore != null && (
        <button className="ghost" style={{ width: '100%', marginTop: 10 }} onClick={() => { onSet(null); onClose() }}>Togli</button>
      )}
      <p className="muted" style={{ fontSize: 12, margin: '10px 0 0', textAlign: 'center' }}>Se non lo tocchi vale 0, a esaurimento.</p>
    </FoglioSeduta>
  )
}
