// Il fastidio su un esercizio: tre livelli basati su COSA HAI FATTO, non su
// quanto fa male — cosi' lo stesso livello vuol dire la stessa cosa anche fra
// un mese. Se non hai niente non tocchi niente. Il Cockpit lo legge dal backup
// e avvisa se ti limita, ti ferma o si ripete.

import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { FoglioSeduta } from './CampiSerie'
import { fastidioScorso, puntiFastidio, setFastidio } from '../db/repo'
import { pushAvviso, pushUndo } from '../util/undo'
import type { ExerciseEntry, Fastidio, LivelloFastidio } from '../db/schema'

const LIVELLI: { nome: LivelloFastidio; titolo: string; testo: string }[] = [
  { nome: 'lo sento', titolo: 'Lo sento', testo: 'Seduta normale: stessi carichi e ripetizioni.' },
  { nome: 'mi limita', titolo: 'Mi limita', testo: 'Ho abbassato il peso, tolto ripetizioni o cambiato qualcosa.' },
  { nome: 'mi ferma', titolo: 'Mi ferma', testo: "Ho chiuso l'esercizio." },
]
const numero = (l: LivelloFastidio) => LIVELLI.findIndex((x) => x.nome === l) + 1

const PUNTI = ['Ginocchio', 'Spalla', 'Gomito', 'Polso', 'Schiena bassa', 'Anca', 'Caviglia', 'Collo']
const SENZA_LATO = ['Schiena bassa', 'Collo']
const FEMMINILI = ['Spalla', 'Anca', 'Caviglia']
const lati = (punto: string) => (FEMMINILI.includes(punto) ? ['destra', 'sinistra', 'tutte e due'] : ['destro', 'sinistro', 'tutti e due'])
const componi = (punto: string, lato: string) => (lato.startsWith('tutt') ? `${punto} (${lato})` : `${punto} ${lato}`)

function Tacche({ livello, piccole }: { livello: number; piccole?: boolean }) {
  return <span className={`tacche t${livello}${piccole ? ' piccole' : ''}`} aria-hidden="true"><u /><u /><u /></span>
}

function IconaFastidio() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
      <path d="M8 3v5.2a4 4 0 0 0 1 2.6l.6.7a2.6 2.6 0 0 1 0 3.4l-.4.4A4 4 0 0 0 8 18v3M16 3v5.2a4 4 0 0 1-1 2.6l-.3.4M16 21v-3a4 4 0 0 0-.7-2.3" />
      <path d="M18 11l3-1M18.4 14l2.6.6" />
    </svg>
  )
}

/** Quello segnato oggi su questo esercizio (non su uno che ha sostituito). */
const diOggi = (entry: ExerciseEntry): Fastidio | null => entry.fastidi?.find((f) => f.exerciseId === entry.exerciseId) ?? null

/** «14.12 · ginocchio destro · mi limita»: quello delle ultime volte, sopra la tabella. */
export function RigaFastidio({ entry }: { entry: ExerciseEntry }) {
  const f = useLiveQuery(() => fastidioScorso(entry.exerciseId, entry.sessionId), [entry.exerciseId, entry.sessionId])
  if (!f) return null
  const [, m, g] = f.date.split('-')
  return (
    <div className="fastidio-scorso">
      <Tacche livello={numero(f.livello)} piccole />
      {g}.{m} · {f.dove.toLowerCase()} · {f.livello}
    </div>
  )
}

/** Lo stesso, nel dettaglio di una seduta chiusa. */
export function FastidioSegnato({ f }: { f: Fastidio }) {
  return (
    <div className="fastidio-scorso" style={{ justifyContent: 'flex-start', marginTop: 4 }}>
      <Tacche livello={numero(f.livello)} piccole />{f.dove.toLowerCase()} · {f.livello}
    </div>
  )
}

