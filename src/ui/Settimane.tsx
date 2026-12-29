// Le settimane del ciclo a schermo: la striscia in Allena, il riquadro
// dell'obiettivo nella seduta e il foglio con tutte le settimane.
// Le regole stanno in rs/settimane.ts: qui si disegna e basta.

import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import {
  aFine, gruppi, kgTesto, NOME_FASE, obiettivoEntry, quadroSettimane, serieFatta, SOTTO_FASE, testoObiettivo,
  type Obiettivo,
} from '../rs/settimane'
import type { ExerciseEntry, FaseSettimana, SetEntry } from '../db/schema'
import { SegnoEp } from './SegnoPiano'
import { FoglioSeduta } from './CampiSerie'

/** «Sett. 4 di 12 · Base», «Rientro». */
export const titoloSettimana = (w: number, di: number, fase: FaseSettimana) => (w ? `Sett. ${w} di ${di} · ${NOME_FASE[fase]}` : 'Rientro')

/** L'obiettivo di oggi. undefined = sto leggendo, null = piano senza settimane (RS compreso). */
export function useObiettivo(entry: ExerciseEntry): Obiettivo | null | undefined {
  const [ob, setOb] = useState<Obiettivo | null>()
  useEffect(() => {
    let vivo = true
    setOb(undefined)
    obiettivoEntry(entry.sessionId, entry.exerciseId, entry.alPostoDi)
      .catch(() => null).then((x) => { if (vivo) setOb(x) })
    return () => { vivo = false }
  }, [entry.sessionId, entry.exerciseId, entry.alPostoDi])
  return ob
}

/** Come affrontarlo finche' il ciclo non comincia. */
export function NotaPrima({ nota }: { nota: { al: string; testo: string } }) {
  return <p className="w-prima"><b>Fino al {nota.al.slice(8, 10)}.{nota.al.slice(5, 7)}</b>{nota.testo}</p>
}

export function StrisciaSettimane({ fasi, ora, onApri }: { fasi: FaseSettimana[]; ora: number; onApri: () => void }) {
  const n = fasi.length - 1
  return (
    <>
      <div className="w-le"><b>{titoloSettimana(ora, n, fasi[ora])}</b><span>{SOTTO_FASE[fasi[ora]]}</span></div>
      <button className="w-st" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }} aria-label={`Le ${n} settimane`} onClick={onApri}>
        {fasi.slice(1).map((f, i) => (
          <i key={i} className={[f === 'scarico' && 'sc', i + 1 < ora && 'fa', i + 1 === ora && 'or'].filter(Boolean).join(' ')} />
        ))}
      </button>
    </>
  )
}

/** Il riquadro in oro: cosa fare oggi in questo esercizio, a che punto sei e perche'. */
export function RiquadroObiettivo({ ob, sets, entry }: { ob: Obiettivo; sets: SetEntry[]; entry: ExerciseEntry }) {
  const [apri, setApri] = useState(false)
  const fatte = sets.filter((s) => !s.isWarmup)
  const n = fatte.length, u = ob.secondi ? '″' : ''
  const g = gruppi(ob, fatte)
  const { tono, testo } = n >= ob.serie.length ? aFine(ob, fatte) : { tono: ob.tono, testo: ob.perche }
  // I kg stanno gia' sopra: qui resta come si fa l'esercizio («gomiti a 45-60°»).
  const come = ob.nota.split(' · ').filter((x) => !/\bkg\b|peso da trovare|^sett\./.test(x)).join(' · ')
  let prima = 0
  return (
    <>
      <button className="w-og" onClick={() => setApri(true)}>
        <span className="t">
          <b><SegnoEp />{ob.codice} · {ob.settimana ? `Sett. ${ob.settimana} · ` : ''}{NOME_FASE[ob.fase]}</b>
          {ob.rec && <span>rec {ob.rec}</span>}
        </span>
        <span className="n">
          {g.length > 1 ? g.map((x, i) => {
            const da = prima
            prima += x.n
            return (
              <span key={i} className={`g pz ${n >= da + x.n ? 'ok' : n >= da ? 'on' : ''}`}>
                {x.n}×{x.r}{u} {x.k != null && <><em>·</em> {kgTesto(x.k)}</>}
              </span>
            )
          }) : (
            <>
              <span className="g">{g[0].n}×{g[0].r}{u} <em>·</em> {g[0].k == null ? <em>peso da trovare</em> : <>{kgTesto(g[0].k)}<em>kg</em></>}</span>
              <span className="pa">
                {ob.serie.map((_, i) => <i key={i} className={i < n ? (serieFatta(ob, i, fatte) ? 'ok' : 'no') : i === n ? 'or' : ''} />)}
              </span>
            </>
          )}
        </span>
        <p className={tono}>{testo}</p>
        {come && <p className="come">{come}</p>}
      </button>
      {apri && <FoglioSettimane sessionId={entry.sessionId} exerciseId={ob.guidato ? entry.alPostoDi ?? entry.exerciseId : null} onClose={() => setApri(false)} />}
    </>
  )
}

/** Tutte le settimane, col fondamentale della scheda. */
export function FoglioSettimane({ templateId, sessionId, exerciseId = null, onClose }: {
  templateId?: string; sessionId?: string
  /** un altro esercizio che segue le settimane; null = il fondamentale */
  exerciseId?: string | null
  onClose: () => void
}) {
  const d = useLiveQuery(async () => {
    const t = templateId ?? (sessionId ? (await db.sessions.get(sessionId))?.srcTemplateId : undefined)
    const q = t ? await quadroSettimane(t, exerciseId, sessionId) : null
    return q && { ...q, nome: (await db.exercises.get(q.exerciseId))?.name ?? '' }
  }, [templateId, sessionId, exerciseId])
  if (!d) return null
  return (
    <FoglioSeduta titolo={`Le ${d.righe.length} settimane`} sotto={`${d.nome}, kg del piano`} onClose={onClose}>
      <div className="w-ta">
        {d.righe.map((r) => (
          <div key={r.w} className={r.ora ? 'on' : r.fase === 'scarico' ? 'sc' : ''}>
            <b>{r.w}</b><span className="d">{r.data}</span><span>{NOME_FASE[r.fase]}</span><span className="k">{r.testo}</span>
          </div>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 12.3, lineHeight: 1.4, margin: '10px 0 0' }}>Se una settimana si ripete, quelle dopo scendono di un passo da sole.</p>
    </FoglioSeduta>
  )
}

/** La riga in oro sotto il nome: «4×5 · 92,5 kg». */
export function RigaObiettivo({ ob }: { ob: Obiettivo }) {
  return (
    <span className={ob.ripete ? 'w-oggi ri' : 'w-oggi'}>
      {testoObiettivo(ob)}{ob.serie[0].k == null ? ' · peso da trovare' : ''}{ob.ripete ? ' · si ripete' : ''}
    </span>
  )
}
