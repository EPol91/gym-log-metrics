// Salute → Lab: cosa cambia il tuo sonno, quanto trattieni, i tuoi esperimenti.
// I conti stanno in db/lab; qui si mostra anche quanto sono sicuri.

import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import {
  MINIMO, MISURE_LAB, esamiSalvati, fermaProva, lab, leggiEsami, nuovaProva, rimettiProva, togliProva,
  type EsitoProva, type Esame, type Fattore, type Fiducia, type Lab, type Metrica, type Ritenzione, type StatoProva,
} from '../db/lab'
import { elencoKit } from '../db/kit'
import { FoglioKit } from './Kit'
import { Ricostituzione } from './Ricostituzione'
import { Lucchetto } from './Lucchetto'
import { usePersistedState } from '../util/persist'
import { pushUndo } from '../util/undo'
import { shiftDate, todayLocal } from '../util/date'
import type { MisuraLab } from '../db/schema'

export function IcoLab({ lato = 14 }: { lato?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={lato} height={lato} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }} aria-hidden="true">
      <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M7.5 15h9" />
    </svg>
  )
}

const hm = (m: number) => `${Math.floor(Math.round(m) / 60)}h${String(Math.round(m) % 60).padStart(2, '0')}`
const uno = (n: number) => Math.abs(n).toFixed(1).replace('.', ',')
const segno = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '')
const NOMI: Record<MisuraLab, string> = { sonno: 'Sonno', profondo: 'Sonno profondo', hrv: 'HRV', recupero: 'Recupero', peso: 'Peso' }
const diffTesto = (k: MisuraLab, d: number) =>
  `${segno(d)}${k === 'peso' ? `${uno(d)} kg` : k === 'sonno' || k === 'profondo' ? (Math.abs(d) >= 60 ? hm(Math.abs(d)) : `${Math.abs(d)}′`) : k === 'hrv' ? `${Math.abs(d)} ms` : `${Math.abs(d)}%`}`
