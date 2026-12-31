import { useEffect, useRef, useState } from 'react'
import { useIndietro, useIndietroSe } from './useBloccoScroll'
import { hrStartRecording, hrFlush } from '../util/heartRate'
import { TastoFascia, ChiediFascia } from './fascia'
import { Inclinometro } from './Inclinometro'
import { FineAllenamento } from './FineAllenamento'
import { Dischi } from './Dischi'
import { fotoRidotta } from '../util/immagine'
import { deleteWithUndo } from '../db/trash'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  entriesOf, setsOf, addSet, updateSet, deleteSet, addExerciseEntry,
  deleteExerciseEntry, sostituisciEsercizio, getExercise, moveExerciseEntry, moveInGroup, staccaDalGruppo, allExercises, groupEntries, ungroupEntries,
  lastWorkingSet, getUser, getSession, getTemplate, updateSessionNotes, setExerciseRest, historicalBestE1rm, exerciseHistory, serieDellaScorsa, setExerciseSettings,
  setExerciseInclinazione, setExerciseFoto,
} from '../db/repo'
import { e1rm, bestE1rm } from '../metrics/metrics'
import { parseNum } from '../util/validate'
import { tick, goSound } from '../util/sound'
import { isVoiceSupported, startRecognition, parseVoiceSet, type VoiceSet } from '../util/voice'
import { useWallTick } from '../util/useWallClock'
import { programmaBip, annullaBip } from '../util/sedutaViva'
import { useWakeLock } from '../util/wakeLock'
import { Info } from './anim'
import { ExercisePicker } from './ExercisePicker'
import { FoglioRir, PASSO_KG, RigaKg, StrisciaReps } from './CampiSerie'
import { RigaFastidio, TastoFastidio } from './Fastidio'
import { fmtRest } from '../util/format'
import type { ExerciseEntry, SetEntry } from '../db/schema'
import { conEp, conNumeri, rigaTenuta, schedaDiRs } from '../rs/fonte'
import { recuperoDelGiorno } from '../rs/recupero'
import { Nome } from './SegnoPiano'
import { notaPrima, obiettivoEntry, partenzaObiettivo, pesoPiano, type Obiettivo } from '../rs/settimane'
import { NotaPrima, RiquadroObiettivo, useObiettivo } from './Settimane'

const REST_PRESETS = [60, 90, 120, 150, 180, 210, 240, 270, 300]

