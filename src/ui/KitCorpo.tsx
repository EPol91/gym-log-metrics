// Il kit che si giudica dal peso: il corpo che si svuota. Oro sono i liquidi in
// piu' rispetto alla mattina della cena salata, e scende soltanto quando scende
// il peso vero. Attorno, un riquadro per obiettivo: grande quello che devi fare,
// sotto quello che risulta finora. I conti stanno in db/kit e db/rientro.
//
// Le due immagini vengono da Z-Anatomy / BodyParts3D (CC BY-SA 4.0), e restano
// con quella licenza.

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import scuro from '../assets/kit-corpo-scuro.webp'
import oro from '../assets/kit-corpo-oro.webp'
import { db } from '../db/db'
import { STEPS } from '../db/habits'
import {
  ACQUA, andamento, chiudiUso, controIlSolito, elencoUsi, fermaKit, giornoKit, giudicaUso, inCorso, rimettiUso, segnaVoce, testoVoce,
  type Andamento, type GiornoKit, type StatoVoce,
} from '../db/kit'
import { RIENTRATO } from '../db/rientro'
import { pushUndo } from '../util/undo'
import { daysBetween, shiftDate, todayLocal } from '../util/date'
import type { KitUso } from '../db/schema'

const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']
const MATTINA = ['', 'prima', 'seconda', 'terza', 'quarta']
const gm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`
const giornoLungo = (d: string) => `${GIORNI[new Date(d + 'T12:00:00').getDay()]} ${gm(d)}`
const num = (n: number, d = 2) => n.toFixed(d).replace('.', ',').replace(/,?0+$/, (z) => (z.startsWith(',') ? '' : d ? '' : z))
const uno = (n: number) => Math.abs(n).toFixed(1).replace('.', ',')
const mila = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const conSegno = (n: number, d = 1) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(d).replace('.', ',')}`

// ---------- il corpo ----------

const H = 366, L = 136
/** Due chili e due riempiono il corpo: oltre, resta pieno. */
const quota = (kg: number) => H * (0.93 - 0.83 * Math.min(1, Math.max(0, kg) / 2.2))

/** Il livello va dove dice la bilancia, piano, con la superficie che si muove appena. */
export function Statua({ kg, alta = H }: { kg: number; alta?: number }) {
  const id = useId().replace(/[^a-z0-9]/gi, '')
  const onda = useRef<SVGPathElement>(null), pelo = useRef<SVGPathElement>(null), livello = useRef(0)
  useEffect(() => {
    const meta = Math.max(0, kg), fermo = matchMedia('(prefers-reduced-motion: reduce)').matches
    let giro = 0, prima = 0
    const disegna = (t: number) => {
      const y0 = quota(livello.current), a = fermo || livello.current < 0.15 ? 0 : 2.6
      let d = ''
      for (let x = 0; x <= L; x += 6) d += `${x ? 'L' : 'M'}${x} ${(y0 + Math.sin(x / 17 + t / 620) * a + Math.sin(x / 9 - t / 900) * a * 0.4).toFixed(1)}`
      onda.current?.setAttribute('d', `${d}L${L + 6} ${H}L0 ${H}Z`)
      pelo.current?.setAttribute('d', d)
    }
    const passo = (t: number) => {
      const dt = prima ? Math.min(60, t - prima) : 16
      prima = t
      livello.current += (meta - livello.current) * (1 - Math.exp(-dt / 420))
      disegna(t)
      giro = requestAnimationFrame(passo)
    }
    if (fermo) { livello.current = meta; disegna(0) } else { disegna(0); giro = requestAnimationFrame(passo) }
    return () => cancelAnimationFrame(giro)
  }, [kg])
  return (
    <svg width={Math.round((alta * L) / H)} height={alta} viewBox={`0 0 ${L} ${H}`} role="img" aria-label="Livello dei liquidi in più" style={{ flex: 'none', display: 'block' }}>
      <defs>
        <clipPath id={`c${id}`}><path ref={onda} /></clipPath>
        <mask id={`m${id}`} style={{ maskType: 'alpha' }}><image href={oro} width={L} height={H} /></mask>
      </defs>
      <image href={scuro} width={L} height={H} style={{ filter: 'brightness(.8)' }} />
      <g clipPath={`url(#c${id})`}><image href={oro} width={L} height={H} style={{ filter: 'saturate(.82) brightness(.9)' }} /></g>
      <g mask={`url(#m${id})`}><path ref={pelo} fill="none" stroke="#fff3c4" strokeWidth={2.5} opacity={0.9} /></g>
    </svg>
  )
}