const valore = (k: MisuraLab, v: number) => (k === 'peso' ? uno(v) : k === 'sonno' || k === 'profondo' ? hm(v) : k === 'recupero' ? `${Math.round(v)}%` : String(Math.round(v)))
const buono = (k: MisuraLab, d: number) => (d === 0 ? '' : (k === 'peso' ? d < 0 : d > 0) ? 'lab-su' : 'lab-giu')
const FID: Record<Fiducia, string> = { forte: 'forte', medio: 'medio', incerto: 'da confermare' }
const ggmm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`
const ggmmaa = (d: string) => `${ggmm(d)}.${d.slice(0, 4)}`

type Vista = 'sonno' | 'ritenzione' | 'prove' | 'rico'

export function LabScreen() {
  const [vista, setVista] = usePersistedState<Vista>('lab-vista', 'sonno')
  const prove = useLiveQuery(() => db.prove.toArray().then((r) => r.map((p) => p.updatedAt).join()), [])
  const [l, setL] = useState<Lab | null>(null)
  useEffect(() => { if (prove === undefined) return; let vivo = true; void lab(90).then((x) => { if (vivo) setL(x) }); return () => { vivo = false } }, [prove])
  return (
    <div className="col" style={{ gap: 9 }}>
      <div className="row lab-viste" style={{ gap: 5 }}>
        {([['sonno', 'Sonno'], ['ritenzione', 'Ritenzione'], ['prove', 'Esperimenti'], ['rico', 'Ricostituzione']] as const).map(([k, n]) => (
          <button key={k} className={vista === k ? 'chip on' : 'chip'} onClick={() => setVista(k)}>{n}</button>
        ))}
      </div>
      {vista === 'rico' ? <Lucchetto titolo="Ricostituzione"><Ricostituzione /></Lucchetto> : l && (vista === 'sonno' ? <Sonno l={l} /> : vista === 'ritenzione' ? <Trattieni r={l.ritenzione} /> : <Prove prove={l.prove} />)}
    </div>
  )
}

// ---------- sonno ----------

function Sonno({ l }: { l: Lab }) {
  const visti = l.fattori.filter((f) => !f.niente)
  const elenco = (n: Fattore['niente']) => l.fattori.filter((f) => f.niente === n).map((f) => `${f.nome.charAt(0).toLowerCase()}${f.nome.slice(1)} (${Math.min(f.si, f.no)})`).join(', ')
  const uguali = elenco('uguale'), poche = elenco('poche')
  return (
    <div className="card" style={{ margin: 0, padding: '12px 14px 8px' }}>
      <span className="eyebrow">Lab · ultimi 90 giorni, {l.notti} notti</span>
      <h3 style={{ fontSize: 19, marginTop: 4 }}>Cosa cambia il tuo sonno</h3>
      <div className="muted" style={{ fontSize: 12, margin: '2px 0 6px' }}>Le tue notti a confronto tra loro, non numeri da manuale.</div>
      {visti.length === 0 && <p className="muted" style={{ fontSize: 13, margin: '8px 0' }}>Ancora niente da dire: servono almeno {MINIMO} notti con una cosa e {MINIMO} senza.</p>}
      {visti.map((f, i) => <RigaFattore key={f.id} f={f} barre={i === 0} />)}
      {(uguali || poche) && (
        <div className="muted" style={{ fontSize: 12, padding: '9px 0 8px', borderTop: '1px solid var(--line)', lineHeight: 1.45 }}>
          {uguali && <div>Non si vede differenza: {uguali}.</div>}
          {poche && <div>Ancora poche notti per dirlo: {poche}.</div>}
        </div>
      )}
      <p className="muted" style={{ fontSize: 11.5, margin: 0, padding: '8px 0 4px', borderTop: '1px solid var(--line)', lineHeight: 1.4 }}>
        «Forte»: tante notti e differenza netta. Vanno insieme: non è detto che una causi l’altra. Per confrontare un’altra cosa, per esempio il caffè tardi, segnala con un tag nella nota del giorno.
      </p>
    </div>
  )
}

function RigaFattore({ f, barre }: { f: Fattore; barre: boolean }) {
  const e = f.effetti[0], max = Math.max(e.si, e.no) * 1.1 || 1
  const su = buono(e.k as Metrica, e.diff) === 'lab-su'
  return (
    <div className="lab-f">
      <div className="tit"><span>{f.nome}</span><span className={`conf ${f.fiducia}`}>{FID[f.fiducia]} · {f.si}</span></div>
      {barre && (
        <div className="lab-cmp">
          <span>sì</span><div className="bar"><div style={{ width: `${(e.si / max) * 100}%`, background: su ? 'var(--good)' : '#c0473c' }} /></div><span className="v">{valore(e.k, e.si)}</span>
          <span>no</span><div className="bar"><div style={{ width: `${(e.no / max) * 100}%`, background: '#3a3730' }} /></div><span className="v" style={{ color: 'var(--muted)' }}>{valore(e.k, e.no)}</span>
        </div>
      )}
      <div className="esito">
        {f.effetti.slice(0, 2).map((x, i) => <span key={x.k}>{i > 0 && ' · '}{NOMI[x.k]} <b className={buono(x.k, x.diff)}>{diffTesto(x.k, x.diff)}</b></span>)}
        <span className="muted" style={{ fontSize: 11.5 }}>{f.fiducia === 'incerto' ? ' · servono altre notti' : ` · contro ${f.no} senza`}{f.fonte ? ` · ${f.fonte}` : ''}</span>
      </div>
    </div>
  )
}

// ---------- ritenzione ----------

function Trattieni({ r }: { r: Ritenzione }) {
  const [kit, setKit] = useState<string | null>(null)
  const suo = useLiveQuery(async () => (await elencoKit()).find((k) => k.misura === 'peso') ?? null, [])
  const c = r.curva, basta = r.volte >= 3 && c[1] != null
  const picco = basta ? Math.max(c[1] ?? -9, c[2] ?? -9) : 0
  const maxC = Math.max(...r.cause.map((x) => Math.abs(x.diff)), 0.1)
  return (
    <>
      <div className="card" style={{ margin: 0, padding: '12px 14px' }}>
        <span className="eyebrow">Peso dopo una sera salata · {r.volte} {r.volte === 1 ? 'volta' : 'volte'}</span>
        {basta ? <Curva r={r} /> : <p className="muted" style={{ fontSize: 13, margin: '8px 0 0', lineHeight: 1.45 }}>Servono almeno 3 sere segnate coi tag (sushi, ristorante, molto salato, alcol…) e la pesata della mattina dopo.</p>}
        {basta && (
          <div style={{ fontSize: 13, marginTop: 8, lineHeight: 1.45 }}>
            {picco < 0.2
              ? <>Finora non si vede un aumento: la mattina dopo sei a <b>{segno(c[1]!)}{uno(c[1]!)} kg</b>.</>
              : <>Di solito <b className="lab-giu">+{uno(picco)} kg</b> {picco === c[1] ? 'la mattina dopo' : 'due mattine dopo'}, contro la mattina della cena{r.rientro ? <>; rientri alla <b>{r.rientro}ª mattina</b>.</> : '; quando rientri non si vede ancora bene.'}</>}
            {r.volte < 8 && <span className="muted" style={{ fontSize: 12 }}> Sono poche volte: prendilo come indizio.</span>}
          </div>
        )}
      </div>
      {r.cause.length > 0 && (
        <div className="card" style={{ margin: 0, padding: '12px 14px 8px' }}>
          <span className="eyebrow" style={{ display: 'block', marginBottom: 6 }}>Cosa pesa sul peso del mattino</span>
          {r.cause.map((x) => (
            <div key={x.nome} className="lab-p">
              <span>{x.nome}<i>{x.volte} volte</i></span>
              <div className="bar"><div style={{ width: `${(Math.abs(x.diff) / maxC) * 100}%`, background: x.diff > 0 ? '#c0473c' : 'var(--good)' }} /></div>
              <span className="v">{segno(x.diff)}{uno(x.diff)}</span>
            </div>
          ))}
          <p className="muted" style={{ fontSize: 11.5, margin: '6px 0 2px', lineHeight: 1.4 }}>Chili la mattina dopo, contro le mattine senza. Di solito è acqua, non grasso.</p>
        </div>
      )}
      {suo && (
        <button className="card kit-oggi" onClick={() => setKit(suo.id)}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13 }}>{r.conKit ? <>Col kit rientri in <b className={r.conKit.con < r.conKit.senza ? 'lab-su' : ''}>{String(r.conKit.con).replace('.', ',')} giorni</b>, senza in {String(r.conKit.senza).replace('.', ',')}.</> : 'Quando trattieni c’è il kit. Se lo usi, qui vedi quanto accorcia.'}</span>
          <span style={{ color: 'var(--gold)', fontSize: 13, whiteSpace: 'nowrap' }}>{suo.nome} ›</span>
        </button>
      )}
      {kit && <FoglioKit kit={kit} onClose={() => setKit(null)} />}
    </>
  )
}

function Curva({ r }: { r: Ritenzione }) {
  const tutti = [...r.curva, ...r.normali].filter((v): v is number => v != null)
  const su = Math.max(0.4, ...tutti), giu = Math.min(-0.1, ...tutti)
  const X = (k: number) => 44 + k * 64, Y = (v: number) => 24 + ((su - v) / (su - giu)) * 78
  const linea = (v: (number | null)[]) => v.map((y, k) => (y == null ? null : `${X(k)},${Y(y)}`)).filter(Boolean).join(' ')
  const pk = r.curva[2] != null && r.curva[2] > (r.curva[1] ?? -9) ? 2 : 1
  return (
    <>
      <svg viewBox="0 0 320 130" width="100%" style={{ display: 'block', marginTop: 6 }} role="img" aria-label="Peso nelle mattine dopo una sera salata">
        <line x1="34" y1={Y(0)} x2="314" y2={Y(0)} stroke="#2a2824" strokeDasharray="3 4" />
        <g fill="#8f8a80" fontSize="10.5" style={{ fontFamily: 'var(--f-numeri)' }}><text x="0" y={Y(0) + 3}>0</text><text x="0" y={Y(su) + 3}>+{uno(su)}</text></g>
        <polyline points={linea(r.normali)} fill="none" stroke="#5d5951" strokeWidth="2" />
        <polyline points={linea(r.curva)} fill="none" stroke="#d4af37" strokeWidth="2.5" strokeLinejoin="round" />
        {r.curva.map((y, k) => (y == null ? null : <circle key={k} cx={X(k)} cy={Y(y)} r={k === pk ? 4 : 3.5} fill="#d4af37" />))}
        {r.curva[pk] != null && <text x={X(pk)} y={Y(r.curva[pk]!) - 9} fill="#ead27a" fontSize="12.5" fontWeight="600" textAnchor="middle" style={{ fontFamily: 'var(--f-numeri)' }}>{segno(r.curva[pk]!)}{uno(r.curva[pk]!)} kg</text>}
        <g fill="#8f8a80" fontSize="10.5" textAnchor="middle">{['prima', '1ª mattina', '2ª', '3ª', '4ª'].map((t, k) => <text key={t} x={X(k)} y="124">{t}</text>)}</g>
      </svg>
      <div className="row muted" style={{ gap: 12, fontSize: 11, marginTop: 2 }}>
        <span><i style={{ display: 'inline-block', width: 14, height: 3, background: 'var(--gold)', verticalAlign: 'middle' }} /> dopo una sera salata</span>
        <span><i style={{ display: 'inline-block', width: 14, height: 3, background: '#5d5951', verticalAlign: 'middle' }} /> giorni normali</span>
      </div>
    </>
  )
}

// ---------- esperimenti ----------

const ESITO: Record<EsitoProva, { t: string; c: Fiducia }> = {
  futuro: { t: 'parte domani', c: 'incerto' }, presto: { t: 'presto per dirlo', c: 'incerto' }, va: { t: 'per ora va', c: 'forte' },
  nonva: { t: 'per ora no', c: 'medio' }, pari: { t: 'per ora uguale', c: 'incerto' },
  funziona: { t: 'funziona', c: 'forte' }, peggiora: { t: 'peggiora', c: 'medio' }, uguale: { t: 'non si vede', c: 'incerto' }, rifare: { t: 'da rifare', c: 'medio' },
}
const perche = (p: StatoProva) => (p.esito === 'rifare' && p.diff != null && p.nDurante >= 4 && p.nPrima >= 4 ? ' · troppo variabile' : p.esito === 'rifare' ? ' · pochi dati' : p.diff != null ? ` · ${NOMI[p.misura].toLowerCase()} ${diffTesto(p.misura, p.diff)}` : '')

function Prove({ prove }: { prove: StatoProva[] }) {
  const [nuova, setNuova] = useState(false)
  const [aperta, setAperta] = useState<string | null>(null)
  const [esami, setEsami] = useState<Esame[]>(esamiSalvati)
  useEffect(() => { void leggiEsami().then(setEsami) }, [])
  const corso = prove.find((p) => !p.finita), finite = prove.filter((p) => p.finita)
  async function chiudi(p: StatoProva, via: boolean) {
    const prima = await db.prove.get(p.id)
    if (!prima) return
    await (via ? togliProva(p.id) : fermaProva(p))
    pushUndo(via || p.dal >= todayLocal() ? 'Esperimento tolto' : 'Esperimento fermato', () => rimettiProva(prima))
  }
  return (
    <>
      {corso && (
        <div className="card" style={{ margin: 0, padding: '12px 14px', borderColor: '#4a3e18', background: 'linear-gradient(180deg, #1d190d, #141311 70%)' }}>
          <div className="row spread"><span className="eyebrow" style={{ color: 'var(--gold)' }}>{corso.esito === 'futuro' ? `Parte il ${ggmm(corso.dal)}` : `In corso · giorno ${corso.giorno} di ${corso.giorni}`}</span><span className={`conf ${ESITO[corso.esito].c}`}>{ESITO[corso.esito].t}</span></div>
          <h3 style={{ fontSize: 18, marginTop: 5 }}>{corso.nome}</h3>
          <div className="lab-dots">{Array.from({ length: corso.giorni }, (_, i) => <span key={i} className={i < corso.giorno && corso.esito !== 'futuro' ? 'f' : ''} />)}</div>
          <Numeri p={corso} />
          <div className="muted" style={{ fontSize: 11.5, marginTop: 6, textAlign: 'center' }}>{corso.nDurante ? 'finora' : 'ancora nessuna notte'} · contro {corso.misura === 'peso' ? 'le mattine' : 'le notti'} dei {corso.giorni} giorni prima</div>
          <button className="ghost" style={{ width: '100%', marginTop: 8, padding: 8, fontSize: 13, color: 'var(--muted)' }} onClick={() => void chiudi(corso, false)}>{corso.dal >= todayLocal() ? 'Togli' : 'Ferma qui'}</button>
        </div>
      )}
      {finite.length > 0 && (
        <div className="card" style={{ margin: 0, padding: '10px 14px 4px' }}>
          <span className="eyebrow">Finiti</span>
          {finite.map((p) => (
            <div key={p.id}>
              <button className="lab-fin" aria-expanded={aperta === p.id} onClick={() => setAperta(aperta === p.id ? null : p.id)}>
                <span className="t">{p.nome}<i>{p.giorni} {p.giorni === 1 ? 'giorno' : 'giorni'} · dal {ggmmaa(p.dal)}</i></span>
                <span className={`conf ${ESITO[p.esito].c}`}>{ESITO[p.esito].t}{perche(p)}</span>
              </button>
              {aperta === p.id && (
                <div style={{ paddingBottom: 10 }}>
                  <Numeri p={p} />
                  <div className="row spread" style={{ marginTop: 6 }}>
                    <span className="muted" style={{ fontSize: 11.5 }}>{p.nDurante} {p.misura === 'peso' ? 'pesate' : 'notti'} contro {p.nPrima} prima</span>
                    <button className="chip" style={{ fontSize: 12, padding: '3px 10px' }} onClick={() => void chiudi(p, true)}>Elimina</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {esami.length > 0 && (
        <div className="card" style={{ margin: 0, padding: '11px 14px 8px' }}>
          <span className="eyebrow">Integratori ed esami</span>
          {esami.map((e) => (
            <div key={e.nome} style={{ padding: '7px 0 4px' }}>
              <div style={{ fontSize: 13.5 }}>{e.con} {e.dal && <span className="muted" style={{ fontSize: 12 }}>dal {e.dal.slice(5, 7)}.{e.dal.slice(0, 4)}</span>}</div>
              <div className="row spread" style={{ marginTop: 2 }}>
                <span className="muted" style={{ fontSize: 12 }}>{e.nome}{e.dopo ? ` · ${ggmmaa(e.dopo.data)}` : ' · nessun esame dopo'}</span>
                <span style={{ fontFamily: 'var(--f-numeri)', fontSize: 16, whiteSpace: 'nowrap' }}>{e.prima ? String(e.prima.v).replace('.', ',') : '—'} → <span className={e.stato === 'bene' ? 'lab-su' : e.stato === 'fuori' ? 'lab-giu' : ''}>{e.dopo ? String(e.dopo.v).replace('.', ',') : '—'}</span> <span className="muted" style={{ fontSize: 12 }}>{e.unita}</span></span>
              </div>
            </div>
          ))}
          <p className="muted" style={{ fontSize: 11.5, margin: '4px 0 2px', lineHeight: 1.4 }}>Cosa è cambiato nello stesso periodo. Non dice che è merito dell’integratore e non consiglia cure.</p>
        </div>
      )}
      {nuova ? <Nuova onFatto={() => setNuova(false)} /> : !corso && <button className="kit-nuovo" onClick={() => setNuova(true)}>+ Nuovo esperimento</button>}
      {!corso && !finite.length && !nuova && <p className="muted" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.45 }}>Scegli una cosa sola, la fai per 7–14 giorni, e il Lab la confronta coi giorni prima.</p>}
    </>
  )
}

function Numeri({ p }: { p: StatoProva }) {
  // La misura scelta per prima, poi le altre che hanno i dati.
  const k = [p.misura, ...(['hrv', 'profondo', 'recupero', 'sonno'] as MisuraLab[]).filter((x) => x !== p.misura)].filter((x) => x === p.misura || (p.prima[x] != null && p.durante[x] != null)).slice(0, 3)
  return (
    <div className="row" style={{ justifyContent: 'space-around', marginTop: 10, textAlign: 'center' }}>
      {k.map((x) => (
        <div key={x}>
          <div style={{ fontFamily: 'var(--f-numeri)', fontWeight: 600, fontSize: 20 }}>{p.durante[x] != null ? valore(x, p.durante[x]!) : '—'} <span className="muted" style={{ fontSize: 13 }}>vs {p.prima[x] != null ? valore(x, p.prima[x]!) : '—'}</span></div>
          <div className="muted" style={{ fontSize: 11.5 }}>{NOMI[x].replace('Sonno profondo', 'Profondo').toLowerCase().replace('hrv', 'HRV')}</div>
        </div>
      ))}
    </div>
  )
}

function Nuova({ onFatto }: { onFatto: () => void }) {
  const [nome, setNome] = useState('')
  const [misura, setMisura] = useState<MisuraLab>('sonno')
  const [giorni, setGiorni] = useState(7)
  const [domani, setDomani] = useState(false)
  const [errore, setErrore] = useState<string | null>(null)
  // Si apre in fondo alla pagina: si porta in vista, se no resta sotto la barra.
  const qui = useRef<HTMLDivElement>(null)
  useEffect(() => { qui.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, [])
  async function avvia() {
    try { await nuovaProva(nome, misura, giorni, domani ? shiftDate(todayLocal(), 1) : todayLocal()); onFatto() } catch (e) { setErrore(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <div ref={qui} className="card col" style={{ margin: 0, padding: '12px 14px', gap: 11 }}>
      <div>
        <label className="fl" htmlFor="lab-nome">Cosa provi</label>
        <input id="lab-nome" value={nome} maxLength={60} placeholder="es. Cena 3 h prima del letto" onChange={(e) => setNome(e.target.value)} />
      </div>
      <div>
        <label className="fl">Cosa guardi</label>
        <div className="row wrap" style={{ gap: 6 }}>{MISURE_LAB.map((m) => <button key={m.k} className={misura === m.k ? 'chip on' : 'chip'} onClick={() => setMisura(m.k)}>{m.nome}</button>)}</div>
      </div>
      <div className="row wrap" style={{ gap: 6, alignItems: 'center' }}>
        {[7, 10, 14].map((g) => <button key={g} className={giorni === g ? 'chip on' : 'chip'} onClick={() => setGiorni(g)}>{g} giorni</button>)}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <button className={domani ? 'chip' : 'chip on'} onClick={() => setDomani(false)}>da oggi</button>
        <button className={domani ? 'chip on' : 'chip'} onClick={() => setDomani(true)}>da domani</button>
      </div>
      {errore && <p style={{ color: '#ff8a7f', fontSize: 12.5, margin: 0 }}>{errore}</p>}
      <div className="row" style={{ gap: 8 }}>
        <button className="primary" style={{ flex: 1, fontSize: 14, padding: '10px 12px' }} disabled={!nome.trim()} onClick={() => void avvia()}>Avvia</button>
        <button style={{ fontSize: 14, padding: '10px 14px' }} onClick={onFatto}>Annulla</button>
      </div>
      <p className="muted" style={{ fontSize: 11.5, margin: 0, lineHeight: 1.4 }}>Una cosa sola alla volta: con due insieme non si capisce quale funziona. Il resto tienilo come sempre.</p>
    </div>
  )
}
