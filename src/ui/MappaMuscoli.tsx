import { lazy, Suspense, useState, type CSSProperties } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { muscoliSettimana, ZONE } from '../scores/muscoliSettimana'
import type { ModoMappa } from './3d/Muscoli3D'

const Muscoli3D = lazy(() => import('./3d/Muscoli3D').catch(() => ({ default: () => <div style={{ height: 400, background: '#02060c' }} /> })))

const AMBRA = '#e0a030'
const ALTEZZA = 400
const sotto = (m: { serie: number; media: number }) => m.serie < m.media * 0.7
const quando = (ore: number | null) =>
  ore == null ? 'nessuna serie nelle ultime 9 settimane' : ore < 96 ? `ultima volta ${ore} h fa` : `ultima volta ${Math.round(ore / 24)} giorni fa`

const tastino = (on: boolean): CSSProperties => ({
  fontSize: 11, padding: '4px 8px', borderRadius: 8, border: `1px solid ${on ? '#8a6f30' : 'var(--line)'}`,
  background: '#0d0c0bcc', color: on ? 'var(--gold)' : 'var(--muted)',
})

/**
 * La mappa dei muscoli (scena 3D 2) in Allena: il corpo ologramma colorato
 * dalle tue serie degli ultimi 7 giorni, o dalle ore dall'ultima volta.
 * Tocchi un muscolo e sotto leggi serie, media e gli esercizi fatti.
 * Solo dati: non dice cosa fare in allenamento.
 */
