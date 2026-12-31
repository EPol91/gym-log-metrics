import { useState, useEffect, useRef } from 'react'
import { getSession } from '../db/repo'
import { Cuore } from './Cuore'
import { deleteWithUndo } from '../db/trash'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { restingHrFromWhoop } from '../db/whoop'
import { addCardio, cardioOf, deleteCardio, updateCardio, getUser, listCardioPresets, addCardioTemplate, deleteCardioPreset, listMeasurements, type CardioInput } from '../db/repo'
import { computeCardioZone } from '../metrics/cardio'
import { estimateCalories, kcalCardio, kcalDaWatt, efficienza } from '../util/calories'
import { computeCardioAverages } from '../scores/cardioStats'
import { parseNum } from '../util/validate'
import { useHeartRate } from './fascia'
import { hrStartRecording, hrFlush } from '../util/heartRate'
import { useWakeLock } from '../util/wakeLock'
import { useWallTick } from '../util/useWallClock'
import { useIndietroSe } from './useBloccoScroll'
import { CardioViz } from './CardioViz'
import { FineAllenamento } from './FineAllenamento'
import { CardioRunner, type AvvioCardio } from './CardioRunner'
import type { CardioMethod, CardioType, CardioSession, CardioPreset } from '../db/schema'


/**
 * Quanto e' fresco il battito che stai guardando.
 *
 * Un numero fermo sembra un numero vivo: senza questa riga non c'era modo di
 * accorgersi che la fascia aveva smesso di parlare, e la seduta finiva con la
 * media vuota. Dice anche quanti battiti sono arrivati in tutto e quando e'
 * caduta l'ultima volta: sono i tre dati che distinguono «Android ha sospeso le
 * notifiche» da «la fascia ha smesso di trasmettere».
 */
function Freschezza({ ms, n, caduta }: { ms: number | null; n: number; caduta: number | null }) {
  useWallTick(true)
  if (ms == null) return null
  const eta = Math.round((Date.now() - ms) / 1000)
  const ora = (t: number) => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  return (
    <span className="muted" style={{ fontSize: 10, color: eta > 10 ? 'var(--fat)' : undefined }}>
      {eta <= 3 ? 'in diretta' : `fermo da ${eta}s`} · {n} battiti{caduta ? ` · caduta ${ora(caduta)}` : ''}
    </span>
  )
}

export const TYPE_LABEL: Record<CardioType, string> = {
  corsa: 'Corsa', camminata: 'Camminata', tapis: 'Tapis roulant', cyclette: 'Cyclette', ellittica: 'Ellittica', vogatore: 'Vogatore', assaultbike: 'Assault Bike',
  hiit: 'HIIT', tabata: 'Tabata', liss: 'LISS', intervalli: 'Intervalli', altro: 'Altro',
}
const TYPES = Object.keys(TYPE_LABEL) as CardioType[]
/** I sei che si usano davvero, a vista; gli altri dentro «⋯ Altro». */
const A_VISTA: CardioType[] = ['camminata', 'corsa', 'tapis', 'cyclette', 'ellittica', 'assaultbike']
const NASCOSTI = TYPES.filter((t) => !A_VISTA.includes(t))
/**
 * Il tapis roulant non ha un'emoji: lo si disegna di lato, come si riconosce —
 * il pianale lungo e spesso, il montante davanti, la console e il corrimano.
 * Del colore del testo, cosi' diventa oro quando e' scelto.
 */
function IconaTapis() {
  return (
    <svg viewBox="0 0 24 20" width="24" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
      {/* il pianale col nastro */}
      <rect x="2" y="14" width="18.5" height="3.6" rx="1.8" fill="currentColor" fillOpacity=".25" />
      {/* il montante, la console in cima, il corrimano verso chi corre */}
      <path d="M19 14 L17.2 4" />
      <path d="M14.8 3.6 L21.4 2.4" />
      <path d="M17.7 7 L11.5 7" />
    </svg>
  )
}

/** L'ellittica: chi ci sta sopra, a passo lungo su due pedane separate, la leva in mano e il volano davanti. */
function IconaEllittica() {
  return (
    <svg viewBox="0 0 28 22" width="28" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
      <circle cx="10.6" cy="2.9" r="2" fill="currentColor" stroke="none" />
      <path d="M10.2 6.6 L9.4 11.6" strokeWidth="2.2" />
      <path d="M10.4 7.4 L13.2 9 L16 7.4" strokeWidth="1.5" />
      <path d="M9.4 11.6 L12.8 13.6 L12.4 16.6 M9.4 11.6 L7.2 14.4 L4 15.6" />
      <path d="M2 16.6 L6 16.9 M10.6 17.6 L14.8 17.2" strokeWidth="1.9" />
      <path d="M15.4 4 L17 13.2 L14.8 17.2" strokeWidth="1.5" />
      <circle cx="21.6" cy="15.4" r="3.6" fill="currentColor" fillOpacity=".25" />
      <path d="M2.6 20.8 H25.6" />
    </svg>
  )
}

