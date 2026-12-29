import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { useIndietroSe } from './useBloccoScroll'
import { pezziScheda, schedaInPiano } from '../rs/fonte'
import { notaFase } from '../rs/settimane'
import type { WorkoutSession } from '../db/schema'

/**
 * Come affrontare la seduta: una riga della fase, che cambia da sola, e una della
 * scheda; i testi si scrivono nel Cockpit e arrivano col piano. Sotto, una riga tua
 * che resta sulla scheda e ritrovi la volta dopo.
 */
export function NotaSeduta({ templateId, sessione }: { templateId: string; sessione?: WorkoutSession }) {
  const t = useLiveQuery(() => db.templates.get(templateId), [templateId])
  const fase = useLiveQuery(() => notaFase(templateId, sessione), [templateId, sessione?.id])
  const [scrivo, setScrivo] = useState(false)
  const campo = useRef<HTMLTextAreaElement>(null)
  useIndietroSe(scrivo, () => setScrivo(false))
  if (!t || fase === undefined) return null

  const scheda = schedaInPiano(t) ? t.notaSeduta : undefined
  const salva = async (testo: string) => {
    setScrivo(false)
    const x = testo.trim()
    if (x !== (t.notaMia ?? '')) await db.templates.update(t.id, { notaMia: x || undefined, updatedAt: new Date().toISOString() })
  }

  return (
    <div className="nota-s">
      <div className="righe">
        {fase && <p><b>{fase.nome}</b>{fase.testo}</p>}
        {scheda && <p><b>{pezziScheda(t.name)?.codice}</b>{scheda}</p>}
        {scrivo
          ? <textarea ref={campo} autoFocus rows={2} defaultValue={t.notaMia ?? ''} maxLength={300} aria-label="La tua nota"
              placeholder="La ritrovi la prossima volta" onBlur={(e) => void salva(e.target.value)} />
          : t.notaMia ? <p><b>Tu</b>{t.notaMia}</p>
          : !fase && !scheda && <p className="muted">La tua nota per questa scheda</p>}
      </div>
      {/* Il fuoco resta nel campo finche' non si salva: perderlo prima chiuderebbe e il tocco riaprirebbe. */}
      <button className="penna" aria-label={scrivo ? 'Fatto' : 'Scrivi la tua nota'} onMouseDown={(e) => { if (scrivo) e.preventDefault() }}
        onClick={() => { if (scrivo) void salva(campo.current?.value ?? ''); else setScrivo(true) }}>
        {scrivo ? '✓' : (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 20 l1-4.5 L16.5 4 a2.1 2.1 0 0 1 3 3 L8 18.8 Z M14.5 6 l3.4 3.4" />
          </svg>
        )}
      </button>
    </div>
  )
}
