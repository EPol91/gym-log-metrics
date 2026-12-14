// Gli integratori in Cibo: il riquadro «con questo pasto» dentro i pasti, la
// striscia «Fuori pasto» col suo foglio, e la lista in Profilo → Integrazione.
//
// La tabella si scrive nel Cockpit (e' il portapillole vero): qui si vede e si
// spunta. Ogni riga dice il suo scomparto, perche' e' quello che apri.

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useBloccoScroll, useIndietro } from './useBloccoScroll'
import { useTrascinaGiu } from './useTrascinaGiu'
import { FoglioOrario } from './FoglioOra'
import {
  segnaPrese, togliPrese, impostaOraMomento, nomeMomento, momentiDi, istante, PARTENZA, FINE_NOTTE,
  tabellaDiOggi, aggiornaIntegratori, type VoceInteg, type VoceFuori, type EsitoLettura,
} from '../db/integratori'
import { preseMandate } from '../db/presePerCockpit'
import { attivo, accendi, programmaIntegratori, promemoriaDisponibili } from '../util/promemoria'
import { pushUndo } from '../util/undo'
import { todayLocal } from '../util/date'
import { minuti, oraAdesso } from '../tempo/orari'
import type { Integratore } from '../db/schema'

/** La capsula: l'icona di tutto quello che e' integratore. */
export function Capsula({ lato = 15 }: { lato?: number }) {
  return (
    <svg className="capsula" viewBox="0 0 24 24" width={lato} height={lato} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
      <g transform="rotate(-40 12 12)">
        <rect x="2.5" y="7.5" width="19" height="9" rx="4.5" />
        <path d="M12 7.5H7a4.5 4.5 0 0 0 0 9h5z" fill="currentColor" />
      </g>
    </svg>
  )
}

const presi = (voci: VoceInteg[]) => voci.filter((v) => v.presa).length

/** Quanti ne hai presi, accanto al nome del pasto: si legge anche a pasto chiuso. */
export function ContaPasto({ voci }: { voci: VoceInteg[] }) {
  const n = presi(voci)
  return (
    <span className="conta-caps" aria-label={`Integratori: ${n} di ${voci.length}`}>
      <Capsula lato={14} />{n}/{voci.length}{n === voci.length ? ' ✓' : ''}
    </span>
  )
}

/**
 * I riquadri che hai aperto o chiuso, finche' l'app resta aperta. All'inizio e'
 * aperto quello a cui manca qualcosa; completarlo non lo chiude sotto il dito,
 * cosi' dopo «Presi tutti» puoi togliere quelli che non hai preso.
 */
const riquadri = new Map<string, boolean>()

/** «Con questo pasto», sotto i cibi. */
export function RiquadroPasto({ data, voci }: { data: string; voci: VoceInteg[] }) {
  const chiave = `${data}|${voci[0].momento}`
  if (!riquadri.has(chiave)) riquadri.set(chiave, presi(voci) < voci.length)
  const [, ridisegna] = useState(0)
  const aperto = riquadri.get(chiave)!
  const mancano = voci.filter((v) => !v.presa)

  async function tutti() {
    await segnaPrese(data, mancano, true)
    pushUndo(`${mancano.length} integratori segnati`, () => togliPrese(data, mancano))
  }

  return (
    // Tenere premuto qui non deve sollevare il pasto: si sta spuntando.
    <div className="integ-box" onPointerDown={(e) => e.stopPropagation()}>
      <div className="integ-testa">
        <button className="integ-eti" aria-expanded={aperto}
          onClick={() => { riquadri.set(chiave, !aperto); ridisegna((n) => n + 1) }}>
          <Capsula />con questo pasto
          <span style={{ color: 'var(--faint)', fontSize: 12 }}>{aperto ? '▴' : '▾'}</span>
        </button>
        {mancano.length > 1 && <button className="chip integ-tutti" onClick={() => void tutti()}>Presi tutti</button>}
        {mancano.length === 0 && <span style={{ color: 'var(--gold)', fontSize: 12, fontWeight: 600 }}>tutti presi ✓</span>}
      </div>
      {aperto && voci.map((v) => (
        <button key={v.chiave} className="integ-r" role="checkbox" aria-checked={!!v.presa}
          onClick={() => void segnaPrese(data, [v], !v.presa)}>
          <span className={v.presa ? 'spunta-i si' : 'spunta-i'} />
          <span className="integ-t"><b>{v.nome}</b>{v.dose && <i>{v.dose}</i>}</span>
          <span className="scomparto">scomparto {v.n}</span>
        </button>
      ))}
    </div>
  )
}