// ---------- i riquadri ----------

const SEGNI = {
  acqua: 'M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z',
  sale: 'M9 3.5h6l1 4H8zM8 7.5h8l1 13H7zM11 5.5h.01M13 5.5h.01',
  cibo: 'M4 12h16a8 8 0 0 1-16 0zM9 8.5c-1-1.5 1-2 0-4M14 8.5c-1-1.5 1-2 0-4',
  passi: 'M8 4c2 0 3 2 2.7 5L10 13H6.5L6 9c-.3-3 .5-5 2-5zM6.800 15.5h3v1.500a1.500 1.500 0 0 1-3 0zM16 7c2 0 2.800 2 2.500 5l-.5 4h-3.500l-.7-4c-.3-3 .7-5 2.200-5zM14.700 18.500h3V20a1.500 1.500 0 0 1-3 0z',
  sudore: 'M3 17a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M14 17a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M6.500 17l3-7h6l2 7M9.500 10L8.500 7H6.500M15.500 10l-1-4h2.500',
  sonno: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
  altro: 'M5 12.5l4.500 4.500L19 7.500',
}
type Segno = keyof typeof SEGNI
function Ico({ quale, lato = 17, tratto = 1.8 }: { quale: Segno; lato?: number; tratto?: number }) {
  return <svg viewBox="0 0 24 24" width={lato} height={lato} fill="none" stroke="currentColor" strokeWidth={tratto} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }} aria-hidden="true"><path d={SEGNI[quale]} /></svg>
}

interface Tessera {
  /** quello che si spunta: l'id della voce, o l'acqua */
  id: string
  /** il posto nella schermata: ON e OFF hanno voci diverse ma lo stesso riquadro */
  posto: string
  nome: string
  segno: Segno
  lato: 'sx' | 'dx'
  grande: ReactNode
  sotto: string
  fatta: boolean
  oltre?: boolean
  perc?: number
  /** la spunti tu */
  mano: boolean
  titolo: string
  perche: string
  /** come si conta, quando non la spunti tu */
  conta?: string
}

const grande = (n: ReactNode, unita?: string, prima?: string) => <>{prima && <i>{prima} </i>}{n}{unita && <i> {unita}</i>}</>
const parole = (t: string) => <span className="tx">{t}</span>

