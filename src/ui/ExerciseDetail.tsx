import { useEffect, useState } from 'react'
import { useIndietro } from './useBloccoScroll'
import { fmtData } from '../util/format'
import { useLiveQuery } from 'dexie-react-hooks'
import { computeExerciseDetail } from '../scores/exerciseStats'
import { updateExercise, eliminaEsercizio } from '../db/repo'
import { pushUndo } from '../util/undo'
import { restoreTrash } from '../db/trash'
import type { MuscleGroup } from '../db/schema'
import { LineChart } from './LineChart'
import { AiInsight } from './AiInsight'
import { Info } from './anim'
import { usaBilanciere } from './Dischi'
import { BilanciereScena } from './BilanciereScena'

const TYPE_LABEL: Record<string, string> = {
  push: 'Push', pull: 'Pull', legs: 'Legs', upper: 'Upper',
  lower: 'Lower', fullbody: 'Full Body', brosplit: 'Bro Split', custom: 'Custom',
}

type Metric = 'e1rm' | 'volume' | 'weight'
const METRICS: { key: Metric; chip: string; title: string; unit: string }[] = [
  { key: 'e1rm', chip: 'e1RM', title: 'Andamento e1RM', unit: 'kg' },
  { key: 'volume', chip: 'Volume', title: 'Andamento volume', unit: 'reps' },
  { key: 'weight', chip: 'Peso top', title: 'Andamento peso top', unit: 'kg' },
]

const MUSCLES: MuscleGroup[] = [
  'petto', 'schiena', 'spalle', 'bicipiti', 'tricipiti',
  'quadricipiti', 'femorali', 'glutei', 'polpacci', 'core', 'altro',
]

