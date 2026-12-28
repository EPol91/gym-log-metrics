// Lab › Ricostituzione (mockup v2 approvato il 28.12.2026, docs/mockup-ricostituzione):
// 1 · Sciogli — cosa, quanto c'e' nel flacone, la tua dose, la siringa → quanta
//     acqua batteriostatica mettere, col perche' e le alternative.
// 2 · Tira — con l'acqua messa, la dose dello shot → fin dove tiri, in numero e
//     sulla siringa disegnata.
// Piu' i flaconi aperti salvati. Le dosi sono sempre tue: l'app non ne suggerisce.

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { usePersistedState } from '../util/persist'
import { pushUndo } from '../util/undo'
import { daysBetween, todayLocal } from '../util/date'
import { flaconiAperti, salvaFlacone, cambiaFlacone } from '../db/flaconi'
import {
  MOLECOLE, molecola, compatibili, tacche, shotNelFlacone, opzioniAcqua, nomeSiringa, num, leggi,
  type UnitaDose, type UnitaFlacone, type Siringa,
} from '../util/ricostituzione'
import type { Flacone } from '../db/schema'

interface Bozza {
  nome: string; altro: boolean
  q: string; uq: UnitaFlacone
  dose: string; ud: UnitaDose
  siringa: Siringa
  /** l'acqua scelta (null = la consigliata) */
  acqua: number | null
}

