import { useState } from 'react'
import { hrStopRecording } from '../util/heartRate'
import { startSession, startFromTemplate, finishSession } from '../db/repo'
import { StartScreen } from './StartScreen'
import { ReadinessScreen } from './ReadinessScreen'
import { LiveWorkout } from './LiveWorkout'
import { FinishScreen } from './FinishScreen'
import { WorkoutOverview } from './WorkoutOverview'
import { useIndietroSe } from './useBloccoScroll'
import type { WorkoutType, ReadinessCheck } from '../db/schema'

type Step = 'start' | 'readiness' | 'live' | 'overview' | 'finish'
type Source = { kind: 'type'; type: WorkoutType } | { kind: 'template'; templateId: string }

/** Flusso completo di un allenamento, dall'inizio al riepilogo. onExit torna alla Home.
 *  resumeSessionId: se presente, riprende una seduta già aperta (salta a 'live'). */
export function WorkoutFlow({ onExit, resumeSessionId, onSessionStarted, schedaIniziale }: {
  onExit: () => void; resumeSessionId?: string | null; onSessionStarted?: (id: string) => void
  /** «Inizia D5» da Allena: la scheda e' gia' scelta, si parte dal check. */
  schedaIniziale?: string | null
}) {
  const [step, setStep] = useState<Step>(resumeSessionId ? 'live' : schedaIniziale ? 'readiness' : 'start')
  const [source, setSource] = useState<Source>(schedaIniziale ? { kind: 'template', templateId: schedaIniziale } : { kind: 'type', type: 'push' })
  const [sessionId, setSessionId] = useState<string | null>(resumeSessionId ?? null)
  // Quale blocco aprire tornando dalla panoramica (il nonce forza il salto anche sullo stesso indice).
  const [jumpTo, setJumpTo] = useState<{ index: number; nonce: number } | null>(null)

  // Il tasto indietro del telefono fa un passo, non esce: dalla seduta al
  // Riepilogo, dal check alla scelta. Dal Riepilogo si torna ad Allena.
  useIndietroSe(step === 'live', () => setStep('overview'), true)
  useIndietroSe(step === 'readiness' && !schedaIniziale, () => setStep('start'), true)

  async function begin(r: ReadinessCheck | null) {
    const id = source.kind === 'template'
      ? await startFromTemplate(source.templateId, r)
      : await startSession(source.type, r)
    setSessionId(id)
    setStep('live')
    onSessionStarted?.(id) // persiste l'id per sopravvivere a refresh/back
  }
  async function finish() {
    // Chiusa la seduta si smette di registrare e si scrive l ultima volta.
    hrStopRecording()
    if (sessionId) await finishSession(sessionId)
    setStep('finish')
  }

  return (
    <>
      {step === 'start' && (
        <StartScreen
          onNext={(t) => { setSource({ kind: 'type', type: t }); setStep('readiness') }}
          onTemplate={(templateId) => { setSource({ kind: 'template', templateId }); setStep('readiness') }}
          onCancel={onExit}
        />
      )}
      {step === 'readiness' && <ReadinessScreen onStart={begin} />}
      {/* Il ‹ dell'allenamento porta alla panoramica; da lì un altro ‹ porta alla Home. */}
      {step === 'live' && sessionId && (
        <LiveWorkout sessionId={sessionId} onFinish={finish} onHome={() => setStep('overview')} jumpTo={jumpTo} />
      )}
      {step === 'overview' && sessionId && (
        <WorkoutOverview sessionId={sessionId} onBack={onExit} onFinish={finish}
          onOpenBlock={(i) => { setJumpTo({ index: i, nonce: Date.now() }); setStep('live') }} />
      )}
      {step === 'finish' && sessionId && <FinishScreen sessionId={sessionId} onHome={onExit} />}
    </>
  )
}