export function ExerciseDetail({ exerciseId, onBack, startEditing = false }: {
  exerciseId: string; onBack: () => void; startEditing?: boolean
}) {
  useIndietro(onBack)
  const d = useLiveQuery(() => computeExerciseDetail(exerciseId), [exerciseId])
  const [metric, setMetric] = useState<Metric>('e1rm')
  const [editing, setEditing] = useState(startEditing)
  const [name, setName] = useState('')
  const [muscle, setMuscle] = useState<MuscleGroup>('altro')
  const [noElimina, setNoElimina] = useState<string | null>(null)

  // Allinea i campi quando arrivano i dati (o quando cambi esercizio).
  useEffect(() => { if (d) { setName(d.name); setMuscle(d.muscle as MuscleGroup) } }, [d?.id, d?.name, d?.muscle]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return <div className="col"><p className="muted">Carico…</p></div>

  const trendUp = d.trendPct > 1
  const trendDown = d.trendPct < -1
  const trendColor = trendUp ? 'var(--good)' : trendDown ? '#e57373' : 'var(--muted)'

  return (
    <div className="col">
      <div className="row spread">
        <button className="ghost small" onClick={onBack}>← Esercizi</button>
        <button className={editing ? 'chip on' : 'chip'} onClick={() => setEditing((v) => !v)}>✎ Modifica</button>
      </div>

      {editing ? (
        <div className="card">
          <label className="fl">Nome</label>
          <input value={name} onChange={(e) => setName(e.target.value)} />
          <label className="fl" style={{ marginTop: 10 }}>Gruppo muscolare</label>
          <div className="row wrap" style={{ gap: 6 }}>
            {MUSCLES.map((m) => (
              <button key={m} className={muscle === m ? 'chip on' : 'chip'} onClick={() => setMuscle(m)}>{m}</button>
            ))}
          </div>
          <div className="row" style={{ gap: 6, marginTop: 12 }}>
            <button className="ghost" style={{ flex: 1 }} onClick={() => { setName(d.name); setMuscle(d.muscle as MuscleGroup); setEditing(false) }}>Annulla</button>
            <button className="primary" style={{ flex: 2 }} disabled={!name.trim()}
              onClick={async () => { await updateExercise(exerciseId, { name, muscle }); setEditing(false) }}>Salva</button>
          </div>
          {/* Creato per sbaglio: si toglie. Se l'hai usato no, sparirebbe dallo storico. */}
          <button className="ghost small" style={{ marginTop: 12, width: '100%', color: '#e57373' }}
            onClick={async () => {
              const r = await eliminaEsercizio(exerciseId)
              if (!r.ok) {
                const dove = [r.sedute ? `${r.sedute} ${r.sedute === 1 ? 'seduta' : 'sedute'}` : '', r.schede ? `${r.schede} ${r.schede === 1 ? 'scheda' : 'schede'}` : ''].filter(Boolean).join(' e ')
                setNoElimina(`Non si può eliminare: è usato in ${dove}. Toglierlo cancellerebbe quello storico.`)
                return
              }
              pushUndo(`«${d.name}» eliminato`, () => restoreTrash(r.trash))
              onBack()
            }}>🗑 Elimina esercizio</button>
          {noElimina && <p className="small" style={{ margin: '8px 0 0', color: '#e57373' }}>{noElimina}</p>}
        </div>
      ) : (
        <>
          <h1 style={{ marginBottom: 2 }}>{d.name}</h1>
          <span className="chip" style={{ alignSelf: 'flex-start' }}>{d.muscle}</span>
        </>
      )}

      {/* Il record fatto coi dischi veri: solo per gli esercizi col bilanciere. */}
      {!editing && d.prE1rm > 0 && usaBilanciere(d.name) && <BilanciereScena kg={d.prE1rm} />}

      <div className="grid2">
        <div className="card" style={{ margin: 0 }}>
          <div className="muted small">PR (e1RM)<Info text="e1RM = massimo su 1 ripetizione STIMATO dai tuoi set (formula Epley: peso × (1 + reps/30)). Permette di confrontare serie con reps diverse. PR = il tuo record." /></div>
          <div className="score"><span className="val">{d.prE1rm || '—'}</span><span className="muted small">kg</span></div>
          {d.prDate && <div className="muted small">il {fmtData(d.prDate)}</div>}
        </div>
        <div className="card" style={{ margin: 0 }}>
          <div className="muted small">Trend e1RM<Info align="right" text="Variazione % della forza stimata (e1RM) dalla prima all'ultima seduta di questo esercizio. Verde = in crescita, rosso = in calo." /></div>
          <div className="score">
            <span className="val" style={{ color: trendColor, fontSize: 32 }}>
              {d.trendPct > 0 ? '+' : ''}{d.trendPct.toFixed(1)}%
            </span>
          </div>
          <div className="muted small">{d.points.length} sedute</div>
        </div>
      </div>

      <div className="row" style={{ gap: 6 }}>
        {METRICS.map((m) => (
          <button key={m.key} className={metric === m.key ? 'chip on' : 'chip'} onClick={() => setMetric(m.key)}>{m.chip}</button>
        ))}
      </div>
      <div className="card">
        <div className="muted small" style={{ marginBottom: 6 }}>{METRICS.find((m) => m.key === metric)!.title}</div>
        <LineChart points={d.points.map((p) => ({
          label: p.date,
          value: metric === 'e1rm' ? p.bestE1rm : metric === 'volume' ? p.volume : p.topWeight,
        }))} />
      </div>

      <div className="card">
        <div className="muted small" style={{ marginBottom: 6 }}>Ultime sedute</div>
        {/* La riga condivisa ha la prima colonna da 24 px, fatta per il numero
            della serie: la data ci finiva sopra il resto. Qui la colonna e'
            larga quanto la data, e le cifre restano incolonnate. */}
        {[...d.points].reverse().map((p, i) => (
          <div className="setline" key={i} style={{ gridTemplateColumns: 'auto 1fr auto', gap: 12, fontVariantNumeric: 'tabular-nums' }}>
            <span className="muted small">{fmtData(p.date)}</span>
            <span>{p.topWeight}kg × {p.topReps} · e1RM {p.bestE1rm}</span>
            <span className="muted small">{TYPE_LABEL[p.type] ?? p.type}</span>
          </div>
        ))}
      </div>

      <AiInsight
        label="Analizza questo esercizio"
        buildPrompt={() => {
          const rows = d.points.map((p) => `${fmtData(p.date)}: ${p.topWeight}kg×${p.topReps} (e1RM ${p.bestE1rm}), vol ${p.volume}, ${p.type}`).join('\n')
          return `Esercizio: ${d.name} (${d.muscle}).\nPR e1RM: ${d.prE1rm} kg${d.prDate ? ` il ${fmtData(d.prDate)}` : ''}.\nTrend e1RM: ${d.trendPct.toFixed(1)}% su ${d.points.length} sedute.\nStorico sedute:\n${rows}\n\nInterpreta l'andamento di questo esercizio: progresso, stallo o regresso? Suggerimenti concreti. Se i dati sono pochi, dillo.`
        }}
      />
    </div>
  )
}