/** Il carico all'italiana: 11,25 e non 11.25. Solo da leggere: i campi accettano tutti e due. */
const kg = (n: number) => String(n).replace('.', ',')
/** Il recupero nella riga della tabella: «1:30» e non «1min 30s», che andava a capo. */
const recuperoBreve = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`

/**
 * Le icone degli strumenti: a filo, tutte uguali. Prima erano emoji di
 * famiglie diverse, otto in fila, e la riga sembrava un cassetto.
 */
const ICONE: Record<string, string> = {
  regolazioni: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  storico: 'M4 19V5M4 19h16M8 15l4-4 3 3 5-6',
  coppia: 'M10 14a4 4 0 0 1 0-5.6l2.8-2.8a4 4 0 0 1 5.6 5.6L17 12.6M14 10a4 4 0 0 1 0 5.6l-2.8 2.8a4 4 0 0 1-5.6-5.6L7 11.4',
  // Le forbici, non una X: una X sembra «chiudi», e qui si taglia via dal giro.
  stacca: 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12',
  su: 'M12 19V5M6 11l6-6 6 6',
  giu: 'M12 5v14M6 13l6 6 6-6',
  altro: 'M5 12h.01M12 12h.01M19 12h.01',
}
function Icona({ nome }: { nome: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
      strokeWidth={nome === 'altro' ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONE[nome]} />
    </svg>
  )
}

// Stato del timer tenuto FUORI dai componenti.
//
// Prima viveva nella schermata di allenamento: bastava andare al Riepilogo per
// smontarla, e il recupero moriva li'. Ora sta in un modulo e viene scritto
// anche su sessionStorage, cosi' regge sia il giro al Riepilogo sia un ricarico
// della pagina — i secondi si contano sull'orario reale, non su un componente
// che puo' sparire.
export interface RestState {
  endAt: number; total: number; running: boolean; pausedLeft: number; fired: boolean
  /** su quale esercizio/serie sta correndo: serve per scrivere il recupero sulla serie */
  exId?: string | null; setId?: string | null
}

const restCache = new Map<string, { current: RestState | null }>()
const restKey = (sessionId: string) => `rest-${sessionId}`

function leggiRecupero(sessionId: string): RestState | null {
  try {
    // localStorage e non sessionStorage: il secondo muore quando l'app si
    // chiude, e il recupero in corso spariva insieme a lei.
    const s = localStorage.getItem(restKey(sessionId)) ?? sessionStorage.getItem(restKey(sessionId))
    if (!s) return null
    const st = JSON.parse(s) as RestState
    // Un recupero finito da piu' di dieci minuti e' roba di ieri, non si riapre.
    if (!st.running && st.pausedLeft <= 0) return null
    if (st.running && Date.now() - st.endAt > 10 * 60_000) return null
    return st
  } catch { return null }
}

export function salvaRecupero(sessionId: string, st: RestState | null): void {
  try {
    if (st) localStorage.setItem(restKey(sessionId), JSON.stringify(st))
    else { localStorage.removeItem(restKey(sessionId)); sessionStorage.removeItem(restKey(sessionId)) }
  } catch { /* ignore */ }
}

/** I recuperi delle sedute vecchie: restavano li' per sempre, uno per seduta. */
function pulisciVecchi(sessionId: string): void {
  try {
    const mio = restKey(sessionId)
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('rest-') && k !== mio) localStorage.removeItem(k)
    }
  } catch { /* ignore */ }
}

/** Lo store del recupero di questa seduta: sopravvive allo smontaggio. */
function storeRecupero(sessionId: string): { current: RestState | null } {
  let s = restCache.get(sessionId)
  if (!s) { pulisciVecchi(sessionId); s = { current: leggiRecupero(sessionId) }; restCache.set(sessionId, s) }
  return s
}

// --- Timer recupero: tap su un preset e parte quel recupero ---
function RestTimer({ defaultSec, presets, store, sessionId, onPick, onClose }: {
  defaultSec: number; presets: number[]; store: { current: RestState | null }; sessionId: string
  onPick: (sec: number) => void; onClose: () => void
}) {
  if (!store.current) store.current = { endAt: Date.now() + defaultSec * 1000, total: defaultSec, running: true, pausedLeft: defaultSec, fired: false }
  const st = store.current
  const [total, setTotalState] = useState(st.total)
  const [running, setRunningState] = useState(st.running)
  const [pausedLeft, setPausedLeftState] = useState(st.pausedLeft)
  const [, force] = useState(0)
  // Ogni set scrive anche nello store, così il valore sopravvive al rimontaggio.
  const setTotal = (v: number) => { st.total = v; setTotalState(v); salvaRecupero(sessionId, st) }
  const setRunning = (v: boolean) => { st.running = v; setRunningState(v); salvaRecupero(sessionId, st) }
  const setPausedLeft = (v: number) => { st.pausedLeft = v; setPausedLeftState(v); salvaRecupero(sessionId, st) }

  // Scritto anche a ogni secondo: se la pagina si ricarica di colpo, il
  // recupero riparte da dov'era invece che da zero.
  useEffect(() => { salvaRecupero(sessionId, st) })

  useWallTick(running)
  // Secondi rimasti calcolati sull'orario reale → il recupero non si ferma uscendo dall'app.
  const left = Math.max(0, Math.ceil(running ? (st.endAt - Date.now()) / 1000 : pausedLeft))
  const done = left <= 0
  const warn = left > 0 && left <= 5 // ultimi 5 secondi

  useEffect(() => {
    const visibile = document.visibilityState === 'visible'
    if (left === 0 && !st.fired) {
      st.fired = true
      // Il «Vai!» una volta sola. Se e' scaduto mentre eri fuori dall'app l'ha
      // gia' suonato il servizio: rientrando non si ripete a freddo.
      if (visibile && Date.now() - st.endAt < 2000) goSound()
    }
    if (!visibile) return // fuori dall'app suona il servizio, non la pagina
    if (warn) { navigator.vibrate?.(30); tick() } // tick negli ultimi 5s
  }, [left, warn, st])

  /**
   * Il conto alla rovescia si sente anche fuori dall'app.
   *
   * Uscendo, Android rallenta la pagina a un battito al minuto: i tic e il
   * «Vai!» arrivavano tardi o non arrivavano proprio. Allora quando esci il
   * compito passa al servizio, che ha il suo orologio e suona sul canale della
   * sveglia; quando rientri glielo si toglie, o si sentirebbe doppio.
   */
  useEffect(() => {
    const passaIlTestimone = () => {
      if (document.visibilityState === 'hidden' && running && !st.fired) {
        programmaBip('recupero', [{ ms: st.endAt - Date.now(), tipo: 'via', tick: 5 }])
      } else {
        annullaBip('recupero')
      }
    }
    passaIlTestimone()
    document.addEventListener('visibilitychange', passaIlTestimone)
    return () => { document.removeEventListener('visibilitychange', passaIlTestimone); annullaBip('recupero') }
  }, [running, st.endAt, st])

  function pick(sec: number) { setTotal(sec); st.endAt = Date.now() + sec * 1000; st.fired = false; setPausedLeft(sec); setRunning(true); onPick(sec) }
  function toggle() {
    if (running) { setPausedLeft(Math.max(0, Math.ceil((st.endAt - Date.now()) / 1000))); setRunning(false) }
    else { st.endAt = Date.now() + pausedLeft * 1000; setRunning(true) }
  }
  function adjust(delta: number) {
    if (running) { st.endAt += delta * 1000; st.fired = false; force((x) => x + 1) }
    else setPausedLeft(Math.max(0, pausedLeft + delta))
  }
  function reset() { setRunning(false); setPausedLeft(total); st.fired = false }
  const mm = Math.floor(Math.max(0, left) / 60)
  const ss = Math.max(0, left) % 60

  const ctrl = { flex: 1, padding: '6px 0', fontSize: 13, borderRadius: 999 }
  const pct = Math.max(0, Math.min(100, (left / total) * 100))
  return (
    <div className="card" style={{ borderColor: warn ? '#e5484d' : done ? 'var(--good)' : 'var(--line)', transition: 'border-color .2s', padding: '9px 13px', margin: 0 }}>
      <div className="row spread" style={{ alignItems: 'center' }}>
        <span>
          <span className="eyebrow" style={{ display: 'block', fontSize: 9.5 }}>Recupero</span>
          <span style={{ fontFamily: 'var(--f-numeri)', fontWeight: 600, fontSize: 32, lineHeight: 1, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: warn ? '#e5484d' : done ? 'var(--good)' : 'var(--gold)' }}>
            {done ? 'Vai! 💪' : `${mm}:${ss.toString().padStart(2, '0')}`}
          </span>
        </span>
        <button className="ghost small" style={{ padding: '6px 10px' }} onClick={onClose} aria-label="Chiudi il recupero">✕</button>
      </div>
      <div style={{ height: 5, borderRadius: 999, background: 'var(--surface-3)', overflow: 'hidden', margin: '8px 0' }}>
        <div style={{ height: '100%', borderRadius: 999, width: `${pct}%`, background: warn ? '#e5484d' : 'var(--gold)', transition: 'width 1s linear, background .2s' }} />
      </div>
      <div className="row" style={{ gap: 4, alignItems: 'center' }}>
        <button style={ctrl} onClick={() => adjust(-15)}>−15</button>
        <button style={ctrl} onClick={() => adjust(15)}>+15</button>
        <button style={ctrl} onClick={toggle}>{running ? '⏸' : '▶'}</button>
        <button style={ctrl} onClick={reset}>↺</button>
        <select value={total} onChange={(e) => pick(Number(e.target.value))} style={{ flex: 1, padding: '6px 2px', fontSize: 13 }}>
          {presets.map((s) => <option key={s} value={s}>{fmtRest(s)}</option>)}
        </select>
      </div>
    </div>
  )
}

// --- Cronometro seduta ---
// pausedSec = tempo in cui la seduta è rimasta chiusa (riaperta dopo): non va contato.
function WorkoutClock({ startedAt, pausedSec = 0 }: { startedAt: string; pausedSec?: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const sec = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000) - pausedSec)
  const mm = Math.floor(sec / 60), ss = sec % 60
  // Oltre l'ora "130:54" è largo e poco leggibile: diventa "2h10".
  const label = mm >= 60 ? `${Math.floor(mm / 60)}h${(mm % 60).toString().padStart(2, '0')}` : `${mm}:${ss.toString().padStart(2, '0')}`
  return <span className="muted small" style={{ flex: 'none', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>⏱ {label}</span>
}

// Dettatura vocale della serie: "100 per 8 RIR 2" → riempie i campi.
function VoiceButton({ onFill }: { onFill: (f: VoiceSet) => void }) {
  const [listening, setListening] = useState(false)
  const [heard, setHeard] = useState('')
  const stopRef = useRef<(() => void) | null>(null)
  const clearRef = useRef<number | null>(null)
  useEffect(() => () => { if (clearRef.current) clearTimeout(clearRef.current) }, [])
  if (!isVoiceSupported()) return null

  function toggle() {
    if (listening) { stopRef.current?.(); return }
    if (clearRef.current) clearTimeout(clearRef.current)
    setHeard(''); setListening(true)
    stopRef.current = startRecognition(
      ({ transcript, final }) => {
        setHeard(transcript)
        if (final) {
          onFill(parseVoiceSet(transcript))
          clearRef.current = window.setTimeout(() => setHeard(''), 4000) // il testo sparisce dopo la lettura
        }
      },
      () => { setListening(false); stopRef.current = null },
      () => { setListening(false); stopRef.current = null },
    )
  }

  // Solo il microfono: la scritta occupava una riga intera per una cosa che si
  // capisce dall'icona. Lo spazio liberato resta libero per i tasti nuovi.
  return (
    <>
      <button className={listening ? 'sel tasto-s' : 'ghost tasto-s'}
        onClick={toggle} aria-label={listening ? 'Sto ascoltando, tocca per fermare' : 'Detta la serie'}>
        {listening ? '●' : '🎤'}
      </button>
      {/* Quello che ha capito va detto: e' l'unico modo per accorgerti che ha
          sentito 30 invece di 13. Va a capo da sola, non stringe i tasti. */}
      {(heard || listening) && (
        <p className="muted small" style={{ flexBasis: '100%', margin: '2px 0 0' }}>
          {heard ? `Sentito: “${heard}”` : 'Es: «100 per 8 RIR 2»'}
          <Info text="Dillo così: «100 per 8» oppure «102,5 per 6 RIR 2». Aggiungi «riscaldamento» per marcarla. La voce riempie i campi: controlli e premi Registra serie." />
        </p>
      )}
    </>
  )
}

const SROW = { display: 'grid', gridTemplateColumns: '26px 1fr 1fr 1fr 22px', gap: 6, alignItems: 'center', padding: '8px 2px', borderTop: '1px solid var(--line-soft)', fontVariantNumeric: 'tabular-nums' } as const
/** L'intestazione della tabella: etichette piccole, maiuscole, larghe. */
const SROW_TESTA = { ...SROW, borderTop: 'none', color: 'var(--muted)', fontSize: 10, textTransform: 'uppercase', letterSpacing: '.12em', fontWeight: 600 } as const
/**
 * La riga della serie che stai per fare: evidenziata DENTRO la tabella, dove
 * finira' — non sciolta in fondo come una riga qualsiasi.
 */
const SROW_ORA = { ...SROW, color: 'var(--gold)', background: 'var(--gold-bg)', border: '1px solid #4a3e18', borderRadius: 12, margin: '3px -8px 0', padding: '8px 10px' } as const
/** Kg e reps nella tabella: il carattere dei numeri. */
const NUMT: React.CSSProperties = { fontFamily: 'var(--f-numeri)', fontWeight: 600, fontSize: 19 }

// --- Back off -----------------------------------------------------------------
//
// Scarichi del 20% e continui. Il conto e' banale, ma farlo a mente fra una
// serie e l'altra e' il momento in cui ti sbagli.

const BACK_OFF = 0.8

/** Il -20%, arrotondato a mezzo chilo: 87,5 diventa 70, non 70,000001. */
const scarico = (kg: number) => Math.round(kg * BACK_OFF * 2) / 2

/**
 * Da che carico si scala.
 *
 * L'ultima serie di LAVORO di oggi: il riscaldamento non e' il riferimento di
 * niente. Se oggi non hai ancora registrato nulla vale l'ultima volta che hai
 * fatto questo esercizio, e in mancanza anche di quella il numero che hai nel
 * campo — cosi' il tasto funziona sempre, ma non inventa mai un carico.
 */
function baseScarico(sets: SetEntry[], ultima: SetEntry | null, campo: string): number | null {
  const lavoro = [...sets].reverse().find((s) => !s.isWarmup)
  if (lavoro) return lavoro.weight
  if (ultima) return ultima.weight
  const n = parseNum(campo, { min: 0 })
  return n && n > 0 ? n : null
}

/** Il tasto: dice sempre da quale carico sta scalando, cosi' non devi fidarti. */
function TastoScarico({ base, onSet }: { base: number | null; onSet: (kg: string) => void }) {
  if (base == null) return null
  return (
    <button className="ghost tasto-s"
      onClick={() => onSet(String(scarico(base)))}
      aria-label={`Back off: -20% da ${base} kg`}>
      −20%<small>da {kg(base)}</small>
    </button>
  )
}

/** Il RIR: non si usa quasi mai, quindi e' un tastino e non un riquadro. */
function TastoRir({ valore, onSet }: { valore: number | null; onSet: (v: number | null) => void }) {
  const [aperto, setAperto] = useState(false)
  return (
    <>
      <button className={valore != null ? 'sel tasto-s' : 'ghost tasto-s'} onClick={() => setAperto(true)}>RIR{valore != null ? ` ${valore}` : ''}</button>
      {aperto && <FoglioRir valore={valore} onSet={onSet} onClose={() => setAperto(false)} />}
    </>
  )
}

/**
 * Da che numeri parte la serie numero `n` (contando da 0): quella di pari numero
 * della volta scorsa. Se la volta scorsa il carico non cambiava rispetto alla
 * serie prima, vale quello di OGGI: se sei salito di 2,5, alla seconda non devi
 * rimetterli. Null = la volta scorsa quella serie non c'era.
 */
function partenza(scorsa: SetEntry[], n: number, pesoDiOggi: number | null): { peso: number; reps: number } | null {
  const s = scorsa[n]
  if (!s) return null
  const uguale = n > 0 && scorsa[n - 1].weight === s.weight
  return { peso: uguale && pesoDiOggi != null ? pesoDiOggi : s.weight, reps: s.reps }
}

/** Data breve "22 lug" — nello storico la colonna deve restare stretta e su una riga. */
function shortDate(iso: string): string {
  const [, m, d] = iso.split('-')
  const mesi = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
  return `${Number(d)} ${mesi[Number(m) - 1] ?? ''}`
}

/** Storico esercizio dentro il workout: andamento e1RM + sedute precedenti incolonnate. */
function HistoryPanel({ history }: { history: { date: string; sets: SetEntry[] }[] }) {
  if (history.length === 0) return <p className="muted small">Nessuna seduta precedente.</p>

  // history arriva dalla più recente: per il grafico serve l'ordine cronologico.
  const chrono = [...history].reverse().map((h) => ({ date: h.date, v: bestE1rm(h.sets) })).filter((p) => p.v > 0)
  const first = chrono[0]?.v ?? 0
  const last = chrono[chrono.length - 1]?.v ?? 0
  const trend = first > 0 ? ((last - first) / first) * 100 : 0
  const trendColor = trend > 1 ? 'var(--good)' : trend < -1 ? '#e57373' : 'var(--muted)'

  const W = 300, H = 46, PAD = 6
  const vals = chrono.map((p) => p.v)
  const lo = Math.min(...vals), hi = Math.max(...vals)
  const span = hi - lo || 1
  const pt = (i: number, v: number) => {
    const x = chrono.length === 1 ? W / 2 : PAD + (i / (chrono.length - 1)) * (W - PAD * 2)
    const y = H - PAD - ((v - lo) / span) * (H - PAD * 2)
    return [x, y] as const
  }

  return (
    <div className="card" style={{ padding: '10px 12px', margin: 0 }}>
      {chrono.length >= 2 && (
        <>
          <div className="row spread" style={{ alignItems: 'baseline' }}>
            <span className="muted" style={{ fontSize: 10, letterSpacing: '.08em', textTransform: 'uppercase' }}>Andamento e1RM</span>
            <span style={{ fontSize: 11, color: trendColor }}>{trend > 0 ? '+' : ''}{trend.toFixed(1)}%</span>
          </div>
          <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ marginTop: 4, display: 'block' }}>
            <polyline fill="none" stroke="var(--gold)" strokeWidth="2"
              points={chrono.map((p, i) => pt(i, p.v).join(',')).join(' ')} />
            {chrono.map((p, i) => {
              const [x, y] = pt(i, p.v)
              const isLast = i === chrono.length - 1
              return <circle key={i} cx={x} cy={y} r={isLast ? 3.5 : 2.5} fill={isLast ? '#e9cf72' : 'var(--gold)'} />
            })}
          </svg>
        </>
      )}

      <div style={{ borderTop: chrono.length >= 2 ? '1px solid var(--line)' : 'none', marginTop: chrono.length >= 2 ? 6 : 0, paddingTop: 6 }}>
        {history.map((h, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: i < history.length - 1 ? '1px solid var(--line)' : 'none' }}>
            <span className="muted" style={{ fontSize: 11, flex: '0 0 44px', fontVariantNumeric: 'tabular-nums' }}>{shortDate(h.date)}</span>
            <span style={{ display: 'flex', gap: 4, flex: 1, flexWrap: 'wrap' }}>
              {h.sets.map((s) => (
                <span key={s.id} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 6, background: 'var(--surface-2)', fontVariantNumeric: 'tabular-nums' }}>
                  {s.weight}×{s.reps}
                </span>
              ))}
            </span>
            <span style={{ fontSize: 11, flex: 'none', color: i === 0 ? 'var(--gold)' : 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>
              {Math.round(bestE1rm(h.sets))}
            </span>
          </div>
        ))}
        <div className="muted" style={{ fontSize: 10, textAlign: 'right', marginTop: 6 }}>ultima colonna = e1RM</div>
      </div>
    </div>
  )
}

// Riga della tabella set. Tap = editor completo (kg/reps/RIR/recupero). Mostra RIR e recupero salvati.
function SetRowT({ s, index, prev, isPR }: { s: SetEntry; index: number; prev: string; isPR: boolean }) {
  const [ed, setEd] = useState(false)
  const [w, setW] = useState(String(s.weight))
  const [r, setR] = useState(String(s.reps))
  const [rir, setRir] = useState<number | null>(s.rir ?? null)
  const [rest, setRest] = useState(s.restSec != null ? String(s.restSec) : '')
  if (ed) return (
    <div className="card" style={{ background: 'var(--surface-2)', margin: '4px 0', padding: '8px 10px' }}>
      <div className="row" style={{ gap: 6 }}>
        <div style={{ flex: 1 }}><label className="fl">kg</label><input inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} style={{ width: '100%', textAlign: 'center' }} /></div>
        <div style={{ flex: 1 }}><label className="fl">reps</label><input inputMode="numeric" value={r} onChange={(e) => setR(e.target.value)} style={{ width: '100%', textAlign: 'center' }} /></div>
      </div>
      <div style={{ marginTop: 6 }}>
        <label className="fl">RIR</label>
        <div className="opts" style={{ gridTemplateColumns: 'repeat(6, 1fr)' }}>
          <button className={rir === null ? 'sel' : ''} onClick={() => setRir(null)}>—</button>
          {[0, 1, 2, 3, 4].map((v) => <button key={v} className={rir === v ? 'sel' : ''} onClick={() => setRir(v)}>{v}</button>)}
        </div>
      </div>
      <div style={{ marginTop: 6 }}>
        <label className="fl">Recupero (s) — correggi se il timer ha sbagliato</label>
        <div className="row" style={{ gap: 4 }}>
          <button style={{ padding: '8px 12px' }} onClick={() => setRest(String(Math.max(0, (parseNum(rest, { int: true }) ?? 0) - 15)))}>−15</button>
          <input inputMode="numeric" value={rest} placeholder="—" onChange={(e) => setRest(e.target.value)} style={{ flex: 1, minWidth: 0, textAlign: 'center' }} />
          <button style={{ padding: '8px 12px' }} onClick={() => setRest(String((parseNum(rest, { int: true }) ?? 0) + 15))}>＋15</button>
        </div>
      </div>
      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <button className="ghost" style={{ flex: 1 }} onClick={() => { if (confirm('Eliminare la serie?')) deleteWithUndo('Serie eliminata', () => deleteSet(s.id)) }}>🗑</button>
        <button className="ghost" style={{ flex: 1 }} onClick={() => setEd(false)}>Annulla</button>
        <button className="primary" style={{ flex: 2 }} onClick={async () => {
          const wn = parseNum(w, { min: 0 }), rn = parseNum(r, { min: 1, int: true })
          if (wn == null || rn == null) return
          const restN = rest.trim() === '' ? undefined : (parseNum(rest, { min: 0, max: 3600, int: true }) ?? undefined)
          await updateSet(s.id, { weight: wn, reps: rn, rir: rir ?? undefined, restSec: restN }); setEd(false)
        }}>Salva</button>
      </div>
    </div>
  )
  return (
    <div style={SROW} onClick={() => setEd(true)}>
      <span className="muted small">{s.isWarmup ? 'W' : index}</span>
      <span className="muted small">{prev}</span>
      <span style={NUMT}>{kg(s.weight)}</span>
      <span><span style={NUMT}>{s.reps}</span>{isPR && <span style={{ color: 'var(--gold)', fontWeight: 700, fontSize: 12 }}> PR</span>}
        <span className="muted" style={{ fontSize: 10, fontWeight: 400 }}>{s.rir != null ? ` R${s.rir}` : ''}{s.restSec != null && !s.isWarmup ? ` ⏱${recuperoBreve(s.restSec)}` : ''}</span>
      </span>
      <span style={{ textAlign: 'center', color: 'var(--good)' }}>✓</span>
    </div>
  )
}

/**
 * Lo storico dell'esercizio: lo stato sta qui, il tasto lo disegna chi lo usa.
 *
 * Sta fuori dalla fila dei tasti perche' li' erano nove icone e sul telefono
 * uscivano dallo schermo: questo va accanto al PR, in alto, dove c'e' posto.
 */
function useStorico(exerciseId: string, sessionId: string) {
  const [aperto, setAperto] = useState(false)
  const [righe, setRighe] = useState<{ date: string; sets: SetEntry[] }[]>([])
  useEffect(() => {
    if (aperto && righe.length === 0) exerciseHistory(exerciseId, sessionId).then(setRighe)
  }, [aperto]) // eslint-disable-line react-hooks/exhaustive-deps
  return { aperto, cambia: () => setAperto((v) => !v), righe }
}

/**
 * Una riga del coach divisa in pezzi: «🦠 D1 · @A|B|C · 12-20 · …» →
 * D1 e i pezzi «@A|B|C ·», «12-20 ·»… Si va a capo solo fra un pezzo e
 * l'altro, cosi' «rec 75-90″» non si spezza a meta'. Null se la riga non dice
 * di che seduta e'.
 */
function rigaCoach(r: string): { codice: string; pezzi: string[]; lungo: number } | null {
  const m = r.match(/^🦠\s*(D\d+)\s*·\s*(.+)$/)
  if (!m) return null
  const parti = m[2].replace(/\s*\/\s*/g, '/').split(' · ')
  return { codice: m[1], pezzi: parti.map((p, i) => (i < parti.length - 1 ? `${p} ·` : p)), lungo: m[1].length + m[2].length }
}

/**
 * Gli strumenti di un esercizio: storico, regolazioni, scheda del coach,
 * inclinazione, dischi, spostamenti, elimina.
 *
 * Stanno qui e non dentro la scheda dell'esercizio singolo perche' servono
 * uguali dentro un superset: li' un esercizio resta un esercizio, e prima
 * perdeva tutto — storico, foto della macchina, prescrizione, tutto.
 */
function StrumentiEsercizio({ entry, name, settings, inclinazione, foto, peso, isFirst, isLast, nelGruppo, senzaRiga, onGroup, onUngroup, storicoAperto, onStorico }: {
  entry: ExerciseEntry; name: string; settings: string
  inclinazione?: number; foto?: string
  /** il carico scritto adesso: serve al calcolo dei dischi */
  peso: number
  isFirst: boolean; isLast: boolean
  /** dentro un superset i tasti su/giu' spostano nel giro, non nella seduta */
  nelGruppo?: boolean
  /** c'e' gia' il riquadro dell'obiettivo: la riga della prescrizione non si ripete */
  senzaRiga?: boolean
  onGroup?: () => void
  /** stacca questo esercizio dal superset */
  onUngroup?: () => void
  /** lo storico dell'esercizio: lo stato sta in chi lo mostra */
  storicoAperto?: boolean
  onStorico?: () => void
}) {
  const [showSettings, setShowSettings] = useState(false)
  const [showCoach, setShowCoach] = useState(false)
  const [inclina, setInclina] = useState(false)
  const [dischi, setDischi] = useState(false)
  const [fotoGrande, setFotoGrande] = useState(false)
  const [altro, setAltro] = useState(false)
  useIndietroSe(altro, () => setAltro(false))
  useIndietroSe(fotoGrande, () => setFotoGrande(false))
  const [sostituisci, setSostituisci] = useState(false)
  const fotoRef = useRef<HTMLInputElement>(null)
  // Sostituito in questa seduta: l'originale della scheda, per il nome e per la
  // prescrizione del coach, che vale ancora. E il muscolo, per il filtro.
  const originale = useLiveQuery(async () => (entry.alPostoDi ? (await getExercise(entry.alPostoDi)) ?? null : null), [entry.alPostoDi])
  const attuale = useLiveQuery(() => getExercise(entry.exerciseId), [entry.exerciseId])
  // Le note stanno in un campo solo, ma sono di due mani diverse: quelle del
  // coach cominciano col 🦠 e le scrive l'import, le altre le scrivi tu.
  const righe = (settings ?? '').split(String.fromCharCode(10)).map((x) => x.trim()).filter(Boolean)
  const righeCoach = righe.filter((x) => x.startsWith('🦠'))
  const mieNote = righe.filter((x) => !x.startsWith('🦠')).join(String.fromCharCode(10))
  // Quelle da mostrare: dell'originale, se l'hai sostituito e lui le aveva.
  // Si salvano invece sempre le sue, sull'esercizio che stai facendo.
  const coachOriginale = (originale?.settings ?? '').split(String.fromCharCode(10)).map((x) => x.trim()).filter((x) => x.startsWith('🦠'))
  // La scheda da cui viene la seduta. Se e' una messa da parte, valgono le righe
  // che si e' portata via: nelle note ci sono quelle del piano in uso.
  const scheda = useLiveQuery(async () => {
    const [s, u] = await Promise.all([getSession(entry.sessionId), getUser()])
    const t = s?.srcTemplateId ? await getTemplate(s.srcTemplateId) : undefined
    return { codice: t?.name.match(/\b(D\d+)\b/)?.[1] ?? '', tenuta: !!t?.fuoriPiano, riga: t?.fuoriPiano ? rigaTenuta(t, entry.alPostoDi ?? entry.exerciseId) : null, sua: schedaDiRs(u, t), prima: s ? notaPrima(u, t, entry.exerciseId, s.date) : null }
  }, [entry.sessionId, entry.exerciseId, entry.alPostoDi])
  const oggi = scheda?.codice
  const coachMostrate = (scheda?.tenuta ? (scheda.riga ? [scheda.riga] : []) : coachOriginale.length ? coachOriginale : righeCoach)
    .map((x) => (conEp() && !scheda?.sua ? conNumeri(x) : x))
  const scrivi = (x: string) => (scheda?.sua ? x : <Nome testo={x} />)
  // Lo stesso esercizio in due sedute del coach: una colonna per seduta, larga
  // quanto il suo testo. Quella di oggi piena, l'altra attenuata.
  const colonne = coachMostrate.map(rigaCoach)
  const affiancate = colonne.length > 1 && colonne.every(Boolean)

  return (
    <>
      {/* Sostituito: si vede cosa c'era nella scheda, e si torna con un tocco. */}
      {originale && (
        <div className="row" style={{ gap: 8, justifyContent: 'center', alignItems: 'baseline', flexWrap: 'wrap' }}>
          <span className="muted small">⇄ al posto di <strong style={{ color: 'var(--text)', fontWeight: 600 }}>{originale.name}</strong></span>
          <button className="chip" style={{ padding: '2px 9px', fontSize: 11.5 }}
            onClick={() => void sostituisciEsercizio(entry.id, originale.id)}>↺ torna</button>
        </div>
      )}
      {/* Sei tasti uguali, a icona: regolazioni, storico, superset, su, giu' e
          «⋯». Le cose che servono una volta ogni tanto — inclinazione, dischi,
          togliere l'esercizio — stanno dentro «⋯». Prima erano otto emoji in
          fila, di famiglie diverse, e la riga sembrava un cassetto. */}
      <div className="row" style={{ gap: 8, justifyContent: 'center', flexWrap: 'nowrap' }}>
        {/* Due taccuini diversi: quello che ha prescritto lui e quello che hai
            capito tu della macchina. */}
        <button className={showSettings ? 'strumento on' : 'strumento'} onClick={() => { setShowSettings((v) => !v); setShowCoach(false) }}
          aria-label="Le tue regolazioni"><Icona nome="regolazioni" /></button>
        {onStorico && (
          <button className={storicoAperto ? 'strumento on' : 'strumento'} onClick={onStorico} aria-label="Storico">
            <Icona nome="storico" />
          </button>
        )}
        {onGroup && <button className="strumento" onClick={onGroup} aria-label="Abbina in superset"><Icona nome="coppia" /></button>}
        {/* Dentro un giro «stacca» toglie questo esercizio dal superset; le
            frecce spostano dentro il giro (A↔B), non dentro la seduta. */}
        {onUngroup && <button className="strumento" onClick={onUngroup} aria-label="Stacca dal superset"><Icona nome="stacca" /></button>}
        <button className="strumento" disabled={isFirst}
          onClick={() => (nelGruppo ? moveInGroup(entry.id, -1) : moveExerciseEntry(entry.id, -1))} aria-label="Sposta su"><Icona nome="su" /></button>
        <button className="strumento" disabled={isLast}
          onClick={() => (nelGruppo ? moveInGroup(entry.id, 1) : moveExerciseEntry(entry.id, 1))} aria-label="Sposta giù"><Icona nome="giu" /></button>
        <button className={altro ? 'strumento on' : 'strumento'} onClick={() => setAltro((v) => !v)} aria-label="Altro" aria-expanded={altro}>
          <Icona nome="altro" />
        </button>
      </div>
      {altro && (
        <div className="row" style={{ gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
          {/* L'inclinazione dello schienale: «panca a 80°» regolata a occhio non e'
              lo stesso esercizio della settimana prima. */}
          <button className={inclinazione != null ? 'chip on' : 'chip'} onClick={() => { setAltro(false); setInclina(true) }}>
            📐 Inclinazione{inclinazione != null ? ` ${inclinazione}°` : ''}
          </button>
          {/* I dischi da caricare: 82,5 kg col bilanciere da 20 sono 31,25 per
              lato, e farlo a mente fra due serie e' come si sbaglia carico. */}
          <button className="chip" onClick={() => { setAltro(false); setDischi(true) }}>⚖ Dischi</button>
          {/* Un'altra macchina per lo stesso lavoro, solo oggi: la scheda resta. */}
          <button className="chip" onClick={() => { setAltro(false); setSostituisci(true) }}>⇄ Sostituisci</button>
          <button className="chip" style={{ color: '#e57373' }}
            onClick={() => { setAltro(false); if (confirm(`Rimuovere ${name}?`)) deleteWithUndo(`${name} rimosso dalla seduta`, () => deleteExerciseEntry(entry.id)) }}>
            🗑 Rimuovi esercizio
          </button>
        </div>
      )}
      {sostituisci && (
        <ExercisePicker titolo={`Al posto di ${originale?.name ?? name}`}
          muscolo={(originale ?? attuale)?.muscle ?? null}
          onPick={async (id) => { await sostituisciEsercizio(entry.id, id); setSostituisci(false) }}
          onClose={() => setSostituisci(false)} />
      )}
      {/* Chiuse, si vedono lo stesso: sono due righe, e servono mentre carichi. */}
      {!showSettings && (mieNote || foto || inclinazione != null) && (
        <div className="row" style={{ gap: 8, justifyContent: 'center', alignItems: 'center' }}>
          {foto && (
            <img src={foto} alt="" onClick={() => setFotoGrande(true)}
              style={{ width: 34, height: 34, objectFit: 'cover', borderRadius: 7, display: 'block', flex: 'none', cursor: 'pointer' }} />
          )}
          {mieNote && <span className="muted small">⚙ {mieNote}</span>}
          {inclinazione != null && <span className="muted small">📐 {inclinazione}°</span>}
        </div>
      )}
      {/* La prescrizione si tocca per aprire la scheda intera del coach: il
          tasto 🦠 nella fila non serve piu'. */}
      {!senzaRiga && !showCoach && coachMostrate.length > 0 && (
        <button className={scheda?.sua ? 'di-rs' : undefined} onClick={() => { setShowCoach(true); setShowSettings(false) }}
          style={{ background: 'none', border: 0, padding: 0, borderRadius: 0, fontSize: 12.5, color: 'var(--rs-riga)', textAlign: 'center', lineHeight: 1.45, ...(affiancate ? { width: '100%' } : {}) }}>
          {affiancate ? (
            <span style={{ display: 'grid', gridTemplateColumns: colonne.map((c) => `${c!.lungo}fr`).join(' '), fontSize: 11.5, lineHeight: 1.4, textAlign: 'left' }}>
              {colonne.map((c, i) => (
                <span key={i} style={{
                  padding: '0 8px', minWidth: 0, display: 'flex', flexWrap: 'wrap', columnGap: 4, alignContent: 'flex-start',
                  ...(i ? { borderLeft: '1px solid #3a1d1a' } : {}),
                  ...(oggi && c!.codice !== oggi ? { opacity: .5 } : {}),
                }}>
                  <span style={{ whiteSpace: 'nowrap', fontWeight: 700, color: 'var(--rs-codice)' }}>{scrivi(`🦠 ${c!.codice}`)}</span>
                  {c!.pezzi.map((p, j) => <span key={j} style={p.length <= 24 ? { whiteSpace: 'nowrap' } : undefined}>{p}</span>)}
                </span>
              ))}
            </span>
          ) : scrivi(coachMostrate.join(' · '))}
        </button>
      )}
      {scheda?.prima && !showCoach && <NotaPrima nota={scheda.prima} />}
      {showSettings && (
        <textarea defaultValue={mieNote} rows={2} placeholder="Regolazioni macchina: sellino, poggiapetto…" style={{ width: '100%' }}
          // Si riscrivono solo le tue righe: quelle del coach si rimettono
          // com'erano, altrimenti scrivere «sellino 4» cancellerebbe la scheda.
          onBlur={(e) => setExerciseSettings(entry.exerciseId, [e.target.value.trim(), ...righeCoach].filter(Boolean).join('\n'))} />
      )}

      {/* La foto sta con le TUE regolazioni: «piede a metà pedana, punta in
          fuori» in una foto si vede, scritto la settimana dopo vuol dire
          un'altra cosa. */}
      {showSettings && (
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          {foto && (
            <img src={foto} alt="Come si sta sulla macchina" onClick={() => setFotoGrande(true)}
              style={{ width: 54, height: 54, objectFit: 'cover', borderRadius: 8, display: 'block', cursor: 'pointer' }} />
          )}
          <button className="chip" onClick={() => fotoRef.current?.click()}>{foto ? 'Cambia foto' : '＋ Foto'}</button>
          {foto && (
            <button className="chip" style={{ color: '#e57373' }}
              onClick={() => setExerciseFoto(entry.exerciseId, undefined)}>Togli</button>
          )}
          <input ref={fotoRef} type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try { await setExerciseFoto(entry.exerciseId, await fotoRidotta(f, 1100)) } catch { alert('Foto non leggibile.') }
          }} />
        </div>
      )}

      {fotoGrande && foto && createPortal(
        <div onClick={() => setFotoGrande(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 1100, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <img src={foto} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        </div>,
        document.body,
      )}
      {showCoach && (
        <div className={scheda?.sua ? 'card di-rs' : 'card'} style={{ padding: '10px 12px', borderColor: 'var(--rs)' }} onClick={() => setShowCoach(false)}>
          {coachMostrate.map((r, i) => <p key={i} className="small" style={{ margin: i ? '6px 0 0' : 0, ...(scheda?.sua ? { color: 'var(--rs-riga)' } : {}) }}>{scrivi(r)}</p>)}
          <p className="muted" style={{ fontSize: 11, margin: '8px 0 0' }}>Scritte dal protocollo: si aggiornano da sole, non si modificano qui.</p>
        </div>
      )}
      {dischi && <Dischi peso={peso} onClose={() => setDischi(false)} />}
      {inclina && (
        <Inclinometro valore={inclinazione}
          onSalva={(g) => setExerciseInclinazione(entry.exerciseId, g)}
          onClose={() => setInclina(false)} />
      )}
    </>
  )
}

function EntryCard({ entry, name, settings, inclinazione, foto, sessionId, restSec, pos, total, restNode, isFirst, isLast, onLogged, onPrev, onNext, onGroup }: {
  entry: ExerciseEntry; name: string; settings: string; inclinazione?: number; foto?: string; sessionId: string; restSec: number
  pos: number; total: number; restNode: React.ReactNode; isFirst: boolean; isLast: boolean
  onLogged: (sec: number, exerciseId: string, setId?: string) => void; onPrev?: () => void; onNext?: () => void
  onGroup?: () => void
}) {
  const lette = useLiveQuery(() => setsOf(entry.id), [entry.id])
  const sets = lette ?? []
  const [w, setW] = useState('')
  const [r, setR] = useState('')
  const [rir, setRir] = useState<number | null>(null)
  const [warmup, setWarmup] = useState(false)
  const [hint, setHint] = useState<SetEntry | null>(null)
  /** La serie che non e' entrata nel database: va detto subito, non il giorno dopo. */
  const [guasto, setGuasto] = useState<string | null>(null)
  const [histBest, setHistBest] = useState(0)
  const [prevSets, setPrevSets] = useState<SetEntry[]>([])
  // Finche' lo storico non e' arrivato non si precompila niente: riempire coi
  // dati sbagliati e poi non correggerli piu' e' peggio che aspettare un istante.
  const [prevPronti, setPrevPronti] = useState(false)
  const prefilled = useRef(false)
  const storico = useStorico(entry.exerciseId, sessionId)
  // Col piano a settimane: serie e kg di oggi. Senza, tutto resta sulla volta scorsa.
  const ob = useObiettivo(entry)

  useEffect(() => { lastWorkingSet(entry.exerciseId, sessionId).then(setHint) }, [entry.exerciseId, sessionId])
  useEffect(() => { historicalBestE1rm(entry.exerciseId, sessionId).then(setHistBest) }, [entry.exerciseId, sessionId])
  useEffect(() => { serieDellaScorsa(entry.exerciseId, sessionId).then((s) => { setPrevSets(s); setPrevPronti(true) }) }, [entry.exerciseId, sessionId])
  /*
   * Il riferimento della serie che stai per fare e' la serie di PARI NUMERO
   * della volta scorsa: la prima con la prima, la seconda con la seconda.
   *
   * Prima si copiava l'ultima serie in assoluto, che e' quasi sempre la piu'
   * scarica della giornata: aprivi l'esercizio e la prima serie partiva dal peso
   * con cui l'avevi chiuso. Se la scorsa volta ne avevi fatte meno, vale
   * l'ultima che c'era.
   */
  const diLavoro = sets.filter((s) => !s.isWarmup)
  const fatte = diLavoro.length
  const finito = !!ob && fatte >= ob.serie.length
  const daFare = prevSets[fatte] ?? prevSets[prevSets.length - 1] ?? hint

  useEffect(() => {
    // Anche le serie di oggi devono essere arrivate: senza, rientrando a meta'
    // esercizio la seconda serie partirebbe coi numeri della prima.
    if (prefilled.current || !prevPronti || !lette || ob === undefined) return
    if (ob) {
      const { peso, reps } = partenzaObiettivo(ob, diLavoro, prevSets)
      setW(peso == null ? '' : String(peso)); setR(String(reps)); prefilled.current = true
      return
    }
    // Rientrando a meta' esercizio: come se non fossi mai uscito.
    const ultimaOggi = [...lette].reverse().find((s) => !s.isWarmup)
    const da = partenza(prevSets, fatte, ultimaOggi?.weight ?? null)
      ?? (ultimaOggi ? { peso: ultimaOggi.weight, reps: ultimaOggi.reps } : daFare && { peso: daFare.weight, reps: daFare.reps })
    if (da) { setW(String(da.peso)); setR(String(da.reps)); prefilled.current = true }
  }, [daFare, prevPronti, lette, ob]) // eslint-disable-line react-hooks/exhaustive-deps

  const canAdd = parseNum(w, { min: 0 }) != null && parseNum(r, { min: 1, int: true }) != null
  const stepKg = (d: number) => setW((v) => String(Math.max(0, +((parseNum(v, { min: 0 }) ?? 0) + d * PASSO_KG).toFixed(2))))

  function fillFromVoice(f: VoiceSet) {
    if (f.weight != null) setW(String(f.weight))
    if (f.reps != null) setR(String(f.reps))
    if (f.rir != null) setRir(f.rir)
    if (f.warmup) setWarmup(true)
  }
  async function add() {
    const wn = parseNum(w, { min: 0 }), rn = parseNum(r, { min: 1, int: true })
    if (wn == null || rn == null) return
    // Il recupero salvato sulla serie = il timer scelto per questo esercizio (non il tempo misurato).
    // Se durante il recupero cambi preset, il parent aggiorna questa serie via l'id qui sotto.
    // RIR lasciato vuoto su una serie di lavoro = 0 (a esaurimento); sul riscaldamento resta assente.
    const rirToSave = warmup ? (rir ?? undefined) : (rir ?? 0)
    try {
      const id = await addSet(entry.id, { weight: wn, reps: rn, rir: rirToSave, isWarmup: warmup, restSec: warmup ? undefined : restSec })
      setGuasto(null)
      setRir(null); setWarmup(false)
      const dopo = warmup ? null : ob ? partenzaObiettivo(ob, [...diLavoro, { weight: wn, reps: rn }], prevSets) : partenza(prevSets, fatte + 1, wn)
      if (dopo && dopo.peso != null) { setW(String(dopo.peso)); setR(String(dopo.reps)) }
      if (!warmup) onLogged(restSec, entry.exerciseId, id)
    } catch (e) {
      // Kg e reps restano dove sono: ritocchi il tasto e basta.
      setGuasto((e as Error).message)
    }
  }

  let wIdx = 0
  return (
    <div className="col" style={{ gap: 10 }}>
      {/* Header centrato con ‹ prev / next › ai lati del titolo (sempre visibili) */}
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <button className="ghost" style={{ padding: '10px 12px', visibility: onPrev ? 'visible' : 'hidden' }} onClick={onPrev} aria-label="Esercizio precedente">‹</button>
        <div style={{ textAlign: 'center', minWidth: 0, flex: 1 }}>
          <div className="eyebrow">Esercizio {pos} di {total}</div>
          <h2 style={{ margin: '3px 0 7px', fontSize: 26, lineHeight: 1.15 }}>{name}</h2>
          <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
            <span className="chip" style={{ padding: '3px 10px' }}>
              {/* Non «l'ultima serie» ma quella che stai per rifare: la stessa
                  serie della volta scorsa. */}
              {daFare ? `${fatte + 1}ª · scorsa ${kg(daFare.weight)} × ${daFare.reps}` : 'Prima volta'}
            </span>
            {histBest > 0 && <span className="chip on" style={{ padding: '3px 10px', fontWeight: 600 }}>PR {Math.round(histBest)}</span>}
          </div>
        </div>
        <button className="ghost" style={{ padding: '10px 12px', visibility: onNext ? 'visible' : 'hidden' }} onClick={onNext} aria-label="Esercizio successivo">›</button>
      </div>

      {/* Gli strumenti dell'esercizio: stanno in un componente solo, perche
          servono uguali dentro un superset. */}
      <StrumentiEsercizio entry={entry} name={name} settings={settings}
        inclinazione={inclinazione} foto={foto}
        peso={parseNum(w, { min: 0, max: 1000 }) ?? 0}
        isFirst={isFirst} isLast={isLast} onGroup={onGroup} senzaRiga={!!ob}
        storicoAperto={storico.aperto} onStorico={storico.cambia} />
      {storico.aperto && <HistoryPanel history={storico.righe} />}
      <RigaFastidio entry={entry} />
      {ob && <RiquadroObiettivo ob={ob} sets={sets} entry={entry} />}

      {/* Tabella set */}
      <div className="card" style={{ padding: '4px 12px 8px', margin: 0 }}>
        <div style={SROW_TESTA}>
          <span>Set</span><span>Prec.</span><span>Kg</span><span>Reps</span><span />
        </div>
        {sets.map((s) => {
          if (!s.isWarmup) wIdx++
          const idx = s.isWarmup ? 0 : wIdx
          const prev = s.isWarmup ? '—' : (prevSets[idx - 1] ? `${kg(prevSets[idx - 1].weight)}×${prevSets[idx - 1].reps}` : '—')
          return <SetRowT key={s.id} s={s} index={idx} prev={prev} isPR={!s.isWarmup && histBest > 0 && e1rm(s.weight, s.reps) > histBest} />
        })}
        {(!finito || warmup) && <div style={SROW_ORA}>
          <span style={{ ...NUMT, fontSize: 16 }}>{warmup ? 'W' : sets.filter((x) => !x.isWarmup).length + 1}</span>
          {/* La riga che stai per registrare: il precedente e' la serie di pari
              numero della volta scorsa, come nelle righe gia' fatte sopra. */}
          <span className="muted small">{daFare ? `${kg(daFare.weight)}×${daFare.reps}` : '—'}</span>
          <span style={NUMT}>{w === '' ? '—' : w.replace('.', ',')}</span>
          <span style={NUMT}>{r === '' ? '—' : r}</span>
          <span style={{ textAlign: 'center' }}>○</span>
        </div>}
      </div>

      {/* I kg coi tasti grandi, le reps a striscia: un tocco e fatto. */}
      <RigaKg valore={w} onSet={setW} onPasso={stepKg} scorsa={daFare?.weight ?? null} piano={ob ? pesoPiano(ob, diLavoro) : undefined} warmup={warmup} />
      <StrisciaReps valore={r} onSet={setR} scorsa={daFare?.reps ?? null} />

      {/* Barra recupero (sotto le card, come nel mockup) */}
      {restNode}

      {/* Riscaldamento · back off · voce · RIR, e a destra il fastidio. */}
      <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className={warmup ? 'sel tasto-s' : 'ghost tasto-s'} onClick={() => setWarmup((v) => !v)}>Risc.</button>
        <TastoScarico base={baseScarico(sets, daFare, w)} onSet={setW} />
        <VoiceButton onFill={fillFromVoice} />
        <TastoRir valore={rir} onSet={setRir} />
        <TastoFastidio entry={entry} name={name} onNext={onNext} />
      </div>

      {guasto && <AvvisoSerie testo={guasto} />}

      {/* Registra serie */}
      {finito && !warmup && onNext ? (
        <div className="row" style={{ gap: 8 }}>
          <button className="ghost" style={{ flex: '0 0 118px', height: 52, fontSize: 13.5 }} disabled={!canAdd} onClick={add}>＋ Serie {fatte + 1}</button>
          <button className="primary" style={{ flex: 1, height: 52, fontSize: 16 }} onClick={onNext}>Prossimo esercizio ›</button>
        </div>
      ) : (
        <button className="primary" style={{ width: '100%', padding: '15px', fontSize: 16 }} disabled={!canAdd} onClick={add}>
          {warmup ? '✓ Registra riscaldamento' : `✓ Registra serie ${fatte + 1}`}
        </button>
      )}
    </div>
  )
}

/** Il peggio non e' una serie non salvata: e' una serie non salvata in silenzio. */
function AvvisoSerie({ testo }: { testo: string }) {
  return (
    <div className="card" style={{ margin: 0, padding: '8px 10px', borderColor: '#e57373' }}>
      <p className="small" style={{ margin: 0, color: '#e57373' }}>⚠ {testo} Riprova col tasto qui sotto.</p>
      <p className="muted" style={{ fontSize: 11, margin: '4px 0 0' }}>
        Se l'app si chiude prima, la serie non e' persa: torna al riavvio.
      </p>
    </div>
  )
}

type Block =
  | { kind: 'single'; entry: ExerciseEntry }
  | { kind: 'group'; id: string; entries: ExerciseEntry[] }

/** Scelta degli esercizi da abbinare: 1 o 2 in più, per superset o triset. */
function GroupPicker({ fromEntryId, entries, nameOf, onClose }: {
  sessionId: string; fromEntryId: string; entries: ExerciseEntry[]
  nameOf: (id: string) => string; onClose: () => void
}) {
  useIndietro(onClose)
  const [sel, setSel] = useState<string[]>([])
  const others = entries.filter((e) => e.id !== fromEntryId && !e.groupId)
  const from = entries.find((e) => e.id === fromEntryId)

  return createPortal(
    <div onClick={onClose}
      style={{ position: 'fixed', left: 0, right: 0, top: 'var(--vvtop, 0px)', height: 'var(--vvh, 100dvh)', zIndex: 1000, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(520px, 100%)', maxHeight: '92%', overflowY: 'auto', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, padding: '14px 16px', margin: '0 8px' }}>
        <div className="row spread" style={{ alignItems: 'center', marginBottom: 8 }}>
          <strong>Abbina a {from ? nameOf(from.exerciseId) : ''}</strong>
          <button className="ghost" style={{ width: 36, height: 36, padding: 0, display: 'grid', placeItems: 'center' }} onClick={onClose}>✕</button>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>
          Scegline uno (superset) o due (triset): si eseguono di fila, il recupero parte a fine giro.
        </p>

        {others.length === 0 && <p className="muted small">Nessun altro esercizio libero in questa seduta.</p>}
        {others.map((e) => {
          const on = sel.includes(e.id)
          return (
            <div key={e.id} onClick={() => setSel((s) => on ? s.filter((x) => x !== e.id) : s.length >= 2 ? s : [...s, e.id])}
              className="row spread"
              style={{ alignItems: 'center', padding: '10px 2px', borderTop: '1px solid var(--line)', cursor: 'pointer' }}>
              <span>{nameOf(e.exerciseId)}</span>
              <span style={{ width: 20, height: 20, borderRadius: 6, border: '1px solid var(--line)', background: on ? 'var(--gold)' : 'transparent', color: '#1a1400', display: 'grid', placeItems: 'center', fontSize: 13 }}>{on ? '✓' : ''}</span>
            </div>
          )
        })}

        <div className="row" style={{ gap: 6, marginTop: 12 }}>
          <button className="ghost" style={{ flex: 1 }} onClick={onClose}>Annulla</button>
          <button className="primary" style={{ flex: 2 }} disabled={sel.length === 0}
            onClick={async () => { await groupEntries([fromEntryId, ...sel]); onClose() }}>
            {sel.length === 2 ? 'Crea triset' : 'Crea superset'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

const GROUP_LABEL = ['A', 'B', 'C']

/**
 * Un esercizio dentro un superset. Le serie già fatte stanno nella STESSA tabella
 * dell'esercizio singolo: si toccano per correggere kg/reps/RIR/recupero o eliminarle.
 */
function GroupExercise({ entry, name, settings, inclinazione, foto, values, onChange, isFirst, isLast, onUngroup }: {
  entry: ExerciseEntry; name: string
  settings: string; inclinazione?: number; foto?: string
  values: { w: string; r: string; rir: number | null }
  onChange: (v: { w: string; r: string; rir: number | null }) => void
  isFirst: boolean; isLast: boolean
  onUngroup: () => void
}) {
  const label = GROUP_LABEL[entry.groupOrder ?? 0] ?? '?'
  // Reattivo: correggendo o eliminando una serie la tabella si aggiorna da sola.
  const sets = useLiveQuery(() => setsOf(entry.id), [entry.id]) ?? []
  const [prevSets, setPrevSets] = useState<SetEntry[]>([])
  const [histBest, setHistBest] = useState(0)
  const storico = useStorico(entry.exerciseId, entry.sessionId)
  const ob = useObiettivo(entry)

  useEffect(() => { serieDellaScorsa(entry.exerciseId, entry.sessionId).then(setPrevSets) }, [entry.exerciseId, entry.sessionId])
  useEffect(() => { historicalBestE1rm(entry.exerciseId, entry.sessionId).then(setHistBest) }, [entry.exerciseId, entry.sessionId])

  // Il riferimento della serie che stai per fare: la serie di PARI NUMERO della
  // volta scorsa. Se la scorsa volta ne avevi fatte meno, vale l'ultima che c'era.
  const fatte = sets.filter((s) => !s.isWarmup).length
  const prev = prevSets[fatte] ?? prevSets[prevSets.length - 1] ?? null

  let wIdx = 0
  return (
    <div className="card" style={{ margin: 0, padding: '10px 12px' }}>
      <div className="row spread" style={{ alignItems: 'baseline' }}>
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <span style={{ color: 'var(--gold)', fontWeight: 700, marginRight: 6 }}>{label}</span>{name}
        </span>
        <span className="row" style={{ gap: 6, alignItems: 'center', flex: 'none', marginLeft: 8 }}>
          <span className="muted small">
            {prev ? `${fatte + 1}ª · scorsa ${kg(prev.weight)} × ${prev.reps}` : 'prima volta'}
          </span>
        </span>
      </div>
      {storico.aperto && <HistoryPanel history={storico.righe} />}

      {/* Gli stessi strumenti dell'esercizio singolo: dentro un giro un
          esercizio resta un esercizio. */}
      <div style={{ marginTop: 6 }}>
        <StrumentiEsercizio entry={entry} name={name} settings={settings}
          inclinazione={inclinazione} foto={foto}
          peso={parseNum(values.w, { min: 0, max: 1000 }) ?? 0}
          isFirst={isFirst} isLast={isLast} nelGruppo senzaRiga={!!ob} onUngroup={onUngroup}
          storicoAperto={storico.aperto} onStorico={storico.cambia} />
      </div>
      <RigaFastidio entry={entry} />
      {ob && <div style={{ marginTop: 8 }}><RiquadroObiettivo ob={ob} sets={sets} entry={entry} /></div>}

      {sets.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <div style={SROW_TESTA}>
            <span>Set</span><span>Prec.</span><span>Kg</span><span>Reps</span><span />
          </div>
          {sets.map((s) => {
            if (!s.isWarmup) wIdx++
            const idx = s.isWarmup ? 0 : wIdx
            const p = s.isWarmup ? '—' : (prevSets[idx - 1] ? `${kg(prevSets[idx - 1].weight)}×${prevSets[idx - 1].reps}` : '—')
            return <SetRowT key={s.id} s={s} index={idx} prev={p} isPR={!s.isWarmup && histBest > 0 && e1rm(s.weight, s.reps) > histBest} />
          })}
        </div>
      )}

      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <div style={{ flex: 1 }}>
          <label className="fl">kg</label>
          <input inputMode="decimal" value={values.w} onChange={(e) => onChange({ ...values, w: e.target.value })}
            style={{ textAlign: 'center', fontFamily: 'var(--f-numeri)', fontSize: 22, fontWeight: 600, padding: '6px 4px', fontVariantNumeric: 'tabular-nums' }} />
        </div>
        <div style={{ flex: 1 }}>
          <label className="fl">reps</label>
          <input inputMode="numeric" value={values.r} onChange={(e) => onChange({ ...values, r: e.target.value })}
            style={{ textAlign: 'center', fontFamily: 'var(--f-numeri)', fontSize: 22, fontWeight: 600, padding: '6px 4px', fontVariantNumeric: 'tabular-nums' }} />
        </div>
      </div>
      {/* Nel giro kg e reps si scrivono: due strisce non ci stanno. I tastini sono gli stessi. */}
      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <TastoScarico base={baseScarico(sets, prev, values.w)} onSet={(kg) => onChange({ ...values, w: kg })} />
        <TastoRir valore={values.rir} onSet={(rir) => onChange({ ...values, rir })} />
        <TastoFastidio entry={entry} name={name} />
      </div>
    </div>
  )
}

/**
 * Blocco superset/triset: compili tutti gli esercizi e chiudi il giro con un tocco.
 * Il recupero parte solo a fine giro — è il senso stesso del superset.
 */
function GroupCard({ entries, nameOf, datiOf, restSec, pos, total, restNode, onLogged, onPrev, onNext, onUngroup, onStacca }: {
  entries: ExerciseEntry[]
  nameOf: (id: string) => string
  /** regolazioni, inclinazione e foto dell'esercizio: servono ai suoi strumenti */
  datiOf: (id: string) => { settings: string; inclinazione?: number; foto?: string }
  restSec: number
  pos: number; total: number
  restNode: React.ReactNode
  onLogged: (sec: number, exerciseId: string) => void
  onPrev?: () => void; onNext?: () => void
  onUngroup: () => void
  /** stacca UN esercizio dal giro, lasciando in piedi gli altri */
  onStacca: (entryId: string) => void
}) {
  const sorted = [...entries].sort((a, b) => (a.groupOrder ?? 0) - (b.groupOrder ?? 0))
  const [vals, setVals] = useState<Record<string, { w: string; r: string; rir: number | null }>>({})
  const [guasto, setGuasto] = useState<string | null>(null)
  const [prevByEntry, setPrevByEntry] = useState<Record<string, SetEntry[]>>({})
  const [obByEntry, setObByEntry] = useState<Record<string, Obiettivo | null>>({})
  const ids = sorted.map((e) => e.id).join(',')
  // Serie di tutti gli esercizi del gruppo, reattive: giri e precompilazione restano allineati.
  const setsByEntry = useLiveQuery(async () => {
    const m: Record<string, SetEntry[]> = {}
    for (const e of sorted) m[e.id] = await setsOf(e.id)
    return m
  }, [ids]) ?? {}

  // Le serie della volta scorsa, per ogni esercizio del gruppo: servono INTERE,
  // perche' il riferimento e' la serie di pari numero, non l'ultima.
  useEffect(() => {
    let alive = true
    Promise.all(sorted.map(async (e) => ({ id: e.id, sets: await serieDellaScorsa(e.exerciseId, e.sessionId), ob: await obiettivoEntry(e.sessionId, e.exerciseId, e.alPostoDi).catch(() => null) })))
      .then((rows) => {
        if (!alive) return
        const p: Record<string, SetEntry[]> = {}
        const o: Record<string, Obiettivo | null> = {}
        for (const r of rows) { p[r.id] = r.sets; o[r.id] = r.ob }
        setPrevByEntry(p)
        setObByEntry(o)
      })
    return () => { alive = false }
  }, [ids]) // eslint-disable-line react-hooks/exhaustive-deps

  /*
   * Precompilazione: la serie di PARI NUMERO della volta scorsa.
   *
   * Prima si copiava l'ultima serie fatta — oggi o la volta scorsa — e cosi' la
   * prima serie partiva dal peso dell'ultima, che e' quasi sempre il piu' basso
   * della giornata. Se la scorsa volta ne avevi fatte meno, vale l'ultima che c'era.
   */
  useEffect(() => {
    setVals((old) => {
      const next = { ...old }
      for (const e of sorted) {
        if (next[e.id]) continue
        const fatte = (setsByEntry[e.id] ?? []).filter((s) => !s.isWarmup).length
        const scorsa = prevByEntry[e.id] ?? []
        const ob = obByEntry[e.id]
        if (ob && setsByEntry[e.id]) {
          const { peso, reps } = partenzaObiettivo(ob, setsByEntry[e.id].filter((s) => !s.isWarmup), scorsa)
          next[e.id] = { w: peso == null ? '' : String(peso), r: String(reps), rir: null }
          continue
        }
        const src = scorsa[fatte] ?? scorsa[scorsa.length - 1]
        if (!src) continue
        next[e.id] = { w: String(src.weight), r: String(src.reps), rir: null }
      }
      return next
    })
  }, [ids, setsByEntry, prevByEntry, obByEntry]) // eslint-disable-line react-hooks/exhaustive-deps

  const rounds = Math.min(...sorted.map((e) => (setsByEntry[e.id] ?? []).filter((s) => !s.isWarmup).length))
  const ready = sorted.every((e) => {
    const v = vals[e.id]
    return v && parseNum(v.w, { min: 0 }) != null && parseNum(v.r, { min: 1, int: true }) != null
  })

  /** Chiude il giro: una serie per ogni esercizio del gruppo, poi parte il recupero. */
  async function closeRound() {
    for (const [i, e] of sorted.entries()) {
      const v = vals[e.id]
      const wn = parseNum(v.w, { min: 0 }), rn = parseNum(v.r, { min: 1, int: true })
      if (wn == null || rn == null) continue
      // Il recupero sta solo sull'ULTIMO esercizio del giro: fra A e B non ti
      // fermi — e' il senso del superset. Scriverlo su tutti metteva nel report
      // un recupero che non hai mai fatto.
      const ultimo = i === sorted.length - 1
      try {
        await addSet(e.id, { weight: wn, reps: rn, rir: v.rir ?? 0, restSec: ultimo ? restSec : 0 })
      } catch (err) {
        // Il giro si ferma qui: meglio un giro a meta' dichiarato che due serie
        // fantasma. Quello che e' entrato resta, il resto lo ripeti.
        setGuasto(`${nameOf(e.exerciseId)}: ${(err as Error).message}`)
        return
      }
    }
    setGuasto(null)
    setVals((old) => {
      const next = { ...old }
      for (const e of sorted) {
        const ob = obByEntry[e.id], v = next[e.id]
        // `setsByEntry` e' ancora quello di prima del giro: la serie appena chiusa si aggiunge qui.
        const wn = parseNum(v.w, { min: 0 }), rn = parseNum(v.r, { min: 1, int: true })
        if (!ob || wn == null || rn == null) { next[e.id] = { ...v, rir: null }; continue }
        const fatte = [...(setsByEntry[e.id] ?? []).filter((s) => !s.isWarmup), { weight: wn, reps: rn }]
        const { peso, reps } = partenzaObiettivo(ob, fatte, prevByEntry[e.id] ?? [])
        next[e.id] = { w: peso == null ? v.w : String(peso), r: String(reps), rir: null }
      }
      return next
    })
    onLogged(restSec, sorted[0].exerciseId)
  }

  const kind = sorted.length === 3 ? 'TRISET' : 'SUPERSET'

  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <button className="ghost" style={{ padding: '10px 12px', visibility: onPrev ? 'visible' : 'hidden' }} onClick={onPrev} aria-label="Blocco precedente">‹</button>
        <div style={{ textAlign: 'center', minWidth: 0, flex: 1 }}>
          <div className="muted small" style={{ letterSpacing: '.12em' }}>{kind} {pos} / {total}</div>
          <h2 style={{ margin: '2px 0', fontSize: 18 }}>
            {sorted.map((e) => nameOf(e.exerciseId)).join(' + ')}
          </h2>
          <div className="row" style={{ gap: 6, justifyContent: 'center', marginTop: 4 }}>
            <span className="chip on" style={{ padding: '3px 10px' }}>Giro {rounds + 1}</span>
            <button className="chip" style={{ padding: '3px 10px' }} onClick={onUngroup}>⛓ Sciogli</button>
          </div>
        </div>
        <button className="ghost" style={{ padding: '10px 12px', visibility: onNext ? 'visible' : 'hidden' }} onClick={onNext} aria-label="Blocco successivo">›</button>
      </div>

      {sorted.map((e, i) => (
        <GroupExercise key={e.id} entry={e} name={nameOf(e.exerciseId)}
          settings={datiOf(e.exerciseId).settings}
          inclinazione={datiOf(e.exerciseId).inclinazione}
          foto={datiOf(e.exerciseId).foto}
          values={vals[e.id] ?? { w: '', r: '', rir: null }}
          onChange={(v) => setVals((old) => ({ ...old, [e.id]: v }))}
          isFirst={i === 0} isLast={i === sorted.length - 1}
          onUngroup={() => onStacca(e.id)} />
      ))}

      {restNode}

      {guasto && <AvvisoSerie testo={guasto} />}

      <button className="primary" style={{ width: '100%', padding: '15px', fontSize: 15 }} disabled={!ready} onClick={closeRound}>
        ✓ Chiudi giro {rounds + 1}
      </button>
      <p className="muted small" style={{ textAlign: 'center', margin: 0 }}>
        Nessun recupero tra gli esercizi: parte a fine giro.
      </p>
    </div>
  )
}

export function LiveWorkout({ sessionId, onFinish, onHome, onCardio, postoCardio, jumpTo }: {
  sessionId: string; onFinish: () => void; onHome?: () => void
  /** Il cardio vive nel percorso, sopra a questa schermata: qui c'e' il tasto e il posto della barra. */
  onCardio: () => void; postoCardio: (el: HTMLElement | null) => void
  /** Blocco su cui posizionarsi tornando dalla panoramica. */
  jumpTo?: { index: number; nonce: number } | null
}) {
  const entries = useLiveQuery(() => entriesOf(sessionId), [sessionId]) ?? []
  const exercises = useLiveQuery(allExercises, []) ?? []
  const session = useLiveQuery(() => getSession(sessionId), [sessionId])
  const scheda = useLiveQuery(async () => (session?.srcTemplateId ? (await getTemplate(session.srcTemplateId)) ?? null : null), [session?.srcTemplateId])

  // Il cuore si registra per TUTTA la seduta, non solo nel cardio: un
  // allenamento coi pesi ha un costo cardiaco, e finora spariva. Parte da solo
  // se la fascia e' collegata; se la colleghi a meta' riprende da li'.
  useEffect(() => {
    if (!session) return
    hrStartRecording(sessionId, session.hr)
    return () => { hrFlush(true) }
  }, [sessionId, session?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const user = useLiveQuery(getUser, [])
  // Schermo acceso mentre ti alleni: col telefono in standby Android sospende
  // la pagina, il Bluetooth smette di consegnare e la registrazione si buca.
  // Riagganciarsi da soli non serve a niente se e' tutto in pausa.
  useWakeLock(user?.schermoAcceso !== false)
  const nameOf = (id: string) => exercises.find((e) => e.id === id)?.name ?? '—'
  const [picking, setPicking] = useState(false)
  // Rientrando dal Riepilogo il recupero dev'essere ancora li' dov'era.
  const ripreso = storeRecupero(sessionId).current
  const [rest, setRest] = useState<number | null>(ripreso?.total ?? null)
  const [restExId, setRestExId] = useState<string | null>(ripreso?.exId ?? null)
  const [restSetId, setRestSetId] = useState<string | null>(ripreso?.setId ?? null)
  const [restNonce, setRestNonce] = useState(0)
  const [notesOpen, setNotesOpen] = useState(false)
  // Esercizio corrente (vista a focus): persistito per-sessione → il refresh non ti riporta al primo.
  const curKey = `wo-cur-${sessionId}`
  const [cur, setCur] = useState(() => { try { return Number(sessionStorage.getItem(curKey)) || 0 } catch { return 0 } })
  useEffect(() => { try { sessionStorage.setItem(curKey, String(cur)) } catch { /* ignore */ } }, [cur, curKey])

  const [grouping, setGrouping] = useState<string | null>(null)

  // Torno dalla panoramica: mi posiziono sul blocco che ho toccato.
  useEffect(() => { if (jumpTo) setCur(jumpTo.index) }, [jumpTo?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps

  // La vista scorre per BLOCCHI: un esercizio singolo o un superset/triset intero.
  const blocks: Block[] = []
  const seen = new Set<string>()
  for (const e of entries) {
    if (!e.groupId) { blocks.push({ kind: 'single', entry: e }); continue }
    if (seen.has(e.groupId)) continue
    seen.add(e.groupId)
    blocks.push({ kind: 'group', id: e.groupId, entries: entries.filter((x) => x.groupId === e.groupId) })
  }
  const current = blocks.length ? Math.min(cur, blocks.length - 1) : 0
  const block = blocks[current]

  const restDefault = user?.restDefaultSec ?? 90
  const restOf = (id: string) => exercises.find((e) => e.id === id)?.restSec ?? restDefault
  // Sostituito: il recupero resta quello prescritto per l'esercizio della scheda.
  const scritto = (e: ExerciseEntry) => recuperoDelGiorno(scheda, exercises.find((x) => x.id === (e.alPostoDi ?? e.exerciseId)))
  // Prima il tempo scelto da te per quel recupero, poi quello della scheda di oggi, poi quello dell'esercizio.
  const restOfEntry = (e: ExerciseEntry) => {
    const s = scritto(e)
    return s ? exercises.find((x) => x.id === e.exerciseId)?.recuperi?.[s.chiave] ?? s.sec : senzaScheda(e)
  }
  const senzaScheda = (e: ExerciseEntry) => (e.alPostoDi ? exercises.find((x) => x.id === e.alPostoDi)?.restSec : undefined) ?? restOf(e.exerciseId)
  // Store del timer: vive nel modulo, quindi regge sia il cambio esercizio sia
  // il giro al Riepilogo, che smonta tutta questa schermata.
  const restStore = storeRecupero(sessionId)
  const startRest = (sec: number, exId: string | null, setId?: string) => {
    restStore.current = { endAt: Date.now() + sec * 1000, total: sec, running: true, pausedLeft: sec, fired: false, exId, setId: setId ?? null }
    salvaRecupero(sessionId, restStore.current)
    setRest(sec); setRestExId(exId); setRestSetId(setId ?? null); setRestNonce((n) => n + 1)
  }
  const restPresets = rest != null
    ? Array.from(new Set([rest, ...REST_PRESETS])).sort((a, b) => a - b)
    : REST_PRESETS

  // Un solo timer, mostrato dentro il blocco corrente (singolo o superset).
  const restNode = rest != null ? (
    <RestTimer key={restNonce} defaultSec={rest} presets={restPresets} store={restStore} sessionId={sessionId}
      onPick={(s) => { const e = entries.find((x) => x.exerciseId === restExId); if (restExId) setExerciseRest(restExId, s, e && scritto(e)?.chiave); if (restSetId) updateSet(restSetId, { restSec: s }) }}
      onClose={() => { restStore.current = null; salvaRecupero(sessionId, null); setRest(null) }} />
  ) : null

  return (
    <div className="col">
      {/* La fascia si chiede all'inizio, quando puoi ancora indossarla. */}
      <ChiediFascia sessionId={sessionId} />

      {/* Barra fissa in alto: Home · pallini esercizi · Recupero + durata */}
      <div style={{ position: 'sticky', top: 0, zIndex: 20, background: 'var(--bg)', margin: '-16px -16px 0', padding: '12px 16px 8px' }}>
        <div className="row spread" style={{ gap: 6 }}>
          {onHome ? <button className="ghost small" style={{ flex: 'none', padding: '7px 12px', borderRadius: 999, fontWeight: 600 }} onClick={onHome} aria-label="Panoramica allenamento">‹ Riepilogo</button> : <span />}
          {/* I pallini cedono spazio: con molti esercizi non devono spingere fuori l'orologio. */}
          <span className="row" style={{ gap: 5, flex: 1, minWidth: 0, justifyContent: 'center', overflow: 'hidden' }}>
            {entries.map((e, i) => (
              <span key={e.id} onClick={() => setCur(i)} style={{ width: i === current ? 16 : 7, height: 7, flex: 'none', borderRadius: 999, cursor: 'pointer', background: i === current ? 'var(--gold)' : 'var(--surface-3)', transition: 'width .2s' }} />
            ))}
          </span>
          <span className="row" style={{ gap: 6, alignItems: 'center', flex: 'none' }}>
            <button className="ghost small" style={{ padding: '8px 10px' }} onClick={onCardio} aria-label="Cardio">🏃</button>
            <TastoFascia />
            {rest == null && <button className="ghost small" style={{ padding: '8px 10px' }} onClick={() => startRest(restDefault, null)} aria-label="Recupero">⏱</button>}
            {session && <WorkoutClock startedAt={session.startedAt} pausedSec={session.pausedSec} />}
          </span>
        </div>
      </div>

      <div ref={postoCardio} className="posto-cardio" />

      {blocks.length > 0 && (block.kind === 'group' ? (
        <GroupCard entries={block.entries} nameOf={nameOf}
          datiOf={(id) => {
            const x = exercises.find((e) => e.id === id)
            return { settings: x?.settings ?? '', inclinazione: x?.inclinazione, foto: x?.foto }
          }}
          onStacca={(entryId) => { void staccaDalGruppo(entryId) }}
          restSec={restOfEntry(block.entries[0])}
          pos={current + 1} total={blocks.length}
          restNode={restNode}
          onLogged={startRest}
          onPrev={current > 0 ? () => setCur(current - 1) : undefined}
          onNext={current < blocks.length - 1 ? () => setCur(current + 1) : undefined}
          onUngroup={() => ungroupEntries(block.id)} />
      ) : (
        <EntryCard key={block.entry.id} entry={block.entry} name={nameOf(block.entry.exerciseId)}
          settings={exercises.find((x) => x.id === block.entry.exerciseId)?.settings ?? ''}
          inclinazione={exercises.find((x) => x.id === block.entry.exerciseId)?.inclinazione}
          foto={exercises.find((x) => x.id === block.entry.exerciseId)?.foto}
          sessionId={sessionId} restSec={restOfEntry(block.entry)}
          pos={current + 1} total={blocks.length}
          restNode={restNode}
          isFirst={current === 0} isLast={current === blocks.length - 1} onLogged={startRest}
          onGroup={entries.length > 1 ? () => setGrouping(block.entry.id) : undefined}
          onPrev={current > 0 ? () => setCur(current - 1) : undefined}
          onNext={current < blocks.length - 1 ? () => setCur(current + 1) : undefined} />
      ))}

      <button onClick={() => setPicking(true)}>＋ Aggiungi esercizio</button>
      {picking && (
        <ExercisePicker onPick={async (id) => { await addExerciseEntry(sessionId, id); setCur(blocks.length); setPicking(false) }} onClose={() => setPicking(false)} />
      )}
      {grouping && (
        <GroupPicker sessionId={sessionId} fromEntryId={grouping} entries={entries} nameOf={nameOf}
          onClose={() => setGrouping(null)} />
      )}

      {notesOpen ? (
        <div className="card">
          {/* Aperte, si richiudono: prima non c'era nessun modo di farlo e
              restavano li' per tutta la seduta. */}
          <div className="row spread" style={{ alignItems: 'baseline' }}>
            <label className="fl" style={{ margin: 0 }}>Note seduta</label>
            <button className="ghost small" aria-label="Chiudi le note" onClick={() => setNotesOpen(false)}>✕</button>
          </div>
          <textarea defaultValue={session?.notes ?? ''} rows={3} style={{ width: '100%' }}
            onBlur={(e) => updateSessionNotes(sessionId, e.target.value)} />
        </div>
      ) : (
        <button className="ghost" onClick={() => setNotesOpen(true)}>
          {session?.notes?.trim() ? '✎ Note seduta' : '＋ Note seduta'}
        </button>
      )}

      <FineAllenamento className="fab" sessionId={sessionId} onFine={onFinish} />
    </div>
  )
}
