import { useEffect, useRef, useState } from 'react'
import { forseBackupAutomatico } from './db/backupAuto'
import { programmaTutto, programmaIntegratori } from './util/promemoria'
import { haCirc } from './db/noteCorpo'
import { aggiornaIntegratori } from './db/integratori'
import { mandaPrese } from './db/presePerCockpit'
import { aggiornaFiniti, mettiModelli, pariKit } from './db/kit'
import { mandaLab } from './db/lab'
import { db } from './db/db'
import { todayLocal, shiftDate } from './util/date'
import { useLiveQuery } from 'dexie-react-hooks'
import { ensureSeed } from './db/seed'
import { getUser } from './db/repo'
import { Onboarding } from './ui/Onboarding'
import { TodayScreen } from './ui/TodayScreen'
import { TrainScreen } from './ui/TrainScreen'
import { DietScreen } from './ui/DietScreen'
import { HealthScreen } from './ui/HealthScreen'
import { RsScreen } from './ui/RsScreen'
import { RsGiorno } from './ui/RsGiorno'
import { hrOnSave } from './util/heartRate'
import { salvaLettureCuore } from './db/repo'
import { ProfileScreen } from './ui/ProfileScreen'
import { WorkoutFlow } from './ui/WorkoutFlow'
import { AnalyticsScreen } from './ui/AnalyticsScreen'
import { TemplateEditor } from './ui/TemplateEditor'
import { ExerciseDetail } from './ui/ExerciseDetail'
import { ReadinessScreen } from './ui/ReadinessScreen'
import { Nav, type Tab } from './ui/Nav'
import { onUpdateReady, applyPwaUpdate } from './util/pwaUpdate'
import { watchAutoSync } from './db/whoop'
import { UndoToast } from './ui/UndoToast'
import { segnaFonte, fonteDi } from './rs/fonte'
import { leggiPiano } from './rs/pianoEp'
import { apriSezionePiano } from './ui/Piano'

// Stato di navigazione: unico oggetto → persiste su refresh (sessionStorage) e guida il tasto Back (history API).
type Nav = { tab: Tab; workingOut: boolean; resumeId: string | null; schedaId?: string | null; analytics: boolean; editTemplate: string | 'new' | null; exercise: string | null; exerciseNew: boolean; check: boolean; seduta: string | null; salute: string | null; salutePasso: number }
const DEFAULT_NAV: Nav = { tab: 'today', workingOut: false, resumeId: null, analytics: false, editTemplate: null, exercise: null, exerciseNew: false, check: false, seduta: null, salute: null, salutePasso: 0 }

// Avviso mostrato solo se l'aggiornamento arriva mentre ti stai allenando:
// aggiornare ricarica la pagina, quindi decidi tu quando.
function UpdateBanner() {
  return (
    <button onClick={applyPwaUpdate}
      style={{ width: '100%', marginBottom: 8, background: 'var(--gold-bg)', borderColor: 'var(--gold)', color: 'var(--gold)', fontSize: 13, padding: '9px 12px' }}>
      Nuova versione disponibile · tocca per aggiornare
    </button>
  )
}

// Traduzione delle voci vecchie: chi aveva l'app aperta su "Progressi" non deve
// ritrovarsi su una scheda che non esiste più.
const VECCHIE: Record<string, Tab> = {
  home: 'today', exercises: 'train', diet: 'food', habits: 'health', progress: 'health', profile: 'profile',
}

function loadNav(): Nav {
  try {
    const s = sessionStorage.getItem('nav')
    if (s) {
      const n = { ...DEFAULT_NAV, ...JSON.parse(s) } as Nav
      if (VECCHIE[n.tab as string]) n.tab = VECCHIE[n.tab as string]
      return n
    }
  } catch { /* ignore */ }
  return DEFAULT_NAV
}