export function MappaMuscoli() {
  const dati = useLiveQuery(() => muscoliSettimana(), [])
  const [modo, setModo] = useState<ModoMappa>('serie')
  const [scelto, setScelto] = useState<string | null>(null)
  const [lato, setLato] = useState({ a: 0, n: 0 })
  const [vero, setVero] = useState(false)
  const [statoVero, setStatoVero] = useState<'carico' | 'ok' | 'errore' | null>(null)

  const sottoMedia = dati ? ZONE.filter((z) => sotto(dati[z])) : []
  const m = scelto && dati ? dati[scelto as keyof typeof dati] : null
  const pallino = (c: string, l: string) => <span><b style={{ color: c }}>●</b> {l}</span>

  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, overflow: 'hidden', flex: 'none' }}>
      <div className="row spread" style={{ padding: '11px 12px 9px', alignItems: 'flex-end' }}>
        <div>
          <div className="eyebrow">Muscoli · ultimi 7 giorni</div>
          <div style={{ fontFamily: 'var(--f-titoli)', fontSize: 19, marginTop: 2 }}>Mappa dei muscoli</div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className={`chip${modo === 'serie' ? ' on' : ''}`} onClick={() => setModo('serie')}>Serie</button>
          <button className={`chip${modo === 'ore' ? ' on' : ''}`} onClick={() => setModo('ore')}>Recupero</button>
        </div>
      </div>

      <div style={{ position: 'relative' }}>
        <Suspense fallback={<div style={{ height: ALTEZZA, background: '#02060c' }} />}>
          <Muscoli3D dati={dati} modo={modo} scelto={scelto} onScelto={setScelto} lato={lato} vero={vero} altezza={ALTEZZA}
            onVero={(s) => { setStatoVero(s); if (s === 'errore') setVero(false) }} />
        </Suspense>
        <button className={`chip${vero ? ' on' : ''}`} style={{ position: 'absolute', top: 8, left: 10 }}
          onClick={() => { setStatoVero(null); setVero((v) => !v) }}>
          {vero && statoVero === 'carico' ? 'Carico…' : 'Muscoli veri'}
        </button>
        <div className="row" style={{ position: 'absolute', top: 8, right: 10, gap: 4 }}>
          <button style={tastino(lato.a === 0)} onClick={() => setLato((l) => ({ a: 0, n: l.n + 1 }))}>Fronte</button>
          <button style={tastino(lato.a !== 0)} onClick={() => setLato((l) => ({ a: Math.PI, n: l.n + 1 }))}>Retro</button>
        </div>
        <div style={{
          position: 'absolute', bottom: 8, left: 12, fontSize: 10, letterSpacing: '.12em', textTransform: 'uppercase', color: '#c9c4b9',
          background: '#000b', padding: '4px 8px', borderRadius: 6, border: '1px solid #555', pointerEvents: 'none',
          transition: 'opacity .3s', opacity: vero && statoVero === 'ok' ? 1 : 0,
        }}>Z-Anatomy / BodyParts3D · CC BY-SA</div>
        {statoVero === 'errore' && (
          <div style={{ position: 'absolute', bottom: 8, left: 12, right: 12, fontSize: 12, color: AMBRA, background: '#000b', padding: '5px 8px', borderRadius: 6 }}>
            Muscoli veri non scaricati: serve la rete.
          </div>
        )}
      </div>

      <div style={{ padding: '9px 12px 12px' }}>
        {modo === 'serie' ? (
          <div className="row" style={{ gap: 6, fontSize: 11.5, color: 'var(--muted)' }}>
            <span>0</span>
            <div style={{ flex: 1, height: 8, borderRadius: 4, background: 'linear-gradient(90deg,#3d382c,#ead27a)' }} />
            <span>16+ serie</span>
            <span style={{ marginLeft: 6 }}><b style={{ color: AMBRA }}>●</b> sotto la tua media</span>
          </div>
        ) : (
          <div className="row" style={{ gap: 9, fontSize: 11.5, color: 'var(--muted)', flexWrap: 'wrap' }}>
            {pallino('#e06060', '<24 h')}{pallino(AMBRA, '24–48 h')}{pallino('var(--gold)', '48–72 h')}{pallino('var(--good)', 'oltre 72 h')}
            <span style={{ marginLeft: 'auto' }}>dall'ultima volta</span>
          </div>
        )}

        <div style={{ marginTop: 9, background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 12, padding: '10px 11px' }}>
          {!m ? (
            <>
              <div className="eyebrow">Tocca un muscolo</div>
              {dati && (sottoMedia.length ? (
                <>
                  <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Sotto la tua media di 8 settimane:</div>
                  {sottoMedia.map((z) => (
                    <div key={z} className="row spread" style={{ fontSize: 13, marginTop: 4 }}>
                      <span>{z}</span>
                      <span style={{ fontFamily: 'var(--f-numeri)', fontSize: 16, color: AMBRA }}>{dati[z].serie} serie <small className="muted">· media {dati[z].media}</small></span>
                    </div>
                  ))}
                </>
              ) : <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Nessun muscolo sotto la tua media di 8 settimane.</div>)}
            </>
          ) : (
            <>
              <div className="row spread">
                <b style={{ fontSize: 15 }}>{scelto}</b>
                <span style={{ fontFamily: 'var(--f-numeri)', fontSize: 18, color: sotto(m) ? AMBRA : undefined }}>{m.serie} serie <small className="muted">· media {m.media}</small></span>
              </div>
              <div className="muted" style={{ fontSize: 12.5 }}>{quando(m.ore)}</div>
              {m.es.map((e) => (
                <div key={e.nome} style={{ fontSize: 12.5, marginTop: 4, color: '#c9c4b9' }}>{e.nome} · {e.serie} serie · {e.top}{e.verso && ` ${e.verso}`}</div>
              ))}
            </>
          )}
        </div>
        {vero && statoVero === 'ok' && (
          <div className="muted" style={{ fontSize: 10.5, marginTop: 7, lineHeight: 1.35 }}>
            Muscoli veri: Z-Anatomy (CC BY-SA 4.0), dati BodyParts3D © The Database Center for Life Science (CC BY-SA 2.1 JP).
          </div>
        )}
      </div>
    </div>
  )
}
