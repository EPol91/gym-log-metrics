// Giorno, inizio e fine di una seduta: registrati da soli, correggibili a mano.
//
// Il cronometro parte quando tocchi "inizia" e si ferma quando chiudi, che non
// e' sempre quando hai davvero smesso. Se non li puoi correggere, quella durata
// resta sbagliata per sempre — e con lei ogni confronto fra sedute.

import { useState } from 'react'
import { setSessionTimes } from '../db/repo'
import { todayLocal } from '../util/date'

const oraDi = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Giorni di calendario fra due date "aaaa-mm-gg" (b - a). */
const giorniFra = (a: string, b: string) =>
  Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 86400_000)

/** Rimette un'ora "hh:mm" sulla data della seduta, spostata di `giorni` se cambi il giorno. */
const conOra = (isoBase: string, hhmm: string, giorni = 0): string | null => {
  const [h, m] = hhmm.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  const d = new Date(isoBase)
  d.setDate(d.getDate() + giorni)
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}

export function OrarioSeduta({ sessionId, date, startedAt, finishedAt }: {
  sessionId: string; date: string; startedAt: string; finishedAt: string | null
}) {
  const [apri, setApri] = useState(false)
  const [giorno, setGiorno] = useState(date)
  const [da, setDa] = useState(oraDi(startedAt))
  const [a, setA] = useState(oraDi(finishedAt))

  const durata = finishedAt
    ? Math.max(0, Math.round((new Date(finishedAt).getTime() - new Date(startedAt).getTime()) / 60000))
    : null

  if (!apri) {
    return (
      <div className="row spread" onClick={() => { setGiorno(date); setDa(oraDi(startedAt)); setA(oraDi(finishedAt)); setApri(true) }}
        style={{ cursor: 'pointer' }}>
        <span className="muted">Orario</span>
        <strong>
          {oraDi(startedAt)}{finishedAt ? ` – ${oraDi(finishedAt)}` : ' · in corso'}
          {durata != null && <span className="muted small"> · {durata} min</span>}
          <span className="muted small"> ✎</span>
        </strong>
      </div>
    )
  }

  return (
    <div>
      <label style={{ display: 'block', marginBottom: 8 }}>
        <span className="fl">Giorno</span>
        <input type="date" value={giorno} max={todayLocal()} onChange={(e) => e.target.value && setGiorno(e.target.value)} />
      </label>
      <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
        <label style={{ flex: 1 }}>
          <span className="fl">Inizio</span>
          <input type="time" value={da} onChange={(e) => setDa(e.target.value)} />
        </label>
        <label style={{ flex: 1 }}>
          <span className="fl">Fine</span>
          <input type="time" value={a} onChange={(e) => setA(e.target.value)} disabled={!finishedAt} />
        </label>
      </div>
      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <button className="primary" style={{ flex: 1 }} onClick={async () => {
          const sposta = giorniFra(date, giorno)
          const inizio = conOra(startedAt, da, sposta)
          const fine = finishedAt && a ? conOra(finishedAt, a, sposta) : finishedAt
          if (!inizio) return
          // Fine prima dell'inizio: e' una seduta finita dopo mezzanotte, non un errore.
          const fineOk = fine && new Date(fine) < new Date(inizio)
            ? new Date(new Date(fine).getTime() + 86400_000).toISOString()
            : fine
          await setSessionTimes(sessionId, inizio, fineOk, giorno)
          setApri(false)
        }}>Salva</button>
        <button className="chip" onClick={() => setApri(false)}>annulla</button>
      </div>
      <p className="muted small" style={{ margin: '6px 0 0' }}>
        La durata diventa la distanza fra questi due orari. Cambiando il giorno la seduta si sposta lì, con storico e calendario.
      </p>
    </div>
  )
}