function AppScreens() {
  const [ready, setReady] = useState(false)
  const [nav, setNav] = useState<Nav>(loadNav)
  const navRef = useRef(nav)
  navRef.current = nav
  const user = useLiveQuery(getUser, [])
  // Chi comanda il piano: da qui colore e testi, prima che si disegni il resto.
  segnaFonte(fonteDi(user))
  const [updateReady, setUpdateReady] = useState(false)

  useEffect(() => { ensureSeed().then(() => setReady(true)) }, [])

  // WHOOP si aggiorna da solo all'apertura, una volta al giorno: i dati vecchi
  // fanno mentire il Coach e i Vitali proprio quando ti dimentichi di premere.
  useEffect(() => watchAutoSync(), [])
  // Il backup settimanale, da solo: se dipende dal fatto che te lo ricordi,
  // prima o poi non c'e'.
  useEffect(() => { void forseBackupAutomatico() }, [])
  // Le notifiche: tutto quello che il telefono consegna da solo, anche ad app
  // chiusa. Si riprogramma all'avvio, a ogni rientro nell'app e appena cambia
  // un dato da cui dipendono (pesate, sedute, WHOOP, orari, uscite), cosi'
  // quelle che non servono piu' spariscono prima di partire.
  const firmaNotifiche = useLiveQuery(async () => {
    const oggi = todayLocal()
    const pesate = await db.bodyMeasurements.count()
    const pesatoOggi = await db.bodyMeasurements.where('date').equals(oggi).count()
    const conCirc = await db.bodyMeasurements.filter(haCirc).count()
    const sedute = await db.sessions.filter((s) => !!s.finishedAt).count()
    const whoop = (await db.whoopDays.orderBy('date').last())?.date ?? ''
    const u = await getUser()
    return JSON.stringify([oggi, pesate, pesatoOggi, conCirc, sedute, whoop, u?.orari ?? null, u?.uscite?.[oggi] ?? null, u?.cicloSedute, u?.cicloGiorni, u?.cicloInizio])
  }, [])
  useEffect(() => { if (firmaNotifiche != null) void programmaTutto() }, [firmaNotifiche])
  useEffect(() => {
    const rientro = () => { if (document.visibilityState === 'visible') void programmaTutto() }
    document.addEventListener('visibilitychange', rientro)
    // Con gli avvisi del check-in arrivano anche le date dei viaggi.
    const arrivati = () => { void programmaTutto() }
    window.addEventListener('autog-avvisi', arrivati)
    return () => { document.removeEventListener('visibilitychange', rientro); window.removeEventListener('autog-avvisi', arrivati) }
  }, [])
  // Gli avvisi degli integratori seguono la tabella e le ore (tutti i giorni), e
  // le prese e i pasti saltati (solo oggi e ieri sera: due chiamate al telefono).
  const firmaInteg = useLiveQuery(async () => {
    const ultima = await db.integTabelle.orderBy('at').last()
    const u = await getUser()
    return ultima ? JSON.stringify([ultima.id, u?.oreIntegratori ?? null]) : ''
  }, [])
  const firmaPrese = useLiveQuery(async () => {
    const oggi = todayLocal()
    const prese = await db.integPrese.where('date').anyOf(shiftDate(oggi, -1), oggi).primaryKeys()
    const pasti = await db.meals.where('date').equals(oggi).toArray()
    return JSON.stringify([oggi, prese, pasti.map((m) => [m.name, m.order, !!m.saltato, m.ora ?? ''])])
  }, [])
  const conIntegratori = !!firmaInteg
  useEffect(() => { if (firmaInteg) void programmaIntegratori() }, [firmaInteg])
  useEffect(() => { if (conIntegratori && firmaPrese) void programmaIntegratori(true) }, [conIntegratori, firmaPrese])
  // Le spunte tornano nel Cockpit: poco dopo l'ultima, o subito se lasci l'app.
  useEffect(() => {
    if (!conIntegratori || !firmaPrese) return
    const t = setTimeout(() => { void mandaPrese() }, 8000)
    const via = () => { if (document.visibilityState === 'hidden') { clearTimeout(t); void mandaPrese() } }
    document.addEventListener('visibilitychange', via)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', via) }
  }, [conIntegratori, firmaPrese, firmaInteg])
  // I kit si tengono in pari col Cockpit: all'apertura, al rientro e poco dopo ogni modifica.
  const firmaKit = useLiveQuery(async () => {
    const righe = (await Promise.all([db.kit.toArray(), db.kitUsi.toArray(), db.prove.toArray()])).flat()
    return righe.map((r) => r.updatedAt).sort().pop() ?? ''
  }, [])
  useEffect(() => {
    const giro = () => { if (document.visibilityState === 'visible') void (async () => { await mettiModelli(); await aggiornaFiniti(); await pariKit() })() }
    giro()
    document.addEventListener('visibilitychange', giro)
    return () => document.removeEventListener('visibilitychange', giro)
  }, [])
  useEffect(() => {
    if (!firmaKit) return
    const t = setTimeout(() => { void pariKit(true) }, 5000)
    return () => clearTimeout(t)
  }, [firmaKit])
  // Il Lab per il Cockpit: poco dopo l'apertura, e quando cambia un esperimento.
  const firmaProve = useLiveQuery(async () => (await db.prove.toArray()).map((p) => p.updatedAt).sort().pop() ?? '-', [])
  useEffect(() => {
    if (!firmaProve) return
    const t = setTimeout(() => { void mandaLab() }, 20_000)
    return () => clearTimeout(t)
  }, [firmaProve])
  // La tabella degli integratori e il piano approvato, scritti nel Cockpit: all'apertura e al rientro.
  useEffect(() => {
    const leggi = () => { if (document.visibilityState === 'visible') { void aggiornaIntegratori(); void leggiPiano() } }
    leggi()
    document.addEventListener('visibilitychange', leggi)
    return () => document.removeEventListener('visibilitychange', leggi)
  }, [])
  // Chi salva le letture della fascia lo decide qui: il modulo bluetooth non
  // conosce il database, e cosi' resta buono anche fuori da questa app.
  useEffect(() => { hrOnSave((id, serie) => { void salvaLettureCuore(id, serie) }) }, [])

  // Nuova versione: NON si applica mai da sola. Applicarla ricarica la pagina, e
  // ricaricare mentre stai usando l'app — dieta a meta', calendario aperto — e'
  // esattamente il "si e' rinfrescato tutto da solo" che non deve piu' succedere.
  // Arriva l'avviso, aggiorni quando ti va bene tu.
  useEffect(() => onUpdateReady(setUpdateReady), [])

  // History: ogni navigazione "in profondità" fa pushState; il Back del telefono torna indietro
  // dentro l'app invece di uscire. Refresh: ripristina l'ultimo stato salvato.
  useEffect(() => {
    history.replaceState(navRef.current, '')
    const onPop = (e: PopStateEvent) => {
      const n = (e.state as Nav) ?? DEFAULT_NAV
      navRef.current = n
      try { sessionStorage.setItem('nav', JSON.stringify(n)) } catch { /* ignore */ }
      setNav(n)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  function commit(patch: Partial<Nav>, mode: 'push' | 'replace') {
    const next = { ...navRef.current, ...patch }
    navRef.current = next
    try { sessionStorage.setItem('nav', JSON.stringify(next)) } catch { /* ignore */ }
    if (mode === 'push') history.pushState(next, ''); else history.replaceState(next, '')
    setNav(next)
  }
  const push = (patch: Partial<Nav>) => commit(patch, 'push')
  const replace = (patch: Partial<Nav>) => commit(patch, 'replace')
  const back = () => history.back() // un solo punto: il Back UI usa la history come quello hardware

  if (!ready || user === undefined) return <div className="app"><p className="muted">Avvio…</p></div>

  // Primo avvio: onboarding guidato.
  if (user && !user.onboarded) {
    return <div className="app slide-up"><Onboarding onDone={() => replace({ tab: 'today' })} /></div>
  }

  // Flussi a schermo intero (senza tab bar).
  if (nav.workingOut) {
    return (
      <div className="app slide-up">
        {updateReady && <UpdateBanner />}
        <WorkoutFlow
          resumeSessionId={nav.resumeId}
          schedaIniziale={nav.schedaId ?? null}
          onSessionStarted={(id) => replace({ resumeId: id })}
          onExit={back}
        />
      </div>
    )
  }
  // Check del giorno dalla Home: si può fare anche senza allenarsi.
  if (nav.check) {
    return <div className="app slide-up"><ReadinessScreen mode="daily" onStart={back} onCancel={back} /></div>
  }
  if (nav.analytics) {
    return <div className="app slide-up"><AnalyticsScreen onBack={back} /></div>
  }
  if (nav.editTemplate) {
    return <div className="app slide-up"><TemplateEditor templateId={nav.editTemplate === 'new' ? null : nav.editTemplate} onBack={back} /></div>
  }

  return (
    <div className="app">
      <RsGiorno />
      {/* L'avviso sta in tutte le schermate, non solo nell'allenamento: prima
          fuori di li' l'aggiornamento si prendeva da solo il diritto di ricaricare. */}
      {updateReady && <UpdateBanner />}
      <div className="screen" key={nav.tab}>
        {nav.tab === 'today' && (
          <TodayScreen
            onStartWorkout={() => push({ workingOut: true, resumeId: null })}
            onResumeWorkout={(id) => push({ workingOut: true, resumeId: id })}
            onOpenCheck={() => push({ check: true })}
            onPiano={() => { apriSezionePiano(); push({ tab: 'rs' }) }}
            onGo={(dove, sezione) => push({ tab: dove, seduta: null, salute: sezione ?? null, salutePasso: navRef.current.salutePasso + 1 })}
            onApriSeduta={(id) => push({ tab: 'train', seduta: id })}
          />
        )}
        {nav.tab === 'train' && (nav.exercise
          ? <ExerciseDetail exerciseId={nav.exercise} onBack={back} startEditing={nav.exerciseNew} />
          : <TrainScreen
            onStartWorkout={() => push({ workingOut: true, resumeId: null, schedaId: null })}
            onStartScheda={(id) => push({ workingOut: true, resumeId: null, schedaId: id })}
            onResumeWorkout={(id) => push({ workingOut: true, resumeId: id })}
            onOpen={(id, isNew) => push({ exercise: id, exerciseNew: !!isNew })}
            apriSeduta={nav.seduta} />)}
        {nav.tab === 'food' && <DietScreen />}
        {nav.tab === 'health' && <HealthScreen vai={nav.salute} vaiNonce={nav.salutePasso} />}
        {nav.tab === 'rs' && <RsScreen />}
        {nav.tab === 'profile' && (
          <ProfileScreen
            onEditTemplate={(id) => push({ editTemplate: id })}
            onNewTemplate={() => push({ editTemplate: 'new' })}
          />
        )}
      </div>
      <Nav tab={nav.tab} fonte={fonteDi(user)} onChange={(t) => push({ tab: t, exercise: null, exerciseNew: false, seduta: null })} />
    </div>
  )
}

// L'annulla vive fuori dalle schermate: vale per ogni eliminazione, ovunque tu sia.
export default function App() {
  return (
    <>
      <AppScreens />
      <UndoToast />
    </>
  )
}