const oraDi = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Il giorno a cui appartiene un istante: fino alle 4 di notte e' ancora la sera prima. */
function giornoDi(iso: string): string {
  const d = new Date(new Date(iso).getTime() - minuti(FINE_NOTTE) * 60_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** La striscia «Fuori pasto»: quanti, il prossimo, e la giornata coi pallini. */
export function FuoriPasto({ data, voci }: { data: string; voci: VoceFuori[] }) {
  const [aperto, setAperto] = useState(false)
  // «Prossimo» e il segno «ora» camminano con l'orologio.
  const [adesso, setAdesso] = useState(() => Date.now())
  useEffect(() => { const t = window.setInterval(() => setAdesso(Date.now()), 60_000); return () => clearInterval(t) }, [])

  const oggi = data === todayLocal()
  const n = presi(voci)
  const primo = voci.find((v) => !v.presa && v.ora)
  const insieme = primo ? voci.filter((v) => !v.presa && v.momento === primo.momento && v.ora === primo.ora) : []

  // I pallini: uno per ora, pieno quando hai preso tutto.
  const punti = [...new Set(voci.filter((v) => v.ora).map((v) => v.ora!))].map((ora) => ({
    ora, min: minuti(ora) + (ora < FINE_NOTTE ? 1440 : 0), pieno: voci.filter((v) => v.ora === ora).every((v) => v.presa),
  }))
  const daMin = Math.min(360, ...punti.map((p) => p.min - 30))
  const aMin = Math.max(1440, ...punti.map((p) => p.min + 30))
  const pos = (m: number) => Math.max(0, Math.min(100, ((m - daMin) / (aMin - daMin)) * 100))
  const d = new Date(adesso)
  const segno = oggi ? pos(d.getHours() * 60 + d.getMinutes()) : null
  // Due scritte troppo vicine si coprirebbero: resta la prima.
  const scritte: number[] = []
  const libera = (x: number) => { if (scritte.some((y) => Math.abs(x - y) < 11)) return false; scritte.push(x); return true }

  return (
    <>
      <button className="card striscia-fp" onClick={() => setAperto(true)}>
        <span className="row" style={{ gap: 8, alignItems: 'center' }}>
          <Capsula /><strong style={{ fontSize: 14 }}>Fuori pasto</strong>
          <span className="muted" style={{ flex: 1, minWidth: 0, fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {n === voci.length ? 'tutti presi ✓'
              : oggi && primo ? (
                <>{istante(data, primo.ora!) <= adesso ? 'manca' : 'prossimo'} <b style={{ color: 'var(--text)', fontWeight: 600 }}>{primo.ora}</b> · {primo.nome}{insieme.length > 1 ? ` +${insieme.length - 1}` : ''}</>
              ) : oggi ? 'tocca per scegliere le ore' : ''}
          </span>
          <span style={{ fontFamily: 'var(--f-numeri)', fontWeight: 600, color: 'var(--gold)', fontSize: 16 }}>{n}/{voci.length}</span>
          <span style={{ color: 'var(--faint)', fontSize: 12 }}>▾</span>
        </span>
        {punti.length > 0 && (
          <span className="linea-fp">
            <span className="filo" />
            {segno != null && <span className="filo fatto" style={{ width: `${segno}%` }} />}
            {segno != null && <span className="adesso" style={{ left: `${segno}%` }} />}
            {punti.map((p) => <span key={p.ora} className={p.pieno ? 'pallino si' : 'pallino'} style={{ left: `${pos(p.min)}%` }} />)}
            {punti.map((p) => libera(pos(p.min)) && <span key={p.ora} className="scritta" style={{ left: `${pos(p.min)}%` }}>{p.ora}</span>)}
            {segno != null && libera(segno) && <span className="scritta" style={{ left: `${segno}%`, color: '#cfc9bc' }}>ora</span>}
          </span>
        )}
      </button>
      {aperto && <FoglioFuoriPasto data={data} voci={voci} onClose={() => setAperto(false)} />}
    </>
  )
}

function FoglioFuoriPasto({ data, voci, onClose }: { data: string; voci: VoceFuori[]; onClose: () => void }) {
  useBloccoScroll()
  useIndietro(onClose)
  const foglio = useTrascinaGiu(onClose)
  const [scegli, setScegli] = useState<VoceFuori | null>(null)
  const [avviso, setAvviso] = useState(() => attivo('integratori'))
  const oggi = data === todayLocal()

  return (
    <>
      {createPortal(
        <div onClick={onClose}
          style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div ref={foglio} className="foglio-fp" role="dialog" aria-label="Fuori pasto" onClick={(e) => e.stopPropagation()}>
            <div style={{ width: 38, height: 4, borderRadius: 4, background: '#3a3730', margin: '0 auto 10px' }} />
            <div className="row spread" style={{ alignItems: 'center' }}>
              <div className="row" style={{ gap: 8, alignItems: 'center' }}><Capsula /><h2 style={{ fontSize: 21, margin: 0 }}>Fuori pasto</h2></div>
              <span style={{ fontFamily: 'var(--f-numeri)', fontWeight: 600, color: 'var(--gold)', fontSize: 18 }}>
                {presi(voci)}/{voci.length} <span className="muted" style={{ fontFamily: 'var(--f-testo)', fontSize: 12, fontWeight: 400 }}>presi</span>
              </span>
            </div>
            <div className="muted" style={{ fontSize: 11.5, margin: '3px 0 6px' }}>
              {oggi && oraAdesso() < FINE_NOTTE
                ? 'È già il giorno nuovo: quelli di ieri sera si segnano in «Ieri».'
                : 'Tocca il pallino quando lo prendi, l’ora per sceglierla.'}
            </div>

            {voci.map((v) => (
              <div key={v.chiave} className="fp">
                <button className="tocco-spunta" role="checkbox" aria-checked={!!v.presa} aria-label={`${v.nome}, ${nomeMomento(v.momento)}`}
                  onClick={() => void segnaPrese(data, [v], !v.presa)}>
                  <span className={v.presa ? 'spunta-i si' : 'spunta-i'} />
                </button>
                <button className={v.senzaPasto ? 'ora-pasto grigia' : v.ora ? 'ora-pasto' : 'ora-pasto vuota'} disabled={v.senzaPasto}
                  aria-label={`Ora di ${nomeMomento(v.momento)}`} onClick={() => setScegli(v)}>
                  {v.ora ?? '—:—'}
                </button>
                <span className="t">
                  <b>{v.nome}</b>
                  <i>{[v.dose, nomeMomento(v.momento), v.pasto === true ? 'col pasto' : ''].filter(Boolean).join(' · ')}</i>
                  <span className="row wrap" style={{ gap: 5, marginTop: 4 }}>
                    <span className="scomparto">scomparto {v.n}</span>
                    {v.presa && <span className="scomparto">{data === giornoDi(v.presa.alle) ? `preso alle ${oraDi(v.presa.alle)}` : 'segnato dopo'}</span>}
                    {v.senzaPasto && <span className="scomparto">pasto che quel giorno non c’è</span>}
                  </span>
                </span>
              </div>
            ))}

            {oggi && (
              <div className="row spread" style={{ borderTop: '1px solid var(--line)', padding: '11px 0 2px', gap: 10 }}>
                <span style={{ fontSize: 13 }}>Avviso sul telefono
                  <span className="muted" style={{ display: 'block', fontSize: 11, lineHeight: 1.4 }}>
                    {promemoriaDisponibili()
                      ? 'All’ora di ogni momento, con gli scomparti. Vale anche per i pasti; senza ora non arriva.'
                      : 'Arriva solo nell’app installata, non nel browser.'}
                  </span>
                </span>
                <button role="switch" aria-checked={avviso} aria-label="Avviso integratori" className={avviso ? 'interruttore on' : 'interruttore'}
                  onClick={() => { accendi('integratori', !avviso); setAvviso(!avviso); void programmaIntegratori() }} />
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}

      {/* Fratello del foglio, non figlio: il tocco sullo sfondo chiude solo questo. */}
      {scegli && (
        <FoglioOrario titolo={nomeMomento(scegli.momento)} proposta={scegli.ora ?? PARTENZA[scegli.momento] ?? '12:00'}
          onOra={(ora) => impostaOraMomento(scegli.momento, ora)}
          altre={scegli.ora ? [{ testo: 'Togli l’ora', tenue: true, fai: () => impostaOraMomento(scegli.momento, null) }] : []}
          nota="Vale ogni giorno, per tutti gli integratori di questo momento."
          onClose={() => setScegli(null)} />
      )}
    </>
  )
}

// ---------- Profilo → Integrazione ----------

const ESITI: Record<EsitoLettura, string> = {
  nuova: 'Presa la tabella nuova.', uguale: 'È già l’ultima.', niente: 'Dal Cockpit non è ancora arrivata nessuna tabella.',
  errore: 'Non risponde: riprova fra poco.', scollegato: 'Prima collega WHOOP, qui in Profilo: il Cockpit passa da lì.', presto: '',
}

/** La riga del Profilo: quanti sono, o che manca la tabella. */
export function riassuntoIntegratori(celle: Integratore[] | undefined): string {
  return celle ? `${celle.length} ${celle.length === 1 ? 'scomparto' : 'scomparti'}` : 'nessuna tabella'
}

/** La tabella com'e' adesso, in sola lettura: si cambia nel Cockpit. */
export function IntegrazioneSettings() {
  const t = useLiveQuery(tabellaDiOggi, [])
  const [esito, setEsito] = useState<string | null>(null)
  const [mandate, setMandate] = useState(preseMandate)
  useEffect(() => {
    const f = () => setMandate(preseMandate())
    window.addEventListener('prese-mandate', f)
    return () => window.removeEventListener('prese-mandate', f)
  }, [])
  const aggiorna = () => { setEsito('…'); void aggiornaIntegratori(true).then((e) => setEsito(ESITI[e])) }
  if (t === undefined) return null

  // Dentro ogni gruppo restano in ordine di scomparto, come nel portapillole.
  const celle = [...(t?.celle ?? [])].sort((a, b) => a.n - b.n)
  const gruppi: { nome: string; celle: Integratore[] }[] = [
    { nome: 'Col pasto', celle: celle.filter((c) => c.pasto === true) },
    { nome: 'Lontano dai pasti', celle: celle.filter((c) => c.pasto === false) },
    { nome: 'Con o senza pasto', celle: celle.filter((c) => c.pasto == null) },
  ].filter((g) => g.celle.length)
  const gma = (iso: string) => new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.')
  const quando = t ? gma(t.at) : ''

  return (
    <div className="col" style={{ gap: 14 }}>
      <p className="muted small" style={{ margin: 0, lineHeight: 1.45 }}>
        {t ? `La tua tabella del Cockpit, mandata il ${quando} alle ${oraDi(t.at)}${t.da ? ` da ${t.da}` : ''}. Si cambia lì, in Integrazione.`
          : 'Ancora nessuna tabella: nel Cockpit apri Integrazione e premi «Manda a ETP».'}
        {t && (mandate
          ? ` Le spunte tornano lì da sole: ultime il ${gma(mandate)} alle ${oraDi(mandate)}.`
          : ' Le spunte tornano lì da sole, poco dopo che le segni.')}
      </p>
      {gruppi.map((g) => (
        <div key={g.nome}>
          <div className="integ-grp"><Capsula />{g.nome}</div>
          {g.celle.map((c) => (
            <div key={c.n} className="integ-voce">
              <span className="t"><b>{c.nome}</b><i>{[c.dose, `scomparto ${c.n}`].filter(Boolean).join(' · ')}</i></span>
              <span className={c.pasto === true ? 'pill-p oro' : 'pill-p'}>
                {momentiDi(c.momento).map(nomeMomento).join(' + ') || 'senza momento'}
              </span>
            </div>
          ))}
        </div>
      ))}
      <button className="ghost" onClick={aggiorna}>Aggiorna dal Cockpit</button>
      {esito && <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>{esito}</p>}
    </div>
  )
}
