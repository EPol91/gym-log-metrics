import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { BodyMeasurement } from '../db/schema'
import { corpoTempo, fattori, SETT_AVANTI, type Campo } from '../metrics/corpoTempo'

const ALTEZZA = 392
const Corpo3D = lazy(() => import('./3d/Corpo3D').catch(() => ({ default: () => <div style={{ height: ALTEZZA, background: '#02060c' }} /> })))

const ggmm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
const it = (x: number, d = 1) => x.toFixed(d).replace('.', ',')
const tastino = (on: boolean): CSSProperties => ({
  fontSize: 11, padding: '4px 8px', borderRadius: 8, border: `1px solid ${on ? '#8a6f30' : 'var(--line)'}`,
  background: '#0d0c0bcc', color: on ? 'var(--gold)' : 'var(--muted)',
})
const POSE = [{ l: 'Fronte', a: 0 }, { l: 'Lato', a: Math.PI / 2 }, { l: 'Retro', a: Math.PI }]

/**
 * Il tuo corpo (scena 3D 1) in Salute → Corpo: l'ologramma prende le
 * proporzioni delle tue misure, la linea del tempo lo fa cambiare dalla
 * prima misura con le circonferenze a oggi, e oltre oggi mostra la tendenza
 * delle ultime 10 settimane che rallenta (in oro: tendenza, non promessa).
 */