function tessere(g: GiornoKit, passiDiSempre: number | undefined, passato: boolean): Tessera[] {
  const out: Tessera[] = []
  const diVoce = (x: StatoVoce): Tessera => {
    const v = x.voce, righe = (v.perche ?? '').split('\n'), titoloSuo = righe.length > 1 ? righe[0] : ''
    const base = {
      id: v.id, fatta: x.fatta, oltre: x.no && passato, mano: !x.daDati,
      lato: v.sezione === 'movimento' ? 'dx' as const : 'sx' as const,
      titolo: testoVoce(v, passiDiSempre), perche: righe.slice(titoloSuo ? 1 : 0).join('\n') || v.sotto || '',
    }
    switch (v.dato) {
      case 'sale': return {
        ...base, posto: 'sale', nome: 'Sale', segno: 'sale', perc: x.perc ?? 0, mano: !x.daDati && passato,
        grande: v.numero != null ? grande(num(v.numero), 'g', 'max') : parole('da scrivere'), oltre: x.no,
        sotto: x.n != null ? `${passato ? '' : 'finora '}${num(x.n)} g` : 'niente in Cibo',
        titolo: `Sale aggiunto: massimo ${v.numero != null ? num(v.numero) : '?'} g${g.salePiano != null ? `, il piano ne ha ${num(g.salePiano)}` : ''}`,
        conta: 'Lo conta da solo da Cibo, e lo chiude a fine giornata.',
      }
      case 'passi': {
        const meta = v.numero ?? passiDiSempre
        return {
          ...base, posto: 'passi', nome: 'Passi', segno: 'passi', perc: x.perc ?? 0, mano: !x.daDati && passato, oltre: false,
          grande: meta ? mila(meta) : parole('i tuoi'), sotto: x.n != null ? `${passato ? '' : 'finora '}${mila(x.n)}` : 'non ancora letti',
          titolo: `Passi: ${meta ? mila(meta) : 'il tuo obiettivo'}${v.numero ? '' : ', come nel piano'}`, conta: 'Li conta da solo.',
        }
      }
      case 'sonno': case 'letto': return {
        ...base, posto: 'sonno', nome: 'Sonno', segno: 'sonno', mano: !x.daDati && passato,
        grande: v.dato === 'sonno' ? grande(v.numero != null ? num(v.numero) : '–', 'ore') : grande(v.ora ?? '–', undefined, 'entro'),
        sotto: x.daDati ? x.testo ?? '' : v.dato === 'sonno' && v.ora ? `a letto alle ${v.ora}` : 'da WHOOP',
        titolo: v.dato === 'sonno' ? `Sonno: ${v.numero != null ? num(v.numero) : '–'} ore${v.ora ? `, a letto alle ${v.ora}` : ''}` : base.titolo,
        conta: x.daDati ? 'L’ha letto da WHOOP.' : 'Lo legge da WHOOP domattina.',
      }
      case 'sudore': return {
        ...base, posto: 'sudore', nome: 'Sudore', segno: 'sudore', grande: v.numero != null ? grande(mila(v.numero), 'min') : parole(v.testo),
        sotto: x.daDati ? x.testo ?? 'fatto' : x.fatta ? 'fatto' : x.testo ?? v.sotto ?? 'da fare',
        titolo: titoloSuo || base.titolo, conta: 'L’ha letto dal cardio registrato.',
      }
      case 'seduta': return {
        ...base, posto: 'sudore', nome: 'Sudore', segno: 'sudore', grande: parole(v.testo), sotto: x.fatta ? 'fatta' : v.sotto ?? 'da fare',
        titolo: titoloSuo || base.titolo, conta: 'L’ha letta dall’allenamento.',
      }
      default: {
        const cibo = v.sezione === 'pasti'
        return {
          ...base, posto: `${v.sezione}-${out.filter((t) => t.posto.startsWith(v.sezione)).length}`,
          nome: cibo ? 'Cibo' : v.sezione === 'movimento' ? 'Riposo' : v.sezione === 'integratori' ? 'Integratori' : 'Mattino', segno: cibo ? 'cibo' : 'altro',
          grande: parole(v.testo), sotto: x.fatta ? x.testo ?? 'fatto' : x.testo ?? v.sotto ?? 'da fare',
          titolo: titoloSuo || base.titolo, conta: 'Lo legge da solo.',
        }
      }
    }
  }
  for (const x of g.voci) out.push(diVoce(x))
  if (g.acqua?.obiettivo != null) {
    const { obiettivo: o, piano, litri, fatta } = g.acqua, meno = piano != null && o < piano - 0.01
    const acqua: Tessera = {
      id: ACQUA, posto: 'acqua', nome: 'Acqua', segno: 'acqua', lato: 'sx', fatta, mano: litri < o, grande: grande(num(o), 'L'),
      sotto: fatta ? 'bevuta' : litri > 0 ? `finora ${num(litri)} L` : 'da bere',
      titolo: meno ? `Acqua: ${num(o)} litri, ${num(piano! - o)} meno del piano` : `Acqua: ${num(o)} litri, come nel piano`,
      perche: `Non risulta che bere di più faccia drenare. ${meno ? 'Con meno sale serve meno acqua: scendono insieme.' : 'Qui basta la tua quota normale, distribuita fino a cena.'} Vale anche il tè senza zucchero. **Non tagliarla oltre.**`,
      conta: 'L’ha letta da Cibo.',
    }
    const k = out.findIndex((t) => t.posto === 'sale')
    out.splice(k + 1, 0, acqua)
  }
  return out
}

