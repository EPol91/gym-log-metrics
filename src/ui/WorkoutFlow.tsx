import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { hrStopRecording } from '../util/heartRate'
import { startSession, startFromTemplate, finishSession, getTodayReadiness, sedutaSoloCardio, togliSedutaVuota } from '../db/repo'
import { StartScreen } from './StartScreen'
import { ReadinessScreen } from './ReadinessScreen'
import { LiveWorkout } from './LiveWorkout'
import { FinishScreen } from './FinishScreen'
import { WorkoutOverview } from './WorkoutOverview'
import { CardioBlock, SedutaCardio } from './CardioBlock'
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

  // Un cardio solo per seduta e Riepilogo: passando dall'una all'altro va avanti.
  const [cardio, setCardio] = useState(false)
  const [postoCardio, setPostoCardio] = useState<HTMLElement | null>(null)
  const inSospeso = useRef<(() => Promise<void>) | null>(null)

  // Solo cardio: niente esercizi, la maschera del cardio E' la seduta. null = non lo so ancora.
  const solo = useLiveQuery(() => (sessionId ? sedutaSoloCardio(sessionId) : null), [sessionId]) ?? null
  const inPartenza = useRef(false)

  // Il tasto indietro del telefono fa un passo, non esce: dalla seduta al
  // Riepilogo, dal check alla scelta. Dal Riepilogo si torna ad Allena.
  useIndietroSe(step === 'live' && solo === false, () => setStep('overview'), true)
  useIndietroSe(step === 'readiness' && !schedaIniziale, () => setStep('start'), true)

  async function begin(r: ReadinessCheck | null) {
    const id = source.kind === 'template'
      ? await startFromTemplate(source.templateId, r)
      : await startSession(source.type, r)
    setSessionId(id)
    setStep('live')
    onSessionStarted?.(id) // persiste l'id per sopravvivere a refresh/back
  }
  /** Il cardio parte subito: le domande sui pesi non servono. Se oggi il check c'e' gia', vale quello. */
  async function iniziaCardio(templateId: string) {
    if (inPartenza.current) return
    inPartenza.current = true
    try {
      const id = await startFromTemplate(templateId, await getTodayReadiness())
      setSessionId(id)
      setStep('live')
      onSessionStarted?.(id)
    } finally { inPartenza.current = false }
  }
  async function esciDalCardio(inCorso: boolean) {
    if (sessionId && !inCorso && await togliSedutaVuota(sessionId)) hrStopRecording()
    onExit()
  }
  async function finish() {
    await inSospeso.current?.() // il cardio in corso, o finito e non salvato, si salva qui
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
          onTemplate={(templateId, soloCardio) => { if (soloCardio) { void iniziaCardio(templateId); return } setSource({ kind: 'template', templateId }); setStep('readiness') }}
          onCancel={onExit}
        />
      )}
      {step === 'readiness' && <ReadinessScreen onStart={begin} templateId={source.kind === 'template' ? source.templateId : undefined} />}
      {/* Il ‹ dell'allenamento porta alla panoramica; da lì un altro ‹ porta alla Home. */}
      {step === 'live' && sessionId && solo === false && (
        <LiveWorkout sessionId={sessionId} onFinish={finish} onHome={() => setStep('overview')} jumpTo={jumpTo}
          onCardio={() => setCardio(true)} postoCardio={setPostoCardio} />
      )}
      {step === 'overview' && sessionId && solo === false && (
        <WorkoutOverview sessionId={sessionId} onBack={onExit} onFinish={finish}
          onCardio={() => setCardio(true)} postoCardio={setPostoCardio}
          onOpenBlock={(i) => { setJumpTo({ index: i, nonce: Date.now() }); setStep('live') }} />
      )}
      {(step === 'live' || step === 'overview') && sessionId && solo && (
        <>
          <SedutaCardio sessionId={sessionId} />
          <CardioBlock sessionId={sessionId} flushRef={inSospeso} open onOpenChange={() => undefined} posto={null} onFine={finish} onEsci={(c) => void esciDalCardio(c)} />
        </>
      )}
      {(step === 'live' || step === 'overview') && sessionId && solo === false && (
        <CardioBlock sessionId={sessionId} flushRef={inSospeso} open={cardio} onOpenChange={setCardio} posto={postoCardio} onFine={finish} />
      )}
      {step === 'finish' && sessionId && <FinishScreen sessionId={sessionId} onHome={onExit} />}
    </>
  )
}