const VUOTA: Bozza = { nome: 'BPC-157', altro: false, q: '5', uq: 'mg', dose: '', ud: 'mcg', siringa: 50, acqua: null }
const SIRINGHE: Siringa[] = [30, 50, 100]
const ggmm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`

export function Ricostituzione() {
  const [vista, setVista] = usePersistedState<'nuovo' | 'flaconi'>('lab-rico-vista', 'nuovo')
  const [bozza, setBozza] = usePersistedState<Bozza>('lab-rico-bozza', VUOTA)
  const [passo, setPasso] = useState<1 | 2>(1)
  // Il passo 2 aperto da un flacone salvato: i numeri sono i suoi.
  const [daFlacone, setDaFlacone] = useState<Flacone | null>(null)
  const aperti = useLiveQuery(flaconiAperti, [])

  const apri = (f: Flacone) => { setDaFlacone(f); setVista('nuovo'); setPasso(2) }

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="rico-seg">
        <button className={vista === 'nuovo' ? 'on' : ''} onClick={() => { setVista('nuovo'); setDaFlacone(null); setPasso(1) }}>Nuovo flacone</button>
        <button className={vista === 'flaconi' ? 'on' : ''} onClick={() => setVista('flaconi')}>Flaconi aperti{aperti?.length ? ` · ${aperti.length}` : ''}</button>
      </div>
      {vista === 'flaconi'
        ? <Flaconi aperti={aperti ?? []} onTira={apri} />
        : daFlacone
          ? <Tira key={daFlacone.id} f={{ nome: daFlacone.nome, q: daFlacone.quantita, uq: daFlacone.unita, acqua: daFlacone.acquaMl, siringa: daFlacone.siringa, dose: daFlacone.dose, ud: daFlacone.unitaDose }}
              flacone={daFlacone} onIndietro={() => { setDaFlacone(null); setVista('flaconi') }} onSalvato={() => setVista('flaconi')} />
          : passo === 1
            ? <Sciogli b={bozza} set={setBozza} onAvanti={() => setPasso(2)} />
            : <Tira key="bozza" f={{ nome: bozza.nome, q: leggi(bozza.q), uq: bozza.uq, acqua: bozza.acqua ?? 0, siringa: bozza.siringa, dose: leggi(bozza.dose), ud: bozza.ud }}
                onIndietro={() => setPasso(1)} onSalvato={() => { setVista('flaconi'); setPasso(1); setBozza({ ...bozza, acqua: null }) }} />}
    </div>
  )
}

function Passi({ k }: { k: 1 | 2 }) {
  return (
    <div className="rico-passi">
      <span className={k === 1 ? 'on' : 'ok'}><i>{k === 1 ? 1 : '✓'}</i>Sciogli</span>
      <span className="riga" />
      <span className={k === 2 ? 'on' : ''}><i>2</i>Tira</span>
    </div>
  )
}

function SceltaSiringa({ v, set }: { v: Siringa; set: (s: Siringa) => void }) {
  return (
    <div className="row spread">
      <span className="eyebrow">Siringa</span>
      <div className="rico-seg" style={{ width: 196 }}>
        {SIRINGHE.map((s) => <button key={s} className={s === v ? 'on' : ''} onClick={() => set(s)}>{nomeSiringa(s)}</button>)}
      </div>
    </div>
  )
}

function Unita<T extends string>({ scelte, v, set, ok = () => true }: { scelte: T[]; v: T; set: (u: T) => void; ok?: (u: T) => boolean }) {
  return (
    <span className="rico-u">
      {scelte.map((u) => <button key={u} className={u === v ? 'on' : ''} disabled={!ok(u)} onClick={() => set(u)}>{u}</button>)}
    </span>
  )
}

// ---------- 1 · Sciogli ----------

function Sciogli({ b, set, onAvanti }: { b: Bozza; set: (b: Bozza) => void; onAvanti: () => void }) {
  const [mio, setMio] = useState('')
  const cambia = (x: Partial<Bozza>) => { setMio(''); set({ ...b, acqua: null, ...x }) }
  const mol = b.altro ? undefined : molecola(b.nome)
  const q = leggi(b.q), dose = leggi(b.dose)
  const { opzioni, migliore } = opzioniAcqua(q, b.uq, dose, b.ud, b.siringa)
  const ml = b.acqua ?? migliore?.ml ?? null
  const t = ml != null ? tacche(q, b.uq, ml, dose, b.ud) : NaN
  const pronto = q > 0 && dose > 0 && compatibili(b.uq, b.ud)

  const scegliMolecola = (nome: string) => {
    if (nome === '__altro') { cambia({ altro: true, nome: '' }); return }
    const x = molecola(nome)!
    const ud: UnitaDose = x.unita === 'UI' ? 'UI' : compatibili('mg', b.ud) ? b.ud : 'mcg'
    cambia({ altro: false, nome, uq: x.unita, q: num(x.formati[0], 3), ud })
  }

  return (
    <>
      <Passi k={1} />
      <div className="card" style={{ margin: 0, padding: '10px 12px', display: 'grid', gap: 8 }}>
        <div className="rico-campo">
          <label>Cosa</label>
          {b.altro
            ? <div className="row" style={{ gap: 6 }}>
                <input className="testo" value={b.nome} placeholder="nome della molecola" maxLength={40} onChange={(e) => set({ ...b, nome: e.target.value })} />
                <button className="chip" style={{ flex: 'none' }} onClick={() => scegliMolecola('BPC-157')}>Elenco</button>
              </div>
            : <select value={b.nome} onChange={(e) => scegliMolecola(e.target.value)}>
                {MOLECOLE.map((g) => (
                  <optgroup key={g.nome} label={g.nome}>{g.molecole.map((x) => <option key={x.nome} value={x.nome}>{x.nome}</option>)}</optgroup>
                ))}
                <option value="__altro">Altro…</option>
              </select>}
        </div>
        <div className="grid2">
          <div className="rico-campo">
            <label>Nel flacone</label>
            <div className="in">
              <input inputMode="decimal" value={b.q} onChange={(e) => cambia({ q: e.target.value })} />
              <Unita scelte={['mg', 'UI'] as UnitaFlacone[]} v={b.uq} set={(uq) => cambia({ uq, ud: compatibili(uq, b.ud) ? b.ud : uq === 'UI' ? 'UI' : 'mcg' })} />
            </div>
          </div>
          <div className="rico-campo">
            <label>La tua dose</label>
            <div className="in">
              <input inputMode="decimal" value={b.dose} placeholder="—" onChange={(e) => cambia({ dose: e.target.value })} />
              <Unita scelte={['mcg', 'mg', 'UI'] as UnitaDose[]} v={b.ud} set={(ud) => cambia({ ud })} ok={(u) => compatibili(b.uq, u)} />
            </div>
          </div>
        </div>
        {mol && mol.formati.length > 1 && (
          <div className="row wrap" style={{ gap: 5 }}>
            <span className="muted" style={{ fontSize: 11.5 }}>Flaconi da</span>
            {mol.formati.map((f) => <button key={f} className={leggi(b.q) === f && b.uq === mol.unita ? 'chip on' : 'chip'} style={{ fontSize: 12, padding: '3px 9px' }} onClick={() => cambia({ q: num(f, 3), uq: mol.unita })}>{num(f, 3)} {mol.unita}</button>)}
          </div>
        )}
        <SceltaSiringa v={b.siringa} set={(siringa) => cambia({ siringa })} />
      </div>

      {!pronto ? (
        <p className="muted" style={{ fontSize: 12.5, margin: '2px 2px 0', lineHeight: 1.45 }}>Scrivi quanto c'è nel flacone e la tua dose: ti dico quanta acqua batteriostatica mettere.</p>
      ) : ml == null ? (
        <div className="rico-avviso">Con la {nomeSiringa(b.siringa)} la tua dose non cade bene con nessuna quantità fra 0,5 e 3 ml. Prova un'altra siringa, o scrivi tu l'acqua qui sotto.</div>
      ) : (
        <div className="rico-consiglio">
          <span className="eyebrow" style={{ color: 'var(--gold)' }}>Acqua batteriostatica {b.acqua != null && b.acqua !== migliore?.ml ? '· la tua scelta' : 'consigliata'}</span>
          <div className="row" style={{ alignItems: 'baseline', gap: 6, marginTop: 2 }}><span className="grande">{num(ml)}</span><span style={{ fontSize: 16 }}>ml</span></div>
          <div className="perche">
            così {num(dose, 3)} {b.ud} = <b style={{ color: Number.isFinite(t) && t <= b.siringa ? 'var(--gold)' : '#ff8a7f' }}>{num(t, 1)} tacche</b> nella {nomeSiringa(b.siringa)}
            {ml === migliore?.ml && ': tonde e facili da leggere'}
            {t > b.siringa && ': non ci sta'}
          </div>
          {opzioni.length > 1 && (
            <div className="rico-alt">
              {opzioni.map((o) => <button key={o.ml} className={o.ml === ml ? 'on' : ''} onClick={() => { setMio(''); set({ ...b, acqua: o.ml }) }}><b>{num(o.ml, 1)} ml</b>{num(o.tacche, 1)} tac.</button>)}
            </div>
          )}
        </div>
      )}
      {pronto && (
        <div className="row" style={{ gap: 6 }}>
          <input inputMode="decimal" placeholder="altra quantità, ml" value={mio} style={{ padding: '9px 11px', fontSize: 14 }}
            onChange={(e) => { setMio(e.target.value); const v = leggi(e.target.value); if (v > 0) set({ ...b, acqua: v }) }} />
        </div>
      )}
      {pronto && ml != null && (
        <button className="primary" style={{ padding: 11, fontSize: 14.5 }} disabled={!b.nome.trim()} onClick={() => { set({ ...b, acqua: ml }); onAvanti() }}>
          Ho messo {num(ml)} ml · avanti
        </button>
      )}
    </>
  )
}

// ---------- 2 · Tira ----------

interface DatiTira { nome: string; q: number; uq: UnitaFlacone; acqua: number; siringa: Siringa; dose: number; ud: UnitaDose }

function Tira({ f, flacone, onIndietro, onSalvato }: { f: DatiTira; flacone?: Flacone; onIndietro: () => void; onSalvato: () => void }) {
  const [shot, setShot] = useState(num(f.dose, 3))
  const [us, setUs] = useState<UnitaDose>(f.ud)
  const [siringa, setSiringa] = useState<Siringa>(f.siringa)
  const [sciolto, setSciolto] = useState(todayLocal())
  const dose = leggi(shot)
  const t = tacche(f.q, f.uq, f.acqua, dose, us)
  const conc = f.q / f.acqua
  const fuori = t > siringa, poco = t < 2, ok = Number.isFinite(t) && !fuori && !poco
  const cambiata = flacone && (dose !== flacone.dose || us !== flacone.unitaDose || siringa !== flacone.siringa)

  async function salva() {
    if (flacone) await cambiaFlacone(flacone.id, { dose, unitaDose: us, siringa })
    else await salvaFlacone({ nome: f.nome.trim(), quantita: f.q, unita: f.uq, acquaMl: f.acqua, dose, unitaDose: us, siringa, sciolto })
    onSalvato()
  }

  return (
    <>
      <Passi k={2} />
      <div className="rico-recap">
        <div><b>{f.nome}</b> · {num(f.q, 3)} {f.uq} in {num(f.acqua)} ml<div className="muted" style={{ fontSize: 12 }}>{num(conc, 3)} {f.uq}/ml</div></div>
        <button onClick={onIndietro}>{flacone ? 'indietro' : 'cambia'}</button>
      </div>
      <div className="card" style={{ margin: 0, padding: '10px 12px', display: 'grid', gap: 9 }}>
        <div className="rico-campo">
          <label>Dose dello shot</label>
          <div className="in">
            <input inputMode="decimal" value={shot} placeholder="—" style={{ fontSize: 26 }} onChange={(e) => setShot(e.target.value)} />
            <Unita scelte={['mcg', 'mg', 'UI'] as UnitaDose[]} v={us} set={setUs} ok={(u) => compatibili(f.uq, u)} />
          </div>
        </div>
        <SceltaSiringa v={siringa} set={setSiringa} />
        {Number.isFinite(t) ? (
          <>
            <div className={ok ? 'rico-ris' : 'rico-ris male'}>
              <span className="grande">{num(t, 1)}</span><span className="dopo">tacche · tira fino a qui</span>
              <span className="ml">{num(t / 100, 3)} ml · {num(shotNelFlacone(f.q, f.uq, dose, us), 1)} shot nel flacone</span>
            </div>
            <SiringaDisegno cap={siringa} tacche={t} />
            {fuori && <div className="rico-avviso">Nella <b>{nomeSiringa(siringa)}</b> ci stanno {siringa} tacche, ne servono <b>{num(t, 1)}</b>: usa una siringa più grande o fai due shot.</div>}
            {poco && <div className="rico-avviso">{num(t, 1)} tacche sono troppo poche per leggerle bene: con meno acqua nel flacone sarebbero di più.</div>}
          </>
        ) : <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>Scrivi la dose dello shot.</p>}
        {ok && !flacone && (
          <div className="row" style={{ gap: 6 }}>
            <label className="muted" style={{ fontSize: 12, flex: 'none' }}>Sciolto il</label>
            <input type="date" value={sciolto} max={todayLocal()} onChange={(e) => setSciolto(e.target.value || todayLocal())} style={{ padding: '7px 9px', fontSize: 14 }} />
          </div>
        )}
        {ok && !flacone && <button className="ghost" style={{ padding: 9, fontSize: 13.5 }} onClick={() => void salva()}>Salva nei flaconi aperti</button>}
        {ok && cambiata && <button className="ghost" style={{ padding: 9, fontSize: 13.5 }} onClick={() => void salva()}>Usa questa dose per il flacone</button>}
      </div>
    </>
  )
}

/** La siringa U-100 vista di lato: ago a sinistra, liquido fino alla tacca, stantuffo a destra. */
function SiringaDisegno({ cap, tacche: v }: { cap: Siringa; tacche: number }) {
  const W = 352, x0 = 34, x1 = 300, y = 30, h = 32
  const px = (t: number) => x0 + (x1 - x0) * Math.min(Math.max(t, 0), cap) / cap
  const passo = cap === 100 ? 2 : 1, ogni = cap === 30 ? 5 : 10
  const fuori = v > cap, xv = px(v), pist = fuori ? x1 : xv
  const tick = []
  for (let t = 0; t <= cap; t += passo) {
    const grande = t % ogni === 0, medio = !grande && t % 5 === 0
    tick.push(<line key={`l${t}`} x1={px(t)} x2={px(t)} y1={y} y2={y + (grande ? 13 : medio ? 9 : 5)} stroke="#8f8a80" strokeWidth={grande ? 1.3 : 0.8} />)
    if (grande) tick.push(<text key={`t${t}`} x={px(t)} y={y + h + 13} textAnchor="middle" fontSize="9.5" fill="#8f8a80">{t}</text>)
  }
  return (
    <svg viewBox={`0 0 ${W} 90`} style={{ display: 'block', width: '100%', height: 'auto' }} role="img" aria-label={`Siringa ${nomeSiringa(cap)}: tira fino a ${num(v, 1)} tacche`}>
      <defs>
        <linearGradient id="rico-liq" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e9c75a" stopOpacity=".55" /><stop offset="1" stopColor="#d4af37" stopOpacity=".28" /></linearGradient>
        <linearGradient id="rico-vetro" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".09" /><stop offset=".5" stopColor="#fff" stopOpacity=".02" /><stop offset="1" stopColor="#fff" stopOpacity=".06" /></linearGradient>
      </defs>
      <line x1={2} y1={y + h / 2} x2={x0 - 9} y2={y + h / 2} stroke="#bdb7ab" strokeWidth={1.4} />
      <path d={`M${x0 - 10} ${y + h / 2 - 4}h10v8h-10z`} fill="#e8a33a" />
      <rect x={x0} y={y} width={x1 - x0} height={h} rx={4} fill="url(#rico-vetro)" stroke="#5a5650" strokeWidth={1.2} />
      {v > 0 && <rect x={x0 + 1} y={y + 1.5} width={Math.max(0, pist - x0 - 1)} height={h - 3} rx={3} fill={fuori ? 'rgba(224,97,79,.35)' : 'url(#rico-liq)'} />}
      {tick}
      <rect x={pist} y={y + 1.5} width={7} height={h - 3} rx={1.5} fill="#2b2a28" stroke="#111" strokeWidth={0.6} />
      <rect x={pist + 7} y={y + h / 2 - 3} width={Math.max(0, W - 14 - pist - 7)} height={6} fill="#3a3834" />
      <rect x={W - 14} y={y - 2} width={6} height={h + 4} rx={2} fill="#3a3834" />
      <rect x={x1} y={y - 6} width={4} height={h + 12} rx={1.5} fill="#5a5650" />
      {v > 0 && !fuori && (
        <>
          <line x1={xv} x2={xv} y1={y - 7} y2={y + h + 2} stroke="#d4af37" strokeWidth={2} />
          <g transform={`translate(${Math.min(Math.max(xv, 22), W - 22)} ${y - 17})`}>
            <rect x={-21} y={-11} width={42} height={18} rx={9} fill="#d4af37" />
            <text y={2.5} textAnchor="middle" fontSize="12" fontWeight="700" fill="#17140a">{num(v, 1)}</text>
          </g>
        </>
      )}
      {fuori && <text x={x1 - 4} y={y - 8} textAnchor="end" fontSize="11" fontWeight="700" fill="#e0614f">{num(v, 1)} tacche: non ci sta</text>}
    </svg>
  )
}

// ---------- flaconi aperti ----------

function Flaconi({ aperti, onTira }: { aperti: Flacone[]; onTira: (f: Flacone) => void }) {
  const oggi = todayLocal()
  if (!aperti.length) return <p className="muted" style={{ fontSize: 12.5, margin: '4px 2px', lineHeight: 1.45 }}>Nessun flacone aperto. Da «Nuovo flacone», al passo 2, lo salvi qui.</p>

  async function segna(f: Flacone) {
    await cambiaFlacone(f.id, { fatte: f.fatte + 1 })
    pushUndo(`${f.nome}: dose segnata`, () => cambiaFlacone(f.id, { fatte: f.fatte }))
  }
  async function finito(f: Flacone) {
    await cambiaFlacone(f.id, { finito: oggi })
    pushUndo(`${f.nome}: finito`, () => cambiaFlacone(f.id, { finito: undefined }))
  }

  return (
    <>
      <div className="card" style={{ margin: 0, padding: '4px 12px 10px' }}>
        {aperti.map((f) => {
          const t = tacche(f.quantita, f.unita, f.acquaMl, f.dose, f.unitaDose)
          const tot = Math.floor(shotNelFlacone(f.quantita, f.unita, f.dose, f.unitaDose) + 1e-9)
          const rest = Math.max(0, tot - f.fatte), giorni = daysBetween(f.sciolto, oggi)
          const barre = Math.min(tot, 20)
          return (
            <div key={f.id} className="rico-fla">
              <div className="row spread" style={{ alignItems: 'baseline' }}>
                <b style={{ fontSize: 15 }}>{f.nome}</b>
                <span className="muted" style={{ fontSize: 11.5 }}>sciolto {giorni <= 0 ? 'oggi' : giorni === 1 ? 'ieri' : `da ${giorni} giorni`} · {ggmm(f.sciolto)}</span>
              </div>
              <div className="d">{num(f.quantita, 3)} {f.unita} in {num(f.acquaMl)} ml · siringa {nomeSiringa(f.siringa)}</div>
              <div className="d">{num(f.dose, 3)} {f.unitaDose} = <span className="num" style={{ color: 'var(--gold)', fontSize: 14 }}>{num(t, 1)} tacche</span> · rimaste <b>{rest}</b> di {tot}</div>
              {barre > 0 && <div className="lab-dots">{Array.from({ length: barre }, (_, k) => <span key={k} className={k < Math.round(rest * barre / tot) ? 'f' : ''} />)}</div>}
              <div className="row" style={{ gap: 6, marginTop: 8 }}>
                <button className="primary" style={{ fontSize: 12.5, padding: '6px 11px' }} disabled={rest <= 0} onClick={() => void segna(f)}>Segna dose</button>
                <button className="ghost" style={{ fontSize: 12.5, padding: '6px 11px' }} onClick={() => onTira(f)}>Tira</button>
                <button className="ghost" style={{ fontSize: 12.5, padding: '6px 11px', marginLeft: 'auto', color: 'var(--muted)' }} onClick={() => void finito(f)}>Finito</button>
              </div>
            </div>
          )
        })}
      </div>
      <p className="muted" style={{ fontSize: 11.5, margin: '0 2px', lineHeight: 1.4 }}>I giorni contano da quando l'hai sciolto: quanto dura un flacone aperto lo sai tu (e lo dice il foglietto).</p>
    </>
  )
}