const grassetto = (t: string) => t.split(/\*\*(.+?)\*\*/).map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x))

// ---------- la schermata ----------

export function GiornataCorpo({ u, onChiudi, onVia }: { u: KitUso; onChiudi: () => void; onVia: () => void }) {
  const oggi = todayLocal()
  const finito = !inCorso(u, oggi)
  const giorni = Array.from({ length: u.giorni }, (_, i) => shiftDate(u.dal, i))
  const [ieri, setIeri] = useState(false)
  const [aperto, setAperto] = useState<string | null>(null)
  const quale = giorni.indexOf(oggi)
  const giorno = quale > 0 && ieri ? giorni[quale - 1] : giorni[Math.max(0, quale)]
  const dati = useLiveQuery(() => Promise.all([
    Promise.all((finito ? giorni : [giorno]).map((d) => giornoKit(u, d, oggi))), andamento(u, oggi),
    db.habits.where('key').equals(STEPS).first(), elencoUsi(),
  ]), [u, giorno, finito, oggi])
  if (!dati) return null
  const [gg, a, passi, usi] = dati
  const passato = giorno < oggi, presto = u.dal > oggi
  const T = finito ? [] : tessere(gg[0], passi?.target, passato)
  const oggiK = daysBetween(a.sera, finito ? shiftDate(u.dal, u.giorni) : oggi)
  // Il livello e' l'ultimo peso vero: se stamattina non ti sei pesato, resta quello di prima.
  const ultimoK = a.suo.slice(0, oggiK + 1).reduce<number>((m, v, k) => (v != null && k > 0 ? k : m), -1)
  const su = ultimoK > 0 ? a.suo[ultimoK]! : null
  const scelta = T.find((t) => t.posto === aperto)
  const fatte = T.filter((t) => t.fatta).length

  async function ferma() {
    await fermaKit(u, oggi)
    pushUndo(u.dal >= oggi ? 'Kit tolto' : 'Kit fermato', () => rimettiUso(u))
    if (u.dal >= oggi) onVia()
  }
  const tocca = (t: Tessera) => setAperto(aperto === t.posto ? null : t.posto)
  const riquadro = (t: Tessera) => (
    <button key={t.posto} className={`kc-vo${t.fatta ? ' si' : ''}${aperto === t.posto ? ' ap' : ''}`} aria-expanded={aperto === t.posto} onClick={() => tocca(t)}>
      <span className="e"><Ico quale={t.segno} />{t.nome}</span>
      <span className="v">{t.grande}</span>
      {t.perc != null
        ? <><span className={t.oltre ? 'd oltre' : 'd'}>{t.sotto}{t.oltre && t.posto === 'sale' ? ', oltre' : ''}</span><span className="bb"><i style={{ width: `${t.perc}%`, ...(t.oltre ? { background: '#ff8a7f' } : {}) }} /></span></>
        : <span className="ri"><span className="d">{t.sotto}</span><span className="sp"><Ico quale="altro" lato={12} tratto={3} /></span></span>}
    </button>
  )
  // Finito: lo stesso posto, con quanti giorni l'hai centrato.
  const centrati = () => {
    const m = new Map<string, Tessera & { si: number; su: number }>()
    gg.forEach((g) => tessere(g, passi?.target, true).forEach((t) => {
      const c = m.get(t.posto) ?? { ...t, si: 0, su: 0 }
      m.set(t.posto, { ...c, si: c.si + (t.fatta ? 1 : 0), su: c.su + 1 })
    }))
    return [...m.values()]
  }
  const C = finito ? centrati() : []
  const esito = (t: Tessera & { si: number; su: number }) => (
    <div key={t.posto} className={t.si === t.su ? 'kc-vo si' : 'kc-vo'}>
      <span className="e"><Ico quale={t.segno} />{t.nome}</span>
      <span><span className="v" style={{ display: 'block' }}>{t.si} <i>su {t.su}</i></span><span className="d">{t.si === 1 ? 'giorno centrato' : 'giorni centrati'}</span></span>
      <span className="bb"><i style={{ width: `${(t.si / t.su) * 100}%` }} /></span>
    </div>
  )
  const colonna = (lato: 'sx' | 'dx') => (finito ? C.filter((t) => t.lato === lato).map(esito) : T.filter((t) => t.lato === lato).map(riquadro))
  const fine = shiftDate(u.dal, u.giorni)

  return (
    <div className="kc">
      <div className="kc-su">
        <b>{finito ? 'Com’è andata' : ieri && quale > 0 ? 'Gli obiettivi di ieri' : presto ? 'I tuoi obiettivi di domani' : 'I tuoi obiettivi di oggi'}</b>
        <small>{finito
          ? fine === oggi ? `${giornoLungo(fine)}, da oggi torni al piano normale` : `finito ${giornoLungo(shiftDate(fine, -1))}`
          : `giorno ${giorni.indexOf(giorno) + 1} di ${u.giorni}, ${giornoLungo(giorno)}, giornata ${gg[0].tipo}${gg[0].certo ? '' : ' prevista'}`}</small>
        {!finito && quale > 0 && <button className="kc-tb kc-ieri" onClick={() => { setIeri(!ieri); setAperto(null) }}>{ieri ? 'Oggi' : 'Ieri'}</button>}
      </div>
      <div className="kc-st">
        <div className="kc-co a">{colonna('sx')}</div>
        <div className="kc-statua"><Statua kg={su ?? 0} /></div>
        <div className="kc-pi" style={{ top: quota(su ?? 0) + 2 }}>{su == null ? 'manca il peso' : su <= RIENTRATO ? 'rientrato' : `+${uno(su)} kg`}</div>
        <div className="kc-co b">{colonna('dx')}</div>
      </div>
      <div className="kc-pa">
        {finito ? <Verdetto u={u} a={a} k={oggiK} usi={usi} />
          : scelta ? (
            <>
              <button className="kc-x" aria-label="Chiudi" onClick={() => setAperto(null)}>✕</button>
              <h2>{scelta.titolo}</h2>
              {scelta.perche && <p>{grassetto(scelta.perche)}</p>}
              {scelta.mano
                ? <div className="kc-az"><button disabled={presto} onClick={() => void segnaVoce(u.id, giorno, scelta.id, !scelta.fatta)}>{scelta.fatta ? 'Togli la spunta' : 'Segna fatto'}</button></div>
                : scelta.conta && <p>{scelta.conta}</p>}
            </>
          ) : <Grafico a={a} adesso={oggiK} fine={daysBetween(a.sera, fine)} />}
      </div>
      <div className="kc-gi">
        {finito ? <button className="primary" style={{ flex: 1, height: 44 }} onClick={() => void chiudiUso(u.id).then(onChiudi)}>Chiudi il kit</button> : (
          <>
            <span className="num" style={{ fontSize: 17 }}>{fatte} <span className="muted">di {T.length} fatti</span></span>
            <span className="bb"><i style={{ width: `${T.length ? (fatte / T.length) * 100 : 0}%` }} /></span>
            <button className="kc-tb" onClick={() => void ferma()}>{u.dal >= oggi ? 'Togli il kit' : 'Ferma il kit'}</button>
          </>
        )}
      </div>
    </div>
  )
}

