// I kit, dal tasto in Oggi alla fine: l'elenco, la modifica, la giornata di
// quello in corso e il prima/dopo. I conti stanno in db/kit.

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { getUser, upsertNutrition } from '../db/repo'
import { STEPS } from '../db/habits'
import {
  SEZIONI, aggiornaFiniti, avviaKit, differenza, elencoKit, elencoUsi, eliminaKit, fermaKit, giornoKit, giudicaUso, giudizioDi,
  inCorso, kitAttivo, kitDaChiudere, kitNuovo, mettiModelli, pariKit, proposta, riassuntoUsi, rimandaProposta, rimettiKit, rimettiUso, salvaKit,
  segnaVoce, testoDiff, testoValore, testoVoce, ultimoGiorno, voceNuova, type Proposta,
} from '../db/kit'
import { GiornataCorpo, Statua } from './KitCorpo'
import { useBloccoScroll, useIndietro } from './useBloccoScroll'
import { pushUndo } from '../util/undo'
import { parseNum } from '../util/validate'
import { daysBetween, shiftDate, todayLocal } from '../util/date'
import type { DatoKit, Kit, KitUso, MisuraKit, SezioneKit, ValoriKit, VoceKit } from '../db/schema'

// ---------- pezzi ----------

const DISEGNI: Record<Kit['icona'], string> = {
  goccia: 'M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z',
  luna: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
  foglia: 'M5 19c0-9 5-14 14-14 0 9-5 14-14 14zM5 19l7-7',
  cuore: 'M12 20s-7-4.6-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.4-7 10-7 10z',
  valigia: 'M4 8.5h16v11H4zM9 8.5V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2.5M12 11.5v5M9.5 14h5',
}
const ICONE = Object.keys(DISEGNI) as Kit['icona'][]

function Ico({ quale, lato = 17 }: { quale: Kit['icona']; lato?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={lato} height={lato} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', display: 'block' }} aria-hidden="true">
      <path d={DISEGNI[quale] ?? DISEGNI.valigia} />
    </svg>
  )
}