export function IlTuoCorpo({ rows }: { rows: BodyMeasurement[] }) {
  const ct = useMemo(() => corpoTempo(rows), [rows])
  const [w, setW] = useState<number | null>(null)
  const [gioca, setGioca] = useState(false)
  const [cfr, setCfr] = useState(false)
  const [lato, setLato] = useState({ a: 0, n: 0 })

  const settOggi = ct?.settOggi ?? 0
  const fine = ct?.settFine ?? 0
  const ora = Math.min(w ?? settOggi, fine)
  const oraRef = useRef(ora)
  oraRef.current = ora

  // ▶: dall'inizio alla fine della linea in qualche secondo (4,2 settimane al secondo, come nel mockup).
  useEffect(() => {
    if (!gioca) return
    let raf = 0, prima = performance.now()
    const passo = (adesso: number) => {
      const dt = Math.min(0.05, (adesso - prima) / 1000); prima = adesso
      const n = Math.min(fine, oraRef.current + dt * 4.2)
      oraRef.current = n
      setW(n)
      if (n >= fine) setGioca(false); else raf = requestAnimationFrame(passo)
    }
    raf = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(raf)
  }, [gioca, fine])

  const oggiM = useMemo(() => ct?.a(settOggi), [ct, settOggi])
  const primo = useMemo(() => ct?.a(0), [ct])
  const m = useMemo(() => ct?.a(ora), [ct, ora])
  const f = useMemo(() => (m && oggiM ? fattori(m, oggiM) : [0, 0, 0, 0, 0]), [m, oggiM])
  const ombra = useMemo(() => (cfr && primo && oggiM ? fattori(primo, oggiM) : null), [cfr, primo, oggiM])
  if (!ct || !m || !primo) return null

  const pro = ora > settOggi + 0.01
  const oggi = Math.abs(ora - settOggi) <= 0.01
  const haCirc = !!ct.ultimaCirc
  const quando = oggi ? `Oggi · ${ggmm(ct.oggi)}` : pro ? `Fra ${Math.round(ora - settOggi)} sett. · ${ggmm(ct.data(ora))}` : `Settimana del ${ggmm(ct.data(ora))}`
  const cella = (nome: string, c: Campo, um: string, d: number, buono: boolean) => {
    const v = m[c], z = primo[c]
    const x = v != null && z != null ? v - z : null
    // Il segno solo se il numero arrotondato non fa zero: niente «−0».
    const r = x == null ? '' : it(Math.abs(x), d), zero = !Number(r.replace(',', '.'))
    const dz = x == null ? '' : `${zero ? '' : x > 0 ? '+' : '−'}${r}`
    return (
      <div style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 12, padding: '6px 8px', minWidth: 0 }}>
        <div style={{ fontSize: 10.5, color: 'var(--muted)' }}>{nome}</div>
        <div style={{ fontFamily: 'var(--f-numeri)', fontSize: 20, fontWeight: 600, lineHeight: 1.1 }}>
          {v == null ? '—' : it(v, d)}<small style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500 }}> {um}</small>
        </div>
        <div style={{ fontSize: 10.5, color: buono && x != null && !zero && x < 0 ? 'var(--good)' : 'var(--muted)' }}>{dz || ' '}</div>
      </div>
    )
  }

  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, overflow: 'hidden', flex: 'none' }}>
      <div className="row spread" style={{ padding: '11px 12px 9px', alignItems: 'flex-end' }}>
        <div>
          <div className="eyebrow">Corpo · misure del {ggmm(ct.ultimaCirc ?? rows[rows.length - 1].date)}</div>
          <div style={{ fontFamily: 'var(--f-titoli)', fontSize: 19, marginTop: 2 }}>Il tuo corpo</div>
        </div>
        {haCirc && ct.inizio < ct.oggi && (
          <button className={`chip${cfr ? ' on' : ''}`} onClick={() => setCfr((v) => !v)}>Confronta {ggmm(ct.inizio)}</button>
        )}
      </div>

      <div style={{ position: 'relative' }}>
        <Suspense fallback={<div style={{ height: ALTEZZA, background: '#02060c' }} />}>
          <Corpo3D f={f} oro={pro} fantasma={ombra} lato={lato} altezza={ALTEZZA} />
        </Suspense>
        <div className="row" style={{ position: 'absolute', top: 8, right: 10, gap: 4 }}>
          {POSE.map((p, i) => (
            <button key={p.l} style={tastino(lato.n ? lato.a === p.a : i === 0)} onClick={() => setLato((l) => ({ a: p.a, n: l.n + 1 }))}>{p.l}</button>
          ))}
        </div>
        <div style={{
          position: 'absolute', bottom: 8, left: 12, fontSize: 10, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--gold)',
          background: '#000b', padding: '4px 8px', borderRadius: 6, border: '1px solid #8a6f30', pointerEvents: 'none',
          transition: 'opacity .3s', opacity: pro ? 1 : 0,
        }}>Proiezione · tendenza, non promessa</div>
      </div>

      <div className="col" style={{ padding: '8px 12px 12px', gap: 8 }}>
        {fine > 0 && (
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <button onClick={() => { if (!gioca && ora >= fine - 0.1) setW(0); setGioca((g) => !g) }}
              style={{ width: 30, height: 30, padding: 0, borderRadius: '50%', border: '1px solid #8a6f30', color: 'var(--gold)', background: 'transparent', display: 'grid', placeItems: 'center', flex: 'none', fontSize: 12 }}>
              {gioca ? '❚❚' : '▶'}
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <input type="range" min={0} max={fine} step={0.05} value={ora} aria-label="Settimana"
                onChange={(e) => { setGioca(false); setW(+e.target.value) }}
                style={{ width: '100%', accentColor: 'var(--gold)', margin: 0, padding: 0, height: 20, border: 'none', background: 'transparent' }} />
              <div style={{ position: 'relative', height: 14, fontSize: 10, color: 'var(--muted)' }}>
                <span style={{ position: 'absolute', left: 0 }}>{ggmm(ct.inizio)}</span>
                {ct.proiezione && <span style={{ position: 'absolute', left: `${settOggi / fine * 100}%`, transform: 'translateX(-50%)', color: 'var(--gold)' }}>oggi</span>}
                <span style={{ position: 'absolute', right: 0 }}>{ct.proiezione ? `+${SETT_AVANTI} sett.` : 'oggi'}</span>
              </div>
            </div>
          </div>
        )}
        <div className="row spread" style={{ alignItems: 'baseline' }}>
          <span style={{ fontFamily: 'var(--f-numeri)', fontSize: 17, fontWeight: 600 }}>{quando}</span>
          <span className="muted" style={{ fontSize: 12 }}>{pro ? 'se continui così' : `dal ${ggmm(ct.inizio)}`}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
          {cella('Peso', 'peso', 'kg', 1, true)}
          {cella('BF', 'bf', '%', 1, true)}
          {cella('Vita', 'vita', 'cm', 0, true)}
          {cella('Braccio', 'braccio', 'cm', 1, false)}
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          {haCirc ? 'Il corpo prende le proporzioni da petto, vita, braccio e coscia delle tue misure.' : 'Senza circonferenze il corpo resta quello di base: le metti sotto, in «Circonferenze».'}
          {m.bf == null && ' Il BF compare quando metti la % di grasso.'}
        </div>
      </div>
    </div>
  )
}