function Grafico({ a, adesso, fine }: { a: Andamento; adesso: number; fine: number }) {
  const suoi = a.suo.slice(0, adesso + 1), solito = a.solito.slice(0, fine + 1), conSolito = solito.some((v, k) => k > 0 && v != null)
  const max = Math.max(1, ...[...suoi, ...solito].filter((v): v is number => v != null))
  const X = (k: number) => 34 + k * (267 / Math.max(1, fine)), Y = (v: number) => 80 - Math.max(-0.15, v / max) * 52
  const linea = (v: (number | null)[]) => v.map((y, k) => (y == null ? null : `${X(k).toFixed(1)},${Y(y).toFixed(1)}`)).filter(Boolean).join(' ')
  const ultimo = solito.reduce<number>((m, v, k) => (v != null && k > 0 ? k : m), 0)
  return (
    <>
      <h2>{conSolito ? 'Oro: tu. Tratteggio: le altre volte, senza kit' : 'Oro: il tuo peso, mattina per mattina'}</h2>
      <p>{a.base == null ? 'Manca il peso di prima della cena: senza, non si vede quanto hai in più.'
        : a.suo[adesso] == null && adesso > 0 ? 'Stamattina non ti sei pesato: il livello è quello dell’ultima volta.'
          : conSolito ? 'Lo scopo è stare sotto il tratteggio. Tocca un riquadro per il perché.' : 'Il confronto arriva dopo tre cene salate segnate coi tag. Tocca un riquadro per il perché.'}</p>
      <svg viewBox="0 0 340 102" width="100%" style={{ display: 'block', marginTop: 5 }} role="img" aria-label="Peso in più, mattina per mattina">
        <line x1="18" x2="336" y1="80" y2="80" stroke="#2a2824" />
        <polyline points={linea(solito)} fill="none" stroke="#8f8a80" strokeWidth="1.8" strokeDasharray="4 4" />
        <polyline points={linea(suoi)} fill="none" stroke="#d4af37" strokeWidth="2.6" strokeLinejoin="round" />
        {Array.from({ length: fine + 1 }, (_, k) => <text key={k} x={X(k)} y="97" textAnchor="middle" fontSize="11.5" fill={k === adesso ? '#f3f1ec' : '#a39d92'}>{k ? (fine <= 3 ? `${k}ª mattina` : `${k}ª`) : 'prima'}</text>)}
        {suoi.map((v, k) => (v == null ? null : <circle key={k} cx={X(k)} cy={Y(v)} r={k === adesso ? 5 : 3.2} fill="#d4af37" stroke="#141311" strokeWidth="2" />))}
        {ultimo > 0 && <text x={X(ultimo) - 6} y={Math.max(11, Y(solito[ultimo]!) - 27)} textAnchor="middle" fontSize="12.5" fill="#a39d92">senza kit {conSegno(solito[ultimo]!, 2)}</text>}
      </svg>
    </>
  )
}