const GG = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab']
const gm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`
const gg = (d: string) => `${GG[new Date(d + 'T12:00:00').getDay()]} ${gm(d)}`
const periodo = (u: KitUso) => (u.giorni === 1 ? gm(u.dal) : `${u.dal.slice(0, 7) === ultimoGiorno(u).slice(0, 7) ? u.dal.slice(8, 10) : gm(u.dal)}–${gm(ultimoGiorno(u))}`)
const giorniDi = (k: Pick<Kit, 'giorniMin' | 'giorniMax'>) => (k.giorniMin === k.giorniMax ? `${k.giorniMax} ${k.giorniMax === 1 ? 'giorno' : 'giorni'}` : `${k.giorniMin}–${k.giorniMax} giorni`)
const virgola = (n: number) => String(n).replace('.', ',')
const unDec = (n: number) => n.toFixed(1).replace('.', ',')
/** Scendere e' bene per peso, vita e battito; salire per HRV e sonno. */
const ESITI = { si: 'Ha funzionato', poco: 'Ha funzionato poco', no: 'Non si vede' } as const
const CAMPI: { k: keyof ValoriKit; nome: string; giu?: boolean }[] = [
  { k: 'peso', nome: 'Peso a digiuno', giu: true }, { k: 'vita', nome: 'Vita (ombelico)', giu: true },
  { k: 'fc', nome: 'Battito a riposo', giu: true }, { k: 'hrv', nome: 'HRV' }, { k: 'sonno', nome: 'Sonno' },
]
const bene = (k: keyof ValoriKit, d: number) => (d === 0 ? undefined : (CAMPI.find((c) => c.k === k)?.giu ? d < 0 : d > 0) ? 'var(--good)' : '#ff8a7f')

// ---------- in Oggi ----------

/** Il tasto accanto alla data, alto come gli altri due. */
export function TastoKit({ onApri }: { onApri: () => void }) {
  const attivo = useLiveQuery(() => kitAttivo(), [])
  return (
    <button onClick={onApri} aria-label={attivo ? `Kit ${attivo.kit.nome} in corso` : 'I tuoi kit'} className={attivo ? 'tasto-kit on' : 'tasto-kit'}>
      <Ico quale={attivo?.kit.icona ?? 'valigia'} lato={22} />
      <span>kit</span>
    </button>
  )
}

/** Sotto il coach: il kit in corso, oppure la proposta coi suoi motivi. */
export function CardKit({ onApri }: { onApri: (kit?: string, uso?: string) => void }) {
  const oggi = todayLocal()
  const attivo = useLiveQuery(() => kitAttivo(), [])
  const g = useLiveQuery(async () => (attivo && attivo.dal <= oggi ? giornoKit(attivo, oggi) : null), [attivo, oggi])
  const [via, setVia] = useState(0)
  const prop = useLiveQuery<Proposta | null>(() => proposta(), [via])
  const finito = useLiveQuery(() => kitDaChiudere(oggi), [oggi])

  if (attivo) {
    const n = daysBetween(attivo.dal, oggi) + 1
    return (
      <button className="card kit-oggi" onClick={() => onApri()}>
        <span style={{ color: 'var(--gold)' }}><Ico quale={attivo.kit.icona} /></span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <b>Kit {attivo.kit.nome}</b>
          <span className="muted"> · {n < 1 ? 'parte domani' : `giorno ${n} di ${attivo.giorni}`}</span>
        </span>
        {g && <span className="num-k">{g.fatte}/{g.totali}</span>}
        <span style={{ color: 'var(--faint)' }}>›</span>
      </button>
    )
  }
  if (finito) {
    return (
      <button className="card kit-oggi" onClick={() => onApri(undefined, finito.id)}>
        <span style={{ color: 'var(--gold)' }}><Ico quale={finito.kit.icona} /></span>
        <span style={{ flex: 1, minWidth: 0 }}><b>{finito.kit.nome}</b><span className="muted"> finito: com’è andata</span></span>
        <span style={{ color: 'var(--faint)' }}>›</span>
      </button>
    )
  }
  if (!prop) return null
  const pronto = prop.kit && !prop.kit.bozza && prop.kit.corpo ? prop.kit : null
  const avvia = () => void avviaKit(pronto!, pronto!.giorniMax, oggi).then((id) => onApri(undefined, id), () => onApri(pronto!.id))
  return (
    <div className="card kit-prop">
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <Statua kg={prop.su} alta={200} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ fontSize: 19, lineHeight: 1.2 }}>Stai trattenendo liquidi</h2>
          <div className="num" style={{ fontSize: 38, lineHeight: 1, color: '#ead27a', marginTop: 9 }}>+{unDec(prop.su)} <span style={{ fontSize: 19 }}>kg</span></div>
          <p>{prop.quando.charAt(0).toUpperCase() + prop.quando.slice(1)} sera: <b>{prop.cena}</b>. Eri {unDec(prop.prima)}, stamattina {unDec(prop.adesso)}.</p>
          {pronto?.nota && <p><b>{pronto.giorniMax === 1 ? 'Un giorno' : pronto.giorniMax === 2 ? 'Due giorni' : `${pronto.giorniMax} giorni`} così:</b> {pronto.nota}</p>}
          <p>{prop.altre ?? 'Poi torni al piano normale.'}</p>
        </div>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <button className="primary" style={{ flex: 1, padding: '9px 12px', fontSize: 14 }} onClick={() => (pronto ? avvia() : onApri(prop.kit?.id))}>
          {pronto ? `Avvia ${pronto.nome}` : prop.kit ? `${prop.kit.bozza ? 'Vedi' : 'Apri'} kit ${prop.kit.nome}` : 'Vedi i kit'}
        </button>
        <button style={{ padding: '9px 14px', fontSize: 14 }} onClick={() => { rimandaProposta(); setVia((x) => x + 1) }}>Non ora</button>
      </div>
    </div>
  )
}

/** In Cibo, solo nei giorni del kit: quello che riguarda il mangiare. */
export function StrisciaKit({ data }: { data: string }) {
  const [apri, setApri] = useState(false)
  const uso = useLiveQuery(async () => (await elencoUsi()).find((u) => u.dal <= data && ultimoGiorno(u) >= data) ?? null, [data])
  const g = useLiveQuery(async () => (uso ? giornoKit(uso, data) : null), [uso, data])
  if (!uso || !g) return null
  const pasti = g.voci.filter((x) => x.voce.sezione === 'pasti')
  const acqua = uso.kit.litri && g.acqua?.obiettivo != null ? [`acqua ${virgola(g.acqua.obiettivo)} L`] : []
  const righe = [...pasti.map((x) => testoVoce(x.voce).toLowerCase()), ...acqua]
  return (
    <>
      <button className="card kit-oggi" style={{ margin: 0 }} onClick={() => setApri(true)}>
        <span style={{ color: 'var(--gold)' }}><Ico quale={uso.kit.icona} /></span>
        <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 1.35 }}>
          <b>Kit {uso.kit.nome}</b>
          <span className="muted">{righe.length ? ` · ${righe.join(' · ')}` : ''}</span>
        </span>
        <span className="num-k">{g.fatte}/{g.totali}</span>
      </button>
      {apri && <FoglioKit uso={uso.id} onClose={() => setApri(false)} />}
    </>
  )
}

// ---------- il foglio ----------

type Vista = { v: 'elenco' } | { v: 'modifica'; kit: Kit } | { v: 'uso'; id: string }

/** A tutto schermo, sopra la pagina. Il tasto indietro torna di un passo, poi chiude. */
export function FoglioKit({ onClose, kit, uso }: { onClose: () => void; kit?: string; uso?: string }) {
  const [vista, setVista] = useState<Vista>(uso ? { v: 'uso', id: uso } : { v: 'elenco' })
  const [pronto, setPronto] = useState(false)
  useEffect(() => {
    void (async () => { await mettiModelli(); await aggiornaFiniti(); setPronto(true); void pariKit(true) })()
  }, [])
  const indietro = () => (vista.v === 'elenco' || uso ? onClose() : setVista({ v: 'elenco' }))
  useIndietro(indietro)
  useBloccoScroll()
  const corpo = useLiveQuery(async () => (vista.v === 'uso' ? (await elencoUsi()).find((x) => x.id === vista.id && x.kit.corpo) ?? null : null), [vista])
  const titolo = corpo ? corpo.kit.nome : vista.v === 'modifica' ? (vista.kit.nome || 'Nuovo kit') : vista.v === 'uso' ? 'Kit' : 'I tuoi kit'
  return createPortal(
    <div className="foglio-p slide-up" role="dialog" aria-label={titolo}>
      <div className="foglio-p-barra">
        <button className="foglio-p-indietro" style={titolo.length > 18 ? { width: 70 } : undefined} onClick={indietro}>‹ {vista.v === 'elenco' || uso ? 'Chiudi' : 'Kit'}</button>
        <span className="foglio-p-titolo" style={titolo.length > 18 ? { fontSize: 17 } : undefined}>{titolo}</span>
        <span style={{ width: titolo.length > 18 ? 58 : 86, flex: 'none' }} />
      </div>
      <div className={corpo ? 'foglio-p-corpo kc-foglio' : 'foglio-p-corpo'} key={vista.v === 'uso' ? vista.id : vista.v}>
        {!pronto ? null
          : vista.v === 'modifica' ? <Modifica iniziale={vista.kit} onFatto={() => setVista({ v: 'elenco' })} />
            : vista.v === 'uso' ? <Uso id={vista.id} onModifica={(k) => setVista({ v: 'modifica', kit: k })} onApri={(id) => setVista({ v: 'uso', id })} onVia={() => setVista({ v: 'elenco' })} onChiudi={onClose} />
              : <Elenco scelto={kit} onModifica={(k) => setVista({ v: 'modifica', kit: k })} onUso={(id) => setVista({ v: 'uso', id })} />}
      </div>
    </div>,
    document.body,
  )
}

function Elenco({ scelto, onModifica, onUso }: { scelto?: string; onModifica: (k: Kit) => void; onUso: (id: string) => void }) {
  const oggi = todayLocal()
  const dati = useLiveQuery(() => Promise.all([elencoKit(), elencoUsi(), db.habits.where('key').equals(STEPS).first()]), [])
  const [aperto, setAperto] = useState<string | null>(scelto ?? null)
  const [giorni, setGiorni] = useState<number | null>(null)
  const [domani, setDomani] = useState(false)
  const [errore, setErrore] = useState<string | null>(null)
  if (!dati) return null
  const [kit, usi, passi] = dati
  const attivo = usi.filter((u) => inCorso(u, oggi)).pop() ?? null
  const finiti = usi.filter((u) => !inCorso(u, oggi)).reverse()

  async function avvia(k: Kit) {
    try { onUso(await avviaKit(k, giorni ?? k.giorniMin, domani ? shiftDate(oggi, 1) : oggi)) }
    catch (e) { setErrore(e instanceof Error ? e.message : String(e)) }
  }
  const tocca = (k: Kit) => { setAperto(aperto === k.id ? null : k.id); setGiorni(null); setDomani(false); setErrore(null) }

  return (
    <div className="col" style={{ gap: 9 }}>
      <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45 }}>
        Giornate pronte per quando serve. Le scrivi tu, qui o nel Cockpit: l’app non mette dosi e non ne avvia nessuna da sola.
      </p>
      {attivo && (
        <button className="card kit-oggi on" onClick={() => onUso(attivo.id)}>
          <span style={{ color: 'var(--gold)' }}><Ico quale={attivo.kit.icona} /></span>
          <span style={{ flex: 1, minWidth: 0 }}><b>{attivo.kit.nome}</b><span className="muted"> · {attivo.dal > oggi ? 'parte domani' : `in corso, giorno ${daysBetween(attivo.dal, oggi) + 1} di ${attivo.giorni}`}</span></span>
          <span style={{ color: 'var(--gold)' }}>Apri ›</span>
        </button>
      )}
      {kit.map((k) => {
        const on = aperto === k.id, r = riassuntoUsi(usi, k, oggi), n = k.voci.length + (k.acqua ? 1 : 0)
        const quanti = Array.from({ length: k.giorniMax - k.giorniMin + 1 }, (_, i) => k.giorniMin + i)
        return (
          <div key={k.id} className={on ? 'rc-kit on' : 'rc-kit'}>
            <button className="rc-testa" aria-expanded={on} onClick={() => tocca(k)}>
              <span style={{ color: 'var(--gold)' }}><Ico quale={k.icona} /></span>
              <span className="rc-nome">{k.nome}</span>
              {k.bozza && <span className="bozza">bozza da rivedere</span>}
              <span style={{ color: 'var(--faint)', marginLeft: 'auto' }}>{on ? '▴' : '▾'}</span>
            </button>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              {giorniDi(k)} · {n} {n === 1 ? 'voce' : 'voci'} · {r.testo}
              {r.media != null && k.misura && <> · {r.volte > 1 ? 'in media ' : ''}<b style={{ color: bene(k.misura, r.media) }}>{testoDiff(k.misura, r.media)}</b></>}
            </div>
            {on && (
              <>
                <div style={{ marginTop: 5 }}>
                  {k.acqua && <span className="mini-k">{k.litri ? `acqua ${[k.litri.ON != null ? `${virgola(k.litri.ON)} L ON` : '', k.litri.OFF != null ? `${virgola(k.litri.OFF)} L OFF` : ''].filter(Boolean).join(', ')}` : 'acqua del piano'}</span>}
                  {k.voci.map((x) => <span key={x.id} className="mini-k">{testoVoce(x, passi?.target)}{x.solo ? <b style={{ color: 'var(--gold)' }}> {x.solo}</b> : null}</span>)}
                </div>
                {k.nota && <p className="muted" style={{ fontSize: 12.5, margin: '8px 0 0', fontStyle: 'italic' }}>{k.nota}</p>}
                {!k.bozza && !attivo && (
                  <div className="row wrap" style={{ gap: 6, marginTop: 11, alignItems: 'center' }}>
                    <button className={domani ? 'chip' : 'chip on'} onClick={() => setDomani(false)}>da oggi</button>
                    <button className={domani ? 'chip on' : 'chip'} onClick={() => setDomani(true)}>da domani</button>
                    {quanti.length > 1 && <span className="muted" style={{ fontSize: 12, marginLeft: 4 }}>giorni</span>}
                    {quanti.length > 1 && quanti.map((q) => <button key={q} className={(giorni ?? k.giorniMin) === q ? 'chip on' : 'chip'} onClick={() => setGiorni(q)}>{q}</button>)}
                  </div>
                )}
                {k.corpo && <p style={{ color: 'var(--faint)', fontSize: 10.5, margin: '8px 0 0' }}>Corpo: Z-Anatomy / BodyParts3D, CC BY-SA 4.0</p>}
                {errore && <p style={{ color: '#ff8a7f', fontSize: 12.5, margin: '8px 0 0' }}>{errore}</p>}
                <div className="row" style={{ gap: 8, marginTop: 10 }}>
                  {k.bozza
                    ? <button className="primary" style={{ flex: 1, padding: '9px 12px', fontSize: 14 }} onClick={() => onModifica(k)}>Rivedi e salva</button>
                    : (
                      <>
                        <button className="primary" disabled={!!attivo} style={{ flex: 1, padding: '9px 12px', fontSize: 14 }} onClick={() => void avvia(k)}>
                          {attivo ? 'Ce n’è già uno in corso' : 'Avvia'}
                        </button>
                        <button style={{ padding: '9px 14px', fontSize: 14 }} onClick={() => onModifica(k)}>Modifica</button>
                      </>
                    )}
                </div>
              </>
            )}
          </div>
        )
      })}
      <button className="kit-nuovo" onClick={() => onModifica(kitNuovo())}>+ Nuovo kit</button>
      {finiti.length > 0 && (
        <div className="card" style={{ margin: '4px 0 0', padding: '10px 14px 4px' }}>
          <span className="eyebrow">Le volte passate</span>
          {finiti.slice(0, 12).map((u) => {
            const e = giudizioDi(u), d = u.kit.misura ? differenza(u, u.kit.misura) : null
            return (
              <button key={u.id} className="riga-uso" onClick={() => onUso(u.id)}>
                <span style={{ flex: 1, minWidth: 0 }}><b>{u.kit.nome}</b><span className="muted"> · {periodo(u)}{u.perche ? ` · ${u.perche}` : ''}</span></span>
                <span style={{ fontSize: 12, color: e?.e === 'si' ? 'var(--good)' : 'var(--muted)' }}>{d != null && u.kit.misura ? testoDiff(u.kit.misura, d) : e ? ESITI[e.e].toLowerCase() : '—'}</span>
                <span style={{ color: 'var(--faint)' }}>›</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------- la giornata, e poi il prima/dopo ----------

function Uso({ id, onModifica, onApri, onVia, onChiudi }: { id: string; onModifica: (k: Kit) => void; onApri: (id: string) => void; onVia: () => void; onChiudi: () => void }) {
  const oggi = todayLocal()
  const u = useLiveQuery(async () => (await elencoUsi()).find((x) => x.id === id) ?? null, [id])
  const [guarda, setGuarda] = useState(false)
  if (u === undefined) return null
  if (!u) return <p className="muted">Questo kit non c’è più.</p>
  if (u.kit.corpo) return <GiornataCorpo u={u} onVia={onVia} onChiudi={onChiudi} />
  if (inCorso(u, oggi) || guarda) return <Giornata u={u} onVia={onVia} onDopo={guarda ? () => setGuarda(false) : undefined} />
  return <Dopo u={u} onModifica={onModifica} onApri={onApri} onGiorni={() => setGuarda(true)} />
}

function Giornata({ u, onVia, onDopo }: { u: KitUso; onVia: () => void; onDopo?: () => void }) {
  const oggi = todayLocal()
  const giorni = Array.from({ length: u.giorni }, (_, i) => shiftDate(u.dal, i))
  const [giorno, setGiorno] = useState(giorni.includes(oggi) ? oggi : giorni[0])
  const dati = useLiveQuery(() => Promise.all([giornoKit(u, giorno), db.habits.where('key').equals(STEPS).first()]), [u, giorno])
  if (!dati) return null
  const [g, passi] = dati
  const n = giorni.indexOf(giorno) + 1, presto = giorno > oggi
  const bevi = (l: number) => void upsertNutrition(giorno, { water: Math.max(0, Math.round((g.acqua!.litri + l) * 100) / 100) })
  const ferma = async () => {
    await fermaKit(u, oggi)
    pushUndo(u.dal >= oggi ? 'Kit tolto' : 'Kit fermato', () => rimettiUso(u))
    if (u.dal >= oggi) onVia()
  }
  return (
    <>
      <div className="row" style={{ gap: 8, color: 'var(--gold)' }}><Ico quale={u.kit.icona} lato={20} /><h2 style={{ fontSize: 21, color: 'var(--text)' }}>{u.kit.nome}</h2></div>
      <div className="row spread" style={{ marginTop: 6 }}>
        <span className="muted" style={{ fontSize: 12.5 }}>{presto ? `parte ${gg(u.dal)}` : <>Giorno <b style={{ color: 'var(--text)' }}>{n}</b> di {u.giorni} · {gg(giorno)}</>}</span>
        <span className="num-k" style={{ fontSize: 16 }}>{g.fatte}/{g.totali} <span className="muted" style={{ fontFamily: 'var(--f-testo)', fontSize: 11.5, fontWeight: 400 }}>fatte</span></span>
      </div>
      <div className="barra-k"><div style={{ width: `${g.totali ? (g.fatte / g.totali) * 100 : 0}%` }} /></div>
      {giorni.length > 1 && (
        <div className="row" style={{ gap: 6, marginBottom: 8 }}>
          {giorni.map((d, i) => <button key={d} className={d === giorno ? 'chip on' : 'chip'} disabled={d > oggi && d !== giorno} onClick={() => setGiorno(d)}>Giorno {i + 1}</button>)}
        </div>
      )}
      {g.acqua && (
        <div className="card" style={{ margin: '0 0 4px', padding: '9px 12px' }}>
          <div className="row" style={{ gap: 9 }}>
            <span style={{ color: 'var(--cardio)' }}><Ico quale="goccia" lato={15} /></span>
            <span style={{ fontFamily: 'var(--f-numeri)', fontWeight: 600, fontSize: 21, whiteSpace: 'nowrap' }}>{virgola(g.acqua.litri)} <span className="muted" style={{ fontSize: 14 }}>{g.acqua.obiettivo != null ? `/ ${virgola(g.acqua.obiettivo)} L` : 'L'}</span></span>
            <span className="barra-k" style={{ flex: 1, margin: 0, height: 6 }}><span style={{ display: 'block', height: '100%', background: 'var(--cardio)', width: `${g.acqua.obiettivo ? Math.min(100, (g.acqua.litri / g.acqua.obiettivo) * 100) : 0}%` }} /></span>
            <button className="btn-k" disabled={presto} onClick={() => bevi(0.25)}>+250</button>
            <button className="btn-k" disabled={presto} onClick={() => bevi(0.5)}>+500</button>
          </div>
        </div>
      )}
      {SEZIONI.filter((s) => g.voci.some((x) => x.voce.sezione === s.k)).map((s) => (
        <div key={s.k}>
          <div className="sez-k">{s.nome}</div>
          {g.voci.filter((x) => x.voce.sezione === s.k).map((x) => (
            <button key={x.voce.id} className="it-k" role="checkbox" aria-checked={x.fatta} disabled={presto || x.daDati}
              onClick={() => void segnaVoce(u.id, giorno, x.voce.id, !x.fatta)}>
              <span className={x.fatta ? 'spunta-i si' : 'spunta-i'} />
              <span className="t">{testoVoce(x.voce, passi?.target)}{(x.voce.sotto || x.testo) && <i>{[x.voce.sotto, x.testo].filter(Boolean).join(' · ')}</i>}</span>
              {x.perc != null && !x.fatta ? <span className="num-k" style={{ fontSize: 14 }}>{x.perc}%</span> : x.daDati ? <span className="auto-k">dai dati</span> : null}
            </button>
          ))}
        </div>
      ))}
      {u.kit.nota && (<><div className="sez-k">Nota tua</div><p className="muted" style={{ fontSize: 13, margin: '4px 0 0', whiteSpace: 'pre-wrap', fontStyle: 'italic' }}>{u.kit.nota}</p></>)}
      <p className="muted" style={{ fontSize: 11.5, margin: '14px 0 0', lineHeight: 1.4 }}>Le voci «dai dati» si spuntano da sole da Cibo, passi, WHOOP e Integrazione. L’acqua è la stessa di Cibo. La seduta resta quella della scheda.</p>
      {onDopo
        ? <button className="ghost" style={{ width: '100%', marginTop: 12 }} onClick={onDopo}>‹ Prima e dopo</button>
        : <button className="ghost" style={{ width: '100%', marginTop: 12, color: 'var(--muted)' }} onClick={() => void ferma()}>{u.dal >= oggi ? 'Togli il kit' : 'Ferma qui'}</button>}
    </>
  )
}

function Dopo({ u, onModifica, onApri, onGiorni }: { u: KitUso; onModifica: (k: Kit) => void; onApri: (id: string) => void; onGiorni: () => void }) {
  const oggi = todayLocal()
  const dati = useLiveQuery(() => Promise.all([elencoUsi(), elencoKit()]), [])
  const [errore, setErrore] = useState<string | null>(null)
  if (!dati) return null
  const [usi, tutti] = dati
  const kit = tutti.find((k) => k.id === u.kitId)
  const righe = CAMPI.filter((c) => u.prima?.[c.k] != null || u.dopo?.[c.k] != null)
  const e = giudizioDi(u), k = u.kit.misura
  const volte = k ? usi.filter((x) => x.kitId === u.kitId && !inCorso(x, oggi) && differenza(x, k) != null).slice(-6) : []
  const max = Math.max(...volte.map((x) => Math.abs(differenza(x, k!)!)), 0.1)
  const attesa = k && differenza(u, k) == null
  async function rifai() {
    if (!kit) return
    try { onApri(await avviaKit(kit, u.giorni, oggi)) } catch (x) { setErrore(x instanceof Error ? x.message : String(x)) }
  }
  return (
    <>
      <div className="row" style={{ gap: 8, color: 'var(--gold)' }}><Ico quale={u.kit.icona} lato={20} /><h2 style={{ fontSize: 21, color: 'var(--text)' }}>Kit finito</h2></div>
      <button className="lnk-k" onClick={onGiorni}>{u.kit.nome} · {periodo(u)} · {u.giorni} {u.giorni === 1 ? 'giorno' : 'giorni'}{u.totali ? <> · fatte <b style={{ color: 'var(--text)' }}>{u.fatte}/{u.totali}</b> voci</> : ''} ›</button>
      {u.perche && <div className="muted" style={{ fontSize: 12.5 }}>dopo: {u.perche}</div>}

      <div className="card" style={{ margin: '12px 0 10px', padding: '8px 14px' }}>
        <span className="eyebrow">Prima → dopo</span>
        {righe.length === 0 && <p className="muted" style={{ fontSize: 13, margin: '6px 0' }}>Mancano i dati: serve la pesata della mattina dopo, o le notti WHOOP.</p>}
        {righe.map((c) => {
          const a = u.prima?.[c.k], b = u.dopo?.[c.k], d = differenza(u, c.k)
          return (
            <div key={c.k} className="pd-k">
              <span>{c.nome}</span>
              <span className="v">{a != null ? testoValore(c.k, a) : '—'} → {b != null ? testoValore(c.k, b) : '—'}</span>
              <span className="d" style={{ color: d != null ? bene(c.k, d) : 'var(--faint)' }}>{d != null ? testoDiff(c.k, d) : ''}</span>
            </div>
          )
        })}
      </div>

      <div className="card" style={{ margin: '0 0 10px', padding: '12px 14px', ...(e?.e === 'si' ? { borderColor: '#24552f', background: 'linear-gradient(180deg, #0f1d12, #141311 70%)' } : {}) }}>
        <span className="eyebrow" style={e?.e === 'si' ? { color: 'var(--good)' } : undefined}>Com’è andata</span>
        <div style={{ fontFamily: 'var(--f-titoli)', fontSize: 21, fontWeight: 700, marginTop: 4 }}>{e ? ESITI[e.e] : attesa ? 'Non si sa ancora' : 'Dillo tu'}</div>
        <p className="muted" style={{ fontSize: 12.5, margin: '4px 0 8px' }}>
          {e?.tuo ? 'L’hai detto tu.' : e ? `Lo dice ${k === 'peso' ? 'il peso' : k === 'sonno' ? 'il sonno' : 'l’HRV'}. Se per te è diverso, correggi.` : attesa ? 'Mancano dei dati. Puoi dirlo tu.' : 'Questo kit non ha un numero che lo misura.'}
        </p>
        <div className="row" style={{ gap: 6 }}>
          {(['si', 'poco', 'no'] as const).map((x) => (
            <button key={x} className={e?.e === x ? 'chip on' : 'chip'} style={{ flex: 1, padding: '6px 4px' }} onClick={() => void giudicaUso(u.id, u.giudizio === x ? undefined : x)}>{x === 'si' ? 'Sì' : x === 'poco' ? 'Poco' : 'No'}</button>
          ))}
        </div>
        {volte.length > 1 && (
          <>
            <div className="row" style={{ alignItems: 'flex-end', gap: 10, height: 82, padding: '12px 4px 0' }}>
              {volte.map((x) => {
                const d = differenza(x, k!)!
                return (
                  <div key={x.id} style={{ flex: 1, textAlign: 'center' }}>
                    <div style={{ height: Math.max(3, (Math.abs(d) / max) * 48), borderRadius: '5px 5px 0 0', background: bene(k!, d) ?? 'var(--surface-3)', opacity: x.id === u.id ? 1 : 0.5 }} />
                    <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>{gm(x.dal)}</div>
                  </div>
                )
              })}
            </div>
            <div className="muted" style={{ textAlign: 'center', marginTop: 4, fontSize: 11.5 }}>le {volte.length} volte: {volte.map((x) => testoDiff(k!, differenza(x, k!)!)).join(' · ')}</div>
          </>
        )}
      </div>
      {errore && <p style={{ color: '#ff8a7f', fontSize: 12.5 }}>{errore}</p>}
      {kit && (
        <div className="row" style={{ gap: 8 }}>
          <button className="primary" style={{ flex: 1, fontSize: 14 }} onClick={() => void rifai()}>Rifallo da oggi</button>
          <button style={{ flex: 1, fontSize: 14 }} onClick={() => onModifica(kit)}>Modifica il kit</button>
        </div>
      )}
      <p className="muted" style={{ fontSize: 11.5, margin: '10px 0 0', lineHeight: 1.4 }}>Peso e vita: la mattina in cui sei partito e quella dopo la fine. Battito, HRV e sonno: media delle 3 notti prima e delle notti del kit.</p>
    </>
  )
}

// ---------- la modifica ----------

const DATI: { d: DatoKit; testo: string; sezione: SezioneKit; nota: string }[] = [
  { d: 'pesata', testo: 'Peso a digiuno', sezione: 'mattino', nota: 'dalla pesata del giorno' },
  { d: 'sale', testo: 'Sale aggiunto', sezione: 'pasti', nota: 'massimo g · da Cibo' },
  { d: 'cena', testo: 'Cena', sezione: 'pasti', nota: 'entro le · dall’ora del pasto' },
  { d: 'integratori', testo: 'I tuoi di sempre', sezione: 'integratori', nota: 'da Integrazione' },
  { d: 'passi', testo: 'Passi', sezione: 'movimento', nota: 'almeno · vuoto = il tuo obiettivo' },
  { d: 'sudore', testo: 'Cardio leggero', sezione: 'movimento', nota: 'almeno minuti · dal cardio registrato, o la spunti tu' },
  { d: 'seduta', testo: 'La tua seduta', sezione: 'movimento', nota: 'dall’allenamento, o la spunti tu' },
  { d: 'letto', testo: 'A letto', sezione: 'movimento', nota: 'entro le · da WHOOP' },
  { d: 'sonno', testo: 'Ore di sonno', sezione: 'movimento', nota: 'almeno · da WHOOP' },
]
const MISURE: { k: MisuraKit | undefined; nome: string }[] = [{ k: 'peso', nome: 'Peso' }, { k: 'sonno', nome: 'Sonno' }, { k: 'hrv', nome: 'HRV' }, { k: undefined, nome: 'Lo dico io' }]

function Modifica({ iniziale, onFatto }: { iniziale: Kit; onFatto: () => void }) {
  const [k, setK] = useState<Kit>(iniziale)
  const [scelta, setScelta] = useState<SezioneKit | null>(null)
  const utente = useLiveQuery(getUser, [])
  const nuovo = useLiveQuery(async () => !(await db.kit.get(iniziale.id)), [iniziale.id])
  const cambia = (p: Partial<Kit>) => setK((x) => ({ ...x, ...p }))
  const voce = (id: string, p: Partial<VoceKit>) => setK((x) => ({ ...x, voci: x.voci.map((y) => (y.id === id ? { ...y, ...p } : y)) }))
  const aggiungi = (sezione: SezioneKit, d?: typeof DATI[number]) => {
    setK((x) => ({ ...x, voci: [...x.voci, { ...voceNuova(sezione), ...(d ? { testo: d.testo, dato: d.d } : {}) }] }))
    setScelta(null)
  }
  const usati = useMemo(() => new Set(k.voci.filter((x) => !x.solo).map((x) => x.dato).filter(Boolean)), [k.voci])
  const vuoto = !k.nome.trim() || (!k.voci.some((x) => x.testo.trim()) && !k.acqua)
  if (utente === undefined) return null

  return (
    <div className="col" style={{ gap: 11 }}>
      {k.bozza && <p className="bozza-p">È una bozza: i numeri mancano apposta, li metti tu. Finché non la salvi non si può avviare.</p>}
      <div>
        <label className="fl" htmlFor="kit-nome">Nome</label>
        <input id="kit-nome" value={k.nome} maxLength={30} placeholder="es. Viaggio" onChange={(e) => cambia({ nome: e.target.value })} />
      </div>
      <div className="row" style={{ gap: 7 }} role="radiogroup" aria-label="Disegno">
        {ICONE.map((i) => <button key={i} role="radio" aria-checked={k.icona === i} aria-label={i} className={k.icona === i ? 'ico-k on' : 'ico-k'} onClick={() => cambia({ icona: i })}><Ico quale={i} lato={19} /></button>)}
      </div>
      <div className="row spread">
        <span style={{ fontSize: 14 }}>Quanti giorni</span>
        <span className="row" style={{ gap: 6 }}>
          <span className="muted" style={{ fontSize: 12 }}>da</span>
          <Passo n={k.giorniMin} onN={(n) => cambia({ giorniMin: n, giorniMax: Math.max(n, k.giorniMax) })} nome="Giorni, minimo" />
          <span className="muted" style={{ fontSize: 12 }}>a</span>
          <Passo n={k.giorniMax} onN={(n) => cambia({ giorniMax: n, giorniMin: Math.min(n, k.giorniMin) })} nome="Giorni, massimo" />
        </span>
      </div>
      <div className="row spread">
        <span style={{ fontSize: 14 }}>Acqua<span className="muted" style={{ display: 'block', fontSize: 12 }}>il bicchiere di Cibo, con l’obiettivo del tuo piano</span></span>
        <button role="switch" aria-checked={k.acqua} aria-label="Acqua" className={k.acqua ? 'interruttore on' : 'interruttore'} onClick={() => cambia({ acqua: !k.acqua })}><span /></button>
      </div>

      {k.acqua && (
        <div className="row" style={{ gap: 8 }}>
          <span className="muted" style={{ fontSize: 12.5, flex: 1 }}>Litri diversi dal piano</span>
          {(['ON', 'OFF'] as const).map((t) => <Litri key={t} nome={t} n={k.litri?.[t]} onN={(n) => { const l = { ...k.litri, [t]: n }; cambia({ litri: l.ON == null && l.OFF == null ? undefined : l }) }} />)}
        </div>
      )}

      {SEZIONI.map((s) => (
        <div key={s.k}>
          <div className="sez-k" style={{ marginTop: 2 }}>{s.nome}</div>
          {k.voci.filter((x) => x.sezione === s.k).map((x) => <RigaVoce key={x.id} x={x} onCambia={(p) => voce(x.id, p)} onVia={() => setK((y) => ({ ...y, voci: y.voci.filter((z) => z.id !== x.id) }))} />)}
          {scelta === s.k ? (
            <div className="row wrap" style={{ gap: 6, padding: '8px 0 2px' }}>
              <button className="chip on" onClick={() => aggiungi(s.k)}>scritta da te</button>
              {DATI.filter((d) => d.sezione === s.k && !usati.has(d.d)).map((d) => <button key={d.d} className="chip auto" onClick={() => aggiungi(s.k, d)}>{d.testo}</button>)}
              <button className="chip" onClick={() => setScelta(null)}>✕</button>
            </div>
          ) : <button className="piu-k" onClick={() => setScelta(s.k)}>+ voce</button>}
        </div>
      ))}

      <div>
        <label className="fl" htmlFor="kit-nota">Nota tua</label>
        <textarea id="kit-nota" rows={3} value={k.nota ?? ''} placeholder="Il resto lo scrivi qui: l’app lo mostra e basta." style={{ fontSize: 14, resize: 'none' }} onChange={(e) => cambia({ nota: e.target.value })} />
      </div>
      <div>
        <label className="fl">Come si capisce se ha funzionato</label>
        <div className="row" style={{ gap: 6 }}>
          {MISURE.map((m) => <button key={m.nome} className={k.misura === m.k ? 'chip on' : 'chip'} style={{ flex: 1, padding: '6px 2px' }} onClick={() => cambia({ misura: m.k })}>{m.nome}</button>)}
        </div>
      </div>
      <button className="primary" disabled={vuoto} style={{ marginTop: 4 }} onClick={() => void salvaKit(k).then(onFatto)}>Salva</button>
      {nuovo === false && (
        <button className="ghost" style={{ color: 'var(--muted)' }} onClick={() => void eliminaKit(k.id).then(() => { pushUndo(`Kit ${iniziale.nome} eliminato`, () => rimettiKit(k.id)); onFatto() })}>Elimina il kit</button>
      )}
    </div>
  )
}

function Passo({ n, onN, nome }: { n: number; onN: (n: number) => void; nome: string }) {
  return (
    <span className="passo-k" role="group" aria-label={nome}>
      <button aria-label="meno" disabled={n <= 1} onClick={() => onN(n - 1)}>−</button><b>{n}</b><button aria-label="più" disabled={n >= 7} onClick={() => onN(n + 1)}>+</button>
    </span>
  )
}

function Litri({ nome, n, onN }: { nome: string; n?: number; onN: (n: number | undefined) => void }) {
  const [t, setT] = useState(n != null ? virgola(n) : '')
  return (
    <label className="voce-k row" style={{ gap: 6, border: 0, padding: 0, fontSize: 12.5 }}>{nome}
      <input className="n" style={{ flex: '0 0 62px' }} inputMode="decimal" placeholder="piano" value={t} aria-label={`Litri nei giorni ${nome}`} onChange={(e) => { setT(e.target.value); onN(parseNum(e.target.value, { min: 0.5, max: 12 }) ?? undefined) }} />
    </label>
  )
}

function RigaVoce({ x, onCambia, onVia }: { x: VoceKit; onCambia: (p: Partial<VoceKit>) => void; onVia: () => void }) {
  const d = DATI.find((y) => y.d === x.dato)
  const [num, setNum] = useState(x.numero != null ? virgola(x.numero) : '')
  const limiti = x.dato === 'sale' ? { min: 0, max: 30 } : x.dato === 'passi' ? { min: 500, max: 60000, int: true } : x.dato === 'sudore' ? { min: 5, max: 180, int: true } : { min: 3, max: 14 }
  return (
    <div className="voce-k">
      <div className="row" style={{ gap: 7 }}>
        <input value={x.testo} maxLength={80} placeholder="cosa fare" aria-label="Voce" onChange={(e) => onCambia({ testo: e.target.value })} />
        {(x.dato === 'sale' || x.dato === 'passi' || x.dato === 'sonno' || x.dato === 'sudore') && (
          <input className="n" inputMode="decimal" value={num} placeholder={x.dato === 'sale' ? 'g' : x.dato === 'passi' ? 'passi' : x.dato === 'sudore' ? 'min' : 'ore'} aria-label={d?.nota}
            onChange={(e) => { setNum(e.target.value); onCambia({ numero: parseNum(e.target.value, limiti) ?? undefined }) }} />
        )}
        {(x.dato === 'cena' || x.dato === 'letto') && <input className="n" type="time" value={x.ora ?? ''} aria-label={d?.nota} onChange={(e) => onCambia({ ora: e.target.value || undefined })} />}
        <button className="via-k" aria-label={`Togli ${x.testo || 'voce'}`} onClick={onVia}>✕</button>
      </div>
      <div className="row" style={{ gap: 6, marginTop: 5 }}>
        <span className="muted" style={{ fontSize: 11.5 }}>{x.solo ? 'solo nei giorni' : 'tutti i giorni, o solo'}</span>
        {(['ON', 'OFF'] as const).map((t) => <button key={t} className={x.solo === t ? 'chip on' : 'chip'} style={{ padding: '3px 10px', fontSize: 11.5 }} aria-pressed={x.solo === t} onClick={() => onCambia({ solo: x.solo === t ? undefined : t })}>{t}</button>)}
        {x.dato === 'sonno' && <><span className="muted" style={{ fontSize: 11.5, marginLeft: 'auto' }}>a letto alle</span><input className="n" type="time" value={x.ora ?? ''} aria-label="A letto alle" onChange={(e) => onCambia({ ora: e.target.value || undefined })} /></>}
      </div>
      {d ? <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>si spunta da sola: {d.nota}</div>
        : <input className="sotto" value={x.sotto ?? ''} maxLength={120} placeholder="dettagli (facoltativi)" aria-label="Dettagli" onChange={(e) => onCambia({ sotto: e.target.value })} />}
    </div>
  )
}