/** Il tasto accanto a Risc.: grigio se non c'e' niente, col livello se l'hai segnato. */
export function TastoFastidio({ entry, name, onNext }: { entry: ExerciseEntry; name: string; onNext?: () => void }) {
  const [aperto, setAperto] = useState(false)
  const f = diOggi(entry)
  const n = f ? numero(f.livello) : 0
  return (
    <>
      <button className={`ghost tasto-s tasto-fastidio${n ? ` f${n}` : ''}`} onClick={() => setAperto(true)}>
        {f ? <><Tacche livello={n} />{LIVELLI[n - 1].titolo}</> : <><IconaFastidio />Fastidio</>}
      </button>
      {aperto && <FoglioFastidio entry={entry} name={name} segnato={f} onNext={onNext} onClose={() => setAperto(false)} />}
    </>
  )
}

function FoglioFastidio({ entry, name, segnato, onNext, onClose }: {
  entry: ExerciseEntry; name: string; segnato: Fastidio | null; onNext?: () => void; onClose: () => void
}) {
  const [livello, setLivello] = useState<LivelloFastidio | null>(segnato?.livello ?? null)
  const [dove, setDove] = useState(segnato?.dove ?? '')
  const [punto, setPunto] = useState('')
  const [altro, setAltro] = useState(false)
  const gia = useLiveQuery(puntiFastidio, [])
  const elenco = altro || gia?.length === 0

  async function salva() {
    if (!livello || !dove) return
    try { await setFastidio(entry.id, { exerciseId: entry.exerciseId, livello, dove }) } catch { pushAvviso('Non salvato: riprova.', 6000, true); return }
    onClose()
    if (livello === 'mi ferma' && onNext) pushUndo('Segnato: esercizio chiuso.', onNext, 6000, { tasto: 'Al prossimo ›', alto: true })
    else pushAvviso(`Segnato: ${dove.toLowerCase()}, ${livello}.`, 4000, true)
  }

  return (
    <FoglioSeduta titolo="Fastidio" sotto={name} onClose={onClose}>
      {LIVELLI.map((l, i) => (
        <button key={l.nome} className={`fastidio-livello f${i + 1}${livello === l.nome ? ' on' : ''}`} aria-pressed={livello === l.nome}
          onClick={() => setLivello(l.nome)}>
          <Tacche livello={i + 1} />
          <span><b>{l.titolo}</b><i>{l.testo}</i></span>
        </button>
      ))}
      <div className="eyebrow" style={{ margin: '14px 0 0' }}>Dove</div>
      <div className="fastidio-dove">
        {gia?.map((x) => (
          <button key={x} className={dove === x && !punto ? 'chip on' : 'chip'} onClick={() => { setDove(x); setPunto(''); setAltro(false) }}>↺ {x}</button>
        ))}
        {!!gia?.length && !altro && (
          <button className="chip agg" onClick={() => { setAltro(true); setDove(''); setPunto('') }}>altro punto</button>
        )}
        {elenco && PUNTI.map((x) => (
          <button key={x} className={punto === x || (!punto && dove === x) ? 'chip on' : 'chip'}
            onClick={() => { setPunto(x); setDove(SENZA_LATO.includes(x) ? x : '') }}>{x}</button>
        ))}
      </div>
      {elenco && punto && !SENZA_LATO.includes(punto) && (
        <div className="fastidio-dove">
          {lati(punto).map((x) => (
            <button key={x} className={dove === componi(punto, x) ? 'chip on' : 'chip'} onClick={() => setDove(componi(punto, x))}>{x}</button>
          ))}
        </div>
      )}
      <div className="row" style={{ gap: 8, marginTop: 16 }}>
        {segnato && (
          <button className="ghost" style={{ flex: 1 }}
            onClick={async () => { await setFastidio(entry.id, null); onClose(); pushAvviso('Fastidio tolto.', 4000, true) }}>Togli</button>
        )}
        <button className="primary" style={{ flex: 2 }} disabled={!livello || !dove} onClick={salva}>Salva</button>
      </div>
      <p className="muted" style={{ fontSize: 12, margin: '10px 0 0', textAlign: 'center' }}>Se non hai niente, non toccare niente.</p>
    </FoglioSeduta>
  )
}