/** L'assault bike: la ventola grande davanti con le pale, le leve alte, il sellino dietro. */
function IconaAssault() {
  return (
    <svg viewBox="0 0 28 22" width="28" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
      <circle cx="19.4" cy="13" r="6.4" fill="currentColor" fillOpacity=".2" />
      <circle cx="19.4" cy="13" r="1.2" fill="currentColor" stroke="none" />
      <path d="M19.4 10.6 V8.4 M21.5 11.8 L23.4 10.7 M21.5 14.2 L23.4 15.3 M19.4 15.4 V17.6 M17.3 14.2 L15.4 15.3 M17.3 11.8 L15.4 10.7" strokeWidth="1.4" />
      <path d="M3.6 7.4 H8.8" strokeWidth="2.6" />
      <path d="M6.4 7.8 L8.8 15.4 L13 13.4" />
      <path d="M13.8 9.4 L12.4 2.4 L9.8 3" />
      <path d="M8.8 15.4 L6.6 20 M4 20 H9.6 M16.6 20.2 H22.4" />
    </svg>
  )
}

export const TYPE_ICON: Record<CardioType, React.ReactNode> = {
  corsa: '🏃', camminata: '🚶', tapis: <IconaTapis />, cyclette: '🚴', ellittica: <IconaEllittica />, vogatore: '🚣', assaultbike: <IconaAssault />,
  hiit: '🔥', tabata: '⚡', liss: '🌊', intervalli: '⏱', altro: '•',
}
const INTERVAL_TYPES: CardioType[] = ['hiit', 'tabata', 'intervalli']
const isInterval = (t: CardioType) => INTERVAL_TYPES.includes(t)
const DEFAULTS: Record<string, { rounds: number; work: number; rest: number }> = {
  tabata: { rounds: 8, work: 20, rest: 10 },
  hiit: { rounds: 10, work: 30, rest: 30 },
  intervalli: { rounds: 8, work: 30, rest: 30 },
}
const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`
/** «1,34»: watt per battito con due decimali. */
export const fmtEff = (x: number) => x.toFixed(2).replace('.', ',')
/** Di chi è il display da guardare a fine seduta: [articolo, nome]. */
const MACCHINA: Partial<Record<CardioType, [string, string]>> = {
  tapis: ['del', 'tapis roulant'], cyclette: ['della', 'cyclette'], ellittica: ["dell'", 'ellittica'], vogatore: ['del', 'vogatore'], assaultbike: ["dell'", 'assault bike'],
}
/** Watt medi scritti a mano: vuoto = niente watt, null = numero sbagliato. */
const leggiWatt = (s: string): number | undefined | null => s.trim() === '' ? undefined : parseNum(s, { min: 1, max: 2000, int: true })
/** Il segno sulle kcal che vengono dai watt. */
const SegnoW = () => <span style={{ fontSize: 10, letterSpacing: '.06em', padding: '0 6px', marginLeft: 4, borderRadius: 999, border: '1px solid #4a3e18', color: 'var(--gold)', background: 'var(--gold-bg)', fontWeight: 700 }}>W</span>

function NumStep({ label, value, set, step, min }: { label: string; value: number; set: (v: number) => void; step: number; min: number }) {
  return (
    <div style={{ minWidth: 0, textAlign: 'center' }}>
      <label className="fl" style={{ display: 'block', fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</label>
      <div className="row" style={{ gap: 4, justifyContent: 'center' }}>
        <button style={{ padding: '8px 0', flex: 1, minWidth: 0 }} onClick={() => set(Math.max(min, value - step))}>−</button>
        <strong style={{ minWidth: 26, fontSize: 18 }}>{value}</strong>
        <button style={{ padding: '8px 0', flex: 1, minWidth: 0 }} onClick={() => set(value + step)}>＋</button>
      </div>
    </div>
  )
}

function CardioRow({ c, age, restingHr, maxHr, hrSeduta, weightKg, sex }: { c: CardioSession; age: number; restingHr?: number; maxHr?: number; hrSeduta?: { t0: string; step: number; bpm: number[] }; weightKg: number | null; sex?: 'm' | 'f' }) {
  const [edit, setEdit] = useState(false)
  const [dur, setDur] = useState(String(c.durationMin))
  const [bpm, setBpm] = useState(c.avgBpm != null ? String(c.avgBpm) : '')
  const [watt, setWatt] = useState(c.watt != null ? String(c.watt) : '')
  const eff = efficienza(c.watt, c.avgBpm)
  const z = c.avgBpm && (age || maxHr) ? computeCardioZone({ avgBpm: c.avgBpm, age, restingHr, method: c.method ?? 'standard', maxHr }) : null
  if (edit) {
    return (
      <div className="card" style={{ background: 'var(--surface-2)', margin: '6px 0' }}>
        <div className="row" style={{ gap: 7 }}>
          <div style={{ flex: 1, minWidth: 0 }}><label className="fl">Durata</label><input inputMode="decimal" value={dur} onChange={(e) => setDur(e.target.value)} /></div>
          <div style={{ flex: 1, minWidth: 0 }}><label className="fl">BPM</label><input inputMode="numeric" value={bpm} onChange={(e) => setBpm(e.target.value)} /></div>
          <div style={{ flex: 1, minWidth: 0 }}><label className="fl">Watt medi</label><input inputMode="numeric" value={watt} onChange={(e) => setWatt(e.target.value)} /></div>
        </div>
        {(() => {
          const dn = parseNum(dur, { min: 0.1, max: 600 }); const wn = leggiWatt(watt)
          const bn = bpm === '' ? undefined : (parseNum(bpm, { min: 30, max: 230, int: true }) ?? undefined)
          if (!wn || dn == null) return c.watt != null && watt.trim() === '' ? <p className="muted small" style={{ marginTop: 6 }}>Tolti i watt, le kcal tornano quelle del battito.</p> : null
          const e = efficienza(wn, bn)
          return <p className="small" style={{ marginTop: 6, color: '#c9c4b9' }}>≈ <strong>{kcalDaWatt(wn, dn, c.cardioType)} kcal dai watt</strong>{e != null ? <> · <strong>{fmtEff(e)} W/bpm</strong></> : ''}{c.calories ? <span className="muted"> · prima {c.calories}</span> : ''}</p>
        })()}
        <div className="row" style={{ marginTop: 8 }}>
          <button className="ghost" style={{ flex: 1 }} onClick={() => setEdit(false)}>Annulla</button>
          <button className="primary" style={{ flex: 2 }} onClick={async () => {
            const dn = parseNum(dur, { min: 0.1, max: 600 }); if (dn == null) return
            const wn = leggiWatt(watt); if (wn === null) return
            const bn = bpm === '' ? undefined : (parseNum(bpm, { min: 30, max: 230, int: true }) ?? undefined)
            const patch: Partial<CardioInput> = { durationMin: dn, avgBpm: bn, watt: wn }
            // Senza watt prima e dopo le kcal restano come sono sempre state;
            // con i watt (o appena tolti) si rifanno: dai watt, o dal battito.
            if (wn != null || c.watt != null) {
              const k = kcalCardio({ watt: wn, tipo: c.cardioType, avgHr: bn, weightKg, age, sex, durationMin: dn })
              patch.calories = k.kcal; patch.kcalMethod = k.kcalMethod
            }
            await updateCardio(c.id, patch); setEdit(false)
          }}>Salva</button>
        </div>
      </div>
    )
  }
  return (
    <div>
      <div className="setline">
        <span className="muted small">🏃</span>
        <span onClick={() => setEdit(true)} style={{ cursor: 'pointer' }}>
          {c.cardioType ? `${TYPE_LABEL[c.cardioType]} · ` : ''}{c.durationMin} min{c.avgBpm ? ` · ${c.avgBpm} bpm` : ''}{c.maxBpm ? ` · max ${c.maxBpm}` : ''}
          {c.watt ? <> · <strong>{c.watt} W</strong></> : ''}{c.calories ? <> · {c.calories} kcal{c.kcalMethod === 'watt' && <SegnoW />}</> : ''}{z ? ` · ${z.label}` : ''} <span className="muted small">✎</span>
          {eff != null && <span style={{ display: 'block', fontSize: 12, color: 'var(--cardio)' }}>{fmtEff(eff)} W/bpm</span>}
        </span>
        <button className="ghost small" onClick={() => { if (confirm('Eliminare il cardio?')) deleteWithUndo('Cardio eliminato', () => deleteCardio(c.id)) }}>✕</button>
      </div>
      {z && <CardioViz bpm={c.avgBpm} pct={z.pct} zone={z.zone} />}
      {/* Il cuore del SOLO cardio: stessa lettura della seduta, finestra diversa. */}
      <Cuore hr={hrSeduta} da={c.startedAt} a={c.endedAt} titolo="Cuore del cardio" />
    </div>
  )
}

/** Quello che la schermata degli esercizi fa di nascosto, per la seduta di solo cardio: registra il cuore e tiene acceso lo schermo. */
export function SedutaCardio({ sessionId }: { sessionId: string }) {
  const seduta = useLiveQuery(() => getSession(sessionId), [sessionId])
  const user = useLiveQuery(getUser, [])
  useEffect(() => {
    if (!seduta) return
    hrStartRecording(sessionId, seduta.hr)
    return () => { hrFlush(true) }
  }, [sessionId, seduta?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useWakeLock(user?.schermoAcceso !== false)
  return null
}

/**
 * Il cardio della seduta. Sta sopra a seduta e Riepilogo, montato una volta sola:
 * cosi' uno partito va avanti mentre passi dall'uno all'altra e torni indietro.
 */
export function CardioBlock({ sessionId, flushRef, open, onOpenChange, posto, onFine, onEsci }: {
  sessionId: string; flushRef?: React.MutableRefObject<(() => Promise<void>) | null>
  open: boolean; onOpenChange: (b: boolean) => void
  /** Dove va la barra del cardio ridotto: cambia con la schermata. */
  posto: HTMLElement | null
  /** Chiudere la seduta da qui: senza, per finire dovevi prima uscire dal cardio. */
  onFine?: () => void
  /** Seduta di solo cardio: sotto non c'e' niente, chiudere e' uscire. `inCorso`: un cardio va avanti o e' da salvare. */
  onEsci?: (inCorso: boolean) => void
}) {
  const solo = !!onEsci
  const chiudi = () => { if (onEsci) onEsci(!!finito); else onOpenChange(false) }
  const list = useLiveQuery(() => cardioOf(sessionId), [sessionId]) ?? []
  // Le letture stanno sulla seduta: il cardio ci pesca dentro la sua finestra.
  const seduta = useLiveQuery(() => getSession(sessionId), [sessionId])
  const user = useLiveQuery(getUser, [])
  // Media WHOOP degli ultimi 7 giorni: se c e, comanda lei.
  const fcWhoop = useLiveQuery(() => restingHrFromWhoop(), [])
  const fcRiposo = fcWhoop ?? user?.restingHr
  const presets = useLiveQuery(listCardioPresets, []) ?? []
  const age = user?.birthYear ? new Date().getFullYear() - user.birthYear : 0
  const measurements = useLiveQuery(listMeasurements, []) ?? []
  const weightKg = measurements.length ? measurements[measurements.length - 1].weight : null
  const hr = useHeartRate()

  const [phase, setPhase] = useState<'idle' | 'setup' | 'running'>('idle')
  const [manual, setManual] = useState(false)
  const [dur, setDur] = useState('')
  useIndietroSe(open && phase !== 'running', () => chiudi())
  // Finito e non ancora salvato: chiudere la finestra non lo butta, resta la barra.
  const [finito, setFinito] = useState<{ min: number; at: number } | null>(null)
  useIndietroSe(open && phase !== 'running' && manual, () => { if (finito) chiudi(); else setManual(false) })
  const [bpm, setBpm] = useState('')
  const [watt, setWatt] = useState('')
  const [method, setMethod] = useState<CardioMethod>('hrr') // HRR default (blueprint); fallback a Standard se manca FC riposo
  const [ctype, setCtype] = useState<CardioType>('corsa')
  const [tuttiTipi, setTuttiTipi] = useState(false)

  const liveZone = hr.bpm && (age || user?.hrMaxMeasured)
    ? computeCardioZone({ avgBpm: hr.bpm, age, restingHr: fcRiposo, method, maxHr: user?.hrMaxMeasured })
    : null

  // setup timer
  const [rounds, setRounds] = useState(8)
  const [work, setWork] = useState(20)
  const [rest, setRest] = useState(10)
  const [steadyMode, setSteadyMode] = useState<'chrono' | 'countdown'>('chrono')
  const [targetMin, setTargetMin] = useState(20)

  const [period, setPeriod] = useState(7)
  const avg = useLiveQuery(() => computeCardioAverages(period), [period])

  function chooseType(t: CardioType) {
    setCtype(t)
    if (isInterval(t) && DEFAULTS[t]) { setRounds(DEFAULTS[t].rounds); setWork(DEFAULTS[t].work); setRest(DEFAULTS[t].rest) }
  }
  function applyTemplate(p: CardioPreset) {
    if (p.cardioType) setCtype(p.cardioType)
    if (p.method) setMethod(p.method)
    const m = p.mode ?? 'interval'
    if (m === 'interval') { setRounds(p.rounds); setWork(p.workSec); setRest(p.restSec) }
    else { setSteadyMode(m); if (p.targetMin) setTargetMin(p.targetMin) }
  }
  async function saveTemplate() {
    const n = prompt('Nome template:'); if (!n) return
    const m = isInterval(ctype) ? 'interval' as const : steadyMode
    await addCardioTemplate(n, { rounds, workSec: work, restSec: rest, cardioType: ctype, method, mode: m, targetMin })
  }
  const tplDesc = (p: CardioPreset) => {
    const m = p.mode ?? 'interval'
    return `${TYPE_LABEL[p.cardioType ?? 'intervalli']} · ${m === 'interval' ? `${p.rounds}× ${p.workSec}/${p.restSec}s` : m === 'countdown' ? `${p.targetMin ?? 20} min` : 'crono'}`
  }
  const intervalTotal = rounds * work + Math.max(0, rounds - 1) * rest + 3

  const [avvio, setAvvio] = useState<AvvioCardio | null>(null)
  const [ridotto, setRidotto] = useState(false)
  const tempo = useRef<(() => number) | null>(null)
  const [pendingMax, setPendingMax] = useState<number | null>(null)
  function clearRun() { try { localStorage.removeItem('cardioRun') } catch { /* ignore */ } setAvvio(null); setRidotto(false); setFinito(null) }
  /** Aggiorna quello che si ritrova riaprendo: pausa, barra, cardio finito. */
  function segnaRun(patch: Record<string, unknown>) {
    try {
      const raw = localStorage.getItem('cardioRun')
      if (raw) localStorage.setItem('cardioRun', JSON.stringify({ ...JSON.parse(raw), ...patch }))
    } catch { /* ignore */ }
  }
  const riduci = (si: boolean) => { setRidotto(si); segnaRun({ ridotto: si }) }
  // Il tasto Cardio con un cardio in corso riapre quello, non le impostazioni.
  useEffect(() => { if (open && phase === 'running') { riduci(false); if (!solo) onOpenChange(false) } }, [open, phase]) // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Un cardio in corso si riprende sempre, anche dopo che l'app e' stata chiusa.
   *
   * Stava in sessionStorage, che muore insieme all'app: chiudere e riaprire —
   * l'unica cosa da fare quando l'app si impallava — si portava via la seduta
   * cardio intera. Ora sta in localStorage, che resta su disco: il cronometro
   * riparte dall'orario vero e non hai perso niente.
   */
  useEffect(() => {
    try {
      const raw = localStorage.getItem('cardioRun') ?? sessionStorage.getItem('cardioRun')
      if (!raw) return
      const r = JSON.parse(raw)
      // Roba di un'altra seduta o di ore fa: non si riapre da sola.
      if (r.sessionId && r.sessionId !== sessionId) return
      if (!r.startMs || (!r.finito && Date.now() - r.startMs > 6 * 3600_000)) { localStorage.removeItem('cardioRun'); return }
      setCtype(r.ctype); setMethod(r.method); setSteadyMode(r.steadyMode)
      setRounds(r.rounds); setWork(r.work); setRest(r.rest); setTargetMin(r.targetMin)
      if (r.finito) {
        setDur(String(r.finito.min)); setBpm(r.finito.bpm != null ? String(r.finito.bpm) : ''); setPendingMax(r.finito.max ?? null)
        setFinito({ min: r.finito.min, at: r.finito.at }); setManual(true)
        return
      }
      setAvvio({ startMs: r.startMs, base: r.base ?? 0, corre: r.corre ?? true }); setRidotto(!!r.ridotto); setPhase('running')
    } catch { /* ignore */ }
  }, [sessionId])

  function onRunnerComplete(min: number, at: number) {
    // Resta scritto su disco finche' non lo salvi o lo annulli.
    segnaRun({ finito: { min, at, bpm: hr.avgBpm ?? null, max: hr.maxBpm ?? null } })
    setAvvio(null); setFinito({ min, at })
    setDur(String(min))
    if (hr.avgBpm != null) setBpm(String(hr.avgBpm)) // prefill BPM medio dalla fascia
    setPendingMax(hr.maxBpm) // FC max da salvare
    setPhase('idle'); setManual(true)
    // Stai facendo altro: niente finestra addosso, la barra dice che e' finito.
    if (!ridotto) onOpenChange(true)
    setRidotto(false)
  }
  function startRun() {
    hr.resetAvg()
    const startMs = Date.now()
    setAvvio({ startMs, base: 0, corre: true }); setRidotto(false); setFinito(null)
    try { localStorage.setItem('cardioRun', JSON.stringify({ sessionId, ctype, method, steadyMode, rounds, work, rest, targetMin, startMs })) } catch { /* ignore */ }
    setPhase('running')
  }

  const durN = parseNum(dur, { min: 0.1, max: 600 })
  /** Un cardio in corso, a seduta chiusa: vale quello fatto finora. Sotto il minuto era una prova. */
  async function chiudiInCorso() {
    const sec = tempo.current?.() ?? 0
    if (sec < 60) { clearRun(); return }
    const min = +(sec / 60).toFixed(1), fine = new Date()
    const k = kcalCardio({ tipo: ctype, avgHr: hr.avgBpm ?? undefined, weightKg, age, sex: user?.sex, durationMin: min })
    await addCardio(sessionId, {
      durationMin: min, avgBpm: hr.avgBpm ?? undefined, maxBpm: hr.maxBpm ?? undefined, calories: k.kcal, kcalMethod: k.kcalMethod, method, cardioType: ctype,
      startedAt: new Date(fine.getTime() - min * 60_000).toISOString(), endedAt: fine.toISOString(),
    })
    clearRun()
  }
  async function add() {
    if (durN == null) return
    const avgN = bpm === '' ? undefined : (parseNum(bpm, { min: 30, max: 230, int: true }) ?? undefined)
    const wn = leggiWatt(watt)
    if (wn === null) return
    const k = kcalCardio({ watt: wn, tipo: ctype, avgHr: avgN, weightKg, age, sex: user?.sex, durationMin: durN })
    // Gli estremi del blocco: la fine e' adesso (o quando si e' fermato), l'inizio e' la fine meno la
    // durata. Servono a ritagliare il cuore del SOLO cardio dentro le letture
    // di tutta la seduta — senza, le due finestre coinciderebbero.
    const fineCardio = new Date(finito?.at ?? Date.now())
    const inizioCardio = new Date(fineCardio.getTime() - durN * 60_000)
    await addCardio(sessionId, {
      durationMin: durN, avgBpm: avgN, maxBpm: pendingMax ?? undefined, calories: k.kcal, kcalMethod: k.kcalMethod, watt: wn, method, cardioType: ctype,
      startedAt: inizioCardio.toISOString(), endedAt: fineCardio.toISOString(),
    })
    setDur(''); setBpm(''); setWatt(''); setManual(false); setPendingMax(null)
    if (finito) clearRun()
  }
  function annulla() {
    if (finito) { setDur(''); setBpm(''); setWatt(''); setPendingMax(null); clearRun() }
    setManual(false)
  }

  // Salvataggio automatico del cardio ancora nel form aperto quando si chiude l'allenamento (niente dati persi).
  useEffect(() => {
    if (flushRef) flushRef.current = async () => {
      if (phase === 'running') await chiudiInCorso()
      else if (manual && durN != null) await add()
    }
  })

  const FasciaBar = hr.supported ? (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      {hr.connected ? (
        <>
          <span className="row" style={{ gap: 8, alignItems: 'center', flex: '1 1 auto', minWidth: 0 }}>
            <span style={{ fontSize: 18, color: '#e5484d', animation: hr.bpm ? 'heartBeat 1.2s ease-in-out infinite' : 'none' }}>❤️</span>
            <strong style={{ fontSize: 22, color: 'var(--gold)' }}>{hr.bpm ?? '—'}</strong>
            <span className="muted small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>bpm{liveZone ? ` · Z${liveZone.zone}` : ''}{hr.avgBpm ? ` · media ${hr.avgBpm}` : ''} · {hr.deviceName}</span>
            {/* Quanto e' vecchio l'ultimo battito: un numero fermo da mezzo
                minuto non e' una misura, e prima non c'era modo di saperlo. */}
            <Freschezza ms={hr.ultimoBattitoMs} n={hr.battitiRicevuti} caduta={hr.ultimaCadutaMs} />
          </span>
          <button className="ghost small" onClick={hr.disconnect}>Disconnetti</button>
        </>
      ) : (
        <button className="chip" style={{ borderColor: '#7a2a2a' }} onClick={hr.connect} disabled={hr.connecting}>{hr.connecting ? 'Connessione…' : '❤️ Connetti fascia'}</button>
      )}
    </div>
  ) : null

  const FormulaToggle = (
    <div>
      <label className="fl">Formula zona</label>
      <div className="row">
        <button className={method === 'standard' ? 'sel' : ''} style={{ flex: 1, lineHeight: 1.25 }} onClick={() => setMethod('standard')}>Standard<span style={{ display: 'block', fontSize: 11, opacity: 0.75 }}>FCmax {user?.hrMaxMeasured ?? (age ? 220 - age : '—')}</span></button>
        <button className={method === 'hrr' ? 'sel' : ''} style={{ flex: 1, lineHeight: 1.25 }} onClick={() => setMethod('hrr')}>HRR (Karvonen)<span style={{ display: 'block', fontSize: 11, opacity: 0.75 }}>FC riposo {fcRiposo ?? '—'}{fcWhoop != null ? ' · WHOOP' : ''}</span></button>
      </div>
      {method === 'hrr' && !fcRiposo && <p className="small" style={{ marginTop: 6, color: '#e0a030' }}>⚠ HRR richiede la FC a riposo: collega WHOOP o scrivila nel Profilo. Senza, uso Standard.</p>}
    </div>
  )

  const comune = {
    avvio: avvio ?? undefined, tempo, ridotto, posto, nome: TYPE_LABEL[ctype], icona: TYPE_ICON[ctype],
    onApri: () => riduci(false), onRiduci: () => { if (onEsci) onEsci(true); else riduci(true) }, indietro: solo ? '‹ Allena' : undefined,
    onPausa: (a: AvvioCardio) => segnaRun({ ...a }),
    onComplete: onRunnerComplete, onCancel: () => { clearRun(); setPhase('idle'); onOpenChange(true) },
  }

  const fatti = (
    <>
      {list.length > 0 && <label className="fl">In questa seduta</label>}
      {list.map((c) => <CardioRow key={c.id} c={c} age={age} restingHr={fcRiposo} maxHr={user?.hrMaxMeasured} hrSeduta={seduta?.hr} weightKg={weightKg} sex={user?.sex} />)}

      {/* Finire da qui: prima toccava chiudere il cardio, tornare agli
          esercizi e cercare il tasto in fondo. Il cardio in sospeso lo
          salva chi chiude, come fa il tasto dell'altra schermata. */}
      {onFine && (!solo || list.length > 0) && (
        <FineAllenamento sessionId={sessionId} style={{ marginTop: 6, padding: 13 }}
          onFine={() => { if (!solo) onOpenChange(false); onFine() }} />
      )}
    </>
  )

  return (
    <>
      {finito && !open && posto && createPortal(
        <button className="barra-cardio" onClick={() => onOpenChange(true)}>
          <span className="ic">{TYPE_ICON[ctype]}</span>
          <span className="t"><b>{TYPE_LABEL[ctype]}</b>finito · da salvare</span>
          <span className="num">{String(finito.min).replace('.', ',')}′</span>
          <span className="muted">›</span>
        </button>,
        posto,
      )}

      {/* Cardio in corso: schermo intero (portal), sopra tutto */}
      {phase === 'running' && (
        isInterval(ctype)
          ? <CardioRunner mode="interval" rounds={rounds} workSec={work} restSec={rest} bpm={hr.bpm} avgBpm={hr.avgBpm} maxBpm={hr.maxBpm} zone={liveZone?.zone} pct={liveZone?.pct} weightKg={weightKg} age={age} sex={user?.sex} {...comune} />
          : steadyMode === 'countdown'
            ? <CardioRunner mode="countdown" targetSec={targetMin * 60} bpm={hr.bpm} avgBpm={hr.avgBpm} maxBpm={hr.maxBpm} zone={liveZone?.zone} pct={liveZone?.pct} weightKg={weightKg} age={age} sex={user?.sex} {...comune} />
            : <CardioRunner mode="chrono" bpm={hr.bpm} avgBpm={hr.avgBpm} maxBpm={hr.maxBpm} zone={liveZone?.zone} pct={liveZone?.pct} weightKg={weightKg} age={age} sex={user?.sex} {...comune} />
      )}

      {/* Modale Cardio (portal a schermo intero) */}
      {open && phase !== 'running' && createPortal(
        <div style={{ position: 'fixed', left: 0, right: 0, top: 'var(--vvtop, 0px)', height: 'var(--vvh, 100dvh)', zIndex: 120, background: 'var(--bg)', overflowY: 'auto' }}>
          <div className="col" style={{ maxWidth: 520, margin: '0 auto', padding: '14px 16px calc(20px + env(safe-area-inset-bottom))', gap: 9 }}>
            <div className="row spread">
              <h2 style={{ margin: 0 }}>🏃 Cardio</h2>
              <button className="ghost small" aria-label="Chiudi" onClick={() => { if (solo && manual && !finito) { setManual(false); return } if (!finito) setManual(false); chiudi() }}>✕</button>
            </div>

            {FasciaBar}
            {hr.error && <p className="small" style={{ color: '#e57373' }}>{hr.error}</p>}

            {manual ? (
              <>
                {/* I watt prima di tutto: il display della macchina si azzera
                    appena scendi, e senza questo riquadro te ne dimentichi. */}
                {(() => {
                  const wn = leggiWatt(watt); const bn = bpm === '' ? undefined : Number(bpm)
                  const kw = wn && durN != null ? kcalDaWatt(wn, durN, ctype) : null
                  const kb = durN != null ? estimateCalories({ avgHr: bn, weightKg, age, sex: user?.sex, durationMin: durN }) : null
                  const e = efficienza(wn ?? undefined, bn)
                  const mac = MACCHINA[ctype]
                  return (
                    <div style={{ border: '1px solid #4a3e18', background: 'linear-gradient(180deg, #2a2310, var(--gold-bg))', borderRadius: 14, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="row" style={{ gap: 9, alignItems: 'flex-start', fontSize: 13.5, lineHeight: 1.35 }}>
                        <span style={{ fontSize: 20, lineHeight: 1 }}>📟</span>
                        <span>Prima di scendere: guarda il display {mac ? <>{mac[0]}{mac[0].endsWith("'") ? '' : ' '}<b style={{ color: 'var(--gold)' }}>{mac[1]}</b></> : 'della macchina'} e segna i <b style={{ color: 'var(--gold)' }}>watt medi</b>.</span>
                      </div>
                      <div style={{ position: 'relative' }}>
                        <input autoFocus inputMode="numeric" aria-label="Watt medi" placeholder="facoltativo" value={watt} onChange={(e) => setWatt(e.target.value)}
                          style={{ borderColor: 'var(--gold)', paddingRight: 64, fontFamily: 'var(--f-numeri)', fontSize: 19 }} />
                        <span className="muted small" style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>W medi</span>
                      </div>
                      <p className="small" style={{ margin: 0, color: '#c9c4b9', lineHeight: 1.45 }}>
                        {kw != null
                          ? <>≈ <strong>{kw} kcal dai watt</strong>{e != null ? <> · <strong>{fmtEff(e)} W/bpm</strong></> : ''}<br /><span className="muted">{kb != null ? `dal battito sarebbero ${kb} · ` : ''}vuoto = si usa il battito</span></>
                          : <span className="muted">{wn === null ? 'Scrivi solo il numero dei watt.' : wn ? 'Con la durata vedi le kcal dai watt.' : 'Vuoto = kcal dal battito, come sempre.'}</span>}
                      </p>
                    </div>
                  )
                })()}
                <div>
                  <label className="fl">Tipo</label>
                  <select value={ctype} onChange={(e) => setCtype(e.target.value as CardioType)}>{TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select>
                </div>
                <div className="row">
                  <div style={{ flex: 1 }}><label className="fl">Durata (min)</label><input inputMode="decimal" value={dur} onChange={(e) => setDur(e.target.value)} /></div>
                  <div style={{ flex: 1 }}><label className="fl">BPM medio (opz.)</label><input inputMode="numeric" value={bpm} onChange={(e) => setBpm(e.target.value)} /></div>
                </div>
                {FormulaToggle}
                {(() => {
                  const live = bpm !== '' && (age || user?.hrMaxMeasured) ? computeCardioZone({ avgBpm: Number(bpm), age, restingHr: fcRiposo, method, maxHr: user?.hrMaxMeasured }) : null
                  return <CardioViz bpm={bpm === '' ? undefined : Number(bpm)} pct={live?.pct} zone={live?.zone} />
                })()}
                <div className="row">
                  <button className="ghost" style={{ flex: 1 }} onClick={annulla}>Annulla</button>
                  <button className="primary" style={{ flex: 2 }} disabled={durN == null || leggiWatt(watt) === null} onClick={add}>✓ Salva cardio</button>
                </div>
              </>
            ) : (
              <>
                {/* Solo cardio e gia' salvato: di solito hai finito, quindi sta in cima. */}
                {solo && fatti}
                {solo && list.length > 0 && <p className="muted small" style={{ margin: '4px 0 0' }}>Oppure aggiungi un altro cardio</p>}

                {/* Tipo — griglia di icone compatta */}
                <label className="fl">Tipo</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                  {/* Se il tipo scelto e' fra i nascosti, la parte resta aperta: si vede cosa hai scelto. */}
                  {[...A_VISTA, ...(tuttiTipi || NASCOSTI.includes(ctype) ? NASCOSTI : [])].map((t) => (
                    <button key={t} onClick={() => chooseType(t)} style={{ padding: '5px 2px', textAlign: 'center', fontSize: 11.5, lineHeight: 1.2, borderRadius: 10, border: `1px solid ${ctype === t ? 'var(--gold)' : 'var(--line)'}`, color: ctype === t ? 'var(--gold)' : 'var(--text)', background: ctype === t ? 'rgba(217,178,74,.08)' : 'var(--surface)' }}>
                      <span style={{ fontSize: 17, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 1 }}>{TYPE_ICON[t]}</span>{TYPE_LABEL[t]}
                    </button>
                  ))}
                  {!NASCOSTI.includes(ctype) && (
                    <button onClick={() => setTuttiTipi((v) => !v)} aria-expanded={tuttiTipi}
                      style={{ gridColumn: '1 / -1', padding: '6px 0', fontSize: 12, borderRadius: 10, border: '1px solid var(--line)', background: 'transparent', color: 'var(--muted)' }}>
                      {tuttiTipi ? 'Meno ▴' : '⋯ Altro · vogatore, HIIT, tabata…'}
                    </button>
                  )}
                </div>

                {FormulaToggle}

                {presets.length > 0 && (
                  <div>
                    <label className="fl">I tuoi template</label>
                    <div className="col">
                      {presets.map((p) => (
                        <div className="row spread" key={p.id}>
                          <button className="ghost" style={{ flex: 1, textAlign: 'left' }} onClick={() => applyTemplate(p)}>{p.name} <span className="muted small">· {tplDesc(p)}</span></button>
                          <button className="ghost small" onClick={() => { if (confirm(`Eliminare ${p.name}?`)) deleteWithUndo(`Template "${p.name}" eliminato`, () => deleteCardioPreset(p.id)) }}>✕</button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {isInterval(ctype) ? (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                      <NumStep label="Round" value={rounds} set={setRounds} step={1} min={1} />
                      <NumStep label="Lavoro (s)" value={work} set={setWork} step={5} min={5} />
                      <NumStep label="Rec. (s)" value={rest} set={setRest} step={5} min={0} />
                    </div>
                    <p className="muted small">Totale stimato: <strong style={{ color: 'var(--gold)' }}>{fmt(intervalTotal)}</strong></p>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="fl">Modalità</label>
                      <div className="row">
                        <button className={steadyMode === 'chrono' ? 'sel' : ''} style={{ flex: 1 }} onClick={() => setSteadyMode('chrono')}>Cronometro</button>
                        <button className={steadyMode === 'countdown' ? 'sel' : ''} style={{ flex: 1 }} onClick={() => setSteadyMode('countdown')}>Countdown</button>
                      </div>
                    </div>
                    {steadyMode === 'countdown' && <div style={{ maxWidth: 160 }}><NumStep label="Durata target (min)" value={targetMin} set={setTargetMin} step={5} min={1} /></div>}
                  </>
                )}

                <button className="ghost small" onClick={saveTemplate}>⭐ Salva come template</button>

                <div className="row" style={{ gap: 8 }}>
                  <button className="ghost" style={{ flex: 1 }} onClick={() => setManual(true)}>＋ Manuale</button>
                  <button className="primary" style={{ flex: 2, padding: '15px' }} onClick={startRun}>▶ Avvia cardio</button>
                </div>

                {avg && avg.count > 0 && (
                  <div className="row spread">
                    <span className="muted small">Media {period === 7 ? 'settimana' : 'mese'}: <strong style={{ color: 'var(--gold)' }}>{avg.avgDurationMin} min</strong>{avg.avgBpm != null ? <> · <strong style={{ color: 'var(--gold)' }}>{avg.avgBpm} bpm</strong></> : ''} <span className="muted">({avg.count})</span></span>
                    <span className="row" style={{ gap: 4 }}><button className={period === 7 ? 'sel small' : 'ghost small'} onClick={() => setPeriod(7)}>7g</button><button className={period === 30 ? 'sel small' : 'ghost small'} onClick={() => setPeriod(30)}>30g</button></span>
                  </div>
                )}

                {!solo && fatti}
              </>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