const VOLTE_PER_DIRLO = 4

function Verdetto({ u, a, k, usi }: { u: KitUso; a: Andamento; k: number; usi: KitUso[] }) {
  const extra = a.suo[k] ?? null, solito = a.solito[k] ?? null, media = controIlSolito(usi, u.kitId)
  const quando = k < MATTINA.length ? `alla ${MATTINA[k]} mattina` : `alla ${k}ª mattina`
  return (
    <>
      <h2>{extra == null ? 'Manca il peso di fine kit' : extra <= RIENTRATO ? `Rientrato: ${conSegno(extra)} kg ${quando}` : `Non ancora rientrato: ${conSegno(extra)} kg ${quando}`}</h2>
      <p>{extra == null ? 'Serve la pesata della mattina dopo l’ultimo giorno, oppure dillo tu.'
        : solito == null ? 'Per il confronto servono almeno tre cene salate senza kit, segnate coi tag.'
          : <>
            Senza kit, a questo punto sei a <b>{conSegno(solito, 2)}</b>.{' '}
            {media && media.volte >= VOLTE_PER_DIRLO
              ? <>Nelle {media.volte} volte col kit sei in media <b>{Math.abs(media.media) < 0.1 ? 'come al solito' : `${uno(media.media)} kg ${media.media < 0 ? 'sotto' : 'sopra'} il solito`}</b>.</>
              : <>{Math.abs(extra - solito) < 0.3 ? 'La differenza è piccola: una' : 'Una'} volta sola non prova che sia merito del kit. <b>Dopo quattro o cinque volte si vede.</b></>}
          </>}</p>
      <div className="kc-sg">
        <span>Ti senti sgonfio?</span>
        {([['si', 'Sì'], ['poco', 'Poco'], ['no', 'No']] as const).map(([x, n]) => <button key={x} className={u.giudizio === x ? 'on' : ''} aria-pressed={u.giudizio === x} onClick={() => void giudicaUso(u.id, u.giudizio === x ? undefined : x)}>{n}</button>)}
      </div>
    </>
  )
}
