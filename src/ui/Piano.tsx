// Il piano: chi lo comanda, cosa c'e' in uso e cosa arriva dal Cockpit.
//
// La stessa pagina con RS e con EP: macro delle quattro giornate, schede del
// ciclo, storia. Un piano nuovo si vede qui prima di applicarlo, riga per riga,
// e parte solo col tuo tocco.

import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { LOCAL_USER_ID } from '../db/seed'
import { getUser } from '../db/repo'
import { fmtData } from '../util/format'
import { todayLocal } from '../util/date'
import { targetsAl } from '../db/targetStorico'
import { fonteDi, schedaInPiano, pezziScheda, comeTitolo, giornataMia, siVede, type Fonte } from '../rs/fonte'
import { NOME_CARDIO, migliaia } from '../rs/passiEquivalenti'
import { programmaTutto } from '../util/promemoria'
import {
  pianoArrivato, daApplicare, anteprimaPiano, applicaPianoArrivato, leggiPiano, EVENTO_PIANO, type PianoArrivato, type CambioScheda,
} from '../rs/pianoEp'
import type { CambioPasto } from '../rs/pastiPiano'
import { cicloValido, GIORNI } from '../rs/ciclo'
import type { GiornataPianoRs, MovimentoPiano } from '../db/schema'
import { Nome, SegnoEp } from './SegnoPiano'

const APRI = 'rs-apri-piano'
/** Chi arriva da Oggi vuole il piano, non la giornata. */
export function apriSezionePiano() { try { sessionStorage.setItem(APRI, '1') } catch { /* pazienza */ } }
export function vuoleSezionePiano(): boolean {
  try { const v = sessionStorage.getItem(APRI) === '1'; sessionStorage.removeItem(APRI); return v } catch { return false }
}

const NOME: Record<Fonte, string> = { RS: 'RS · coach', EP: 'EP · mio' }
const macro = (t: GiornataPianoRs['targets']) => `C: ${t.carbs}, P: ${t.protein}, G: ${t.fat}`
const litri = (n: number) => String(n).replace('.', ',')
const testoCardio = (c: MovimentoPiano['cardio'] | null) => (c ? `${c.volte} ${c.volte === 1 ? 'volta' : 'volte'} a settimana, ${c.minuti}′ di ${NOME_CARDIO[c.tipo]}` : 'nessuno')
const inOrdine = (t: { name: string }[]) => [...t].sort((a, b) => a.name.localeCompare(b.name, 'it', { numeric: true }))

function useArrivato(): PianoArrivato | null {
  const [p, setP] = useState(pianoArrivato)
  useEffect(() => {
    const f = () => setP(pianoArrivato())
    window.addEventListener(EVENTO_PIANO, f)
    return () => window.removeEventListener(EVENTO_PIANO, f)
  }, [])
  return p
}

/** In Oggi: una riga, solo quando il piano nuovo si puo' applicare davvero. */
export function PianoPronto({ onApri }: { onApri: () => void }) {
  const user = useLiveQuery(getUser, [])
  const arrivato = useArrivato()
  const p = user ? daApplicare(user, arrivato) : null
  if (!p || todayLocal() < p.dal) return null
  return (
    <div className="card" style={{ margin: 0, padding: '7px 8px 7px 12px', display: 'flex', alignItems: 'center', gap: 9 }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 1.35 }}>
        <span style={{ fontWeight: 600 }}>{p.fonte === 'EP' ? 'Piano EP pronto' : 'Il piano torna a RS'}</span>
        <span className="muted"> · dal Cockpit, lo applichi tu</span>
      </div>
      <button className="chip on" style={{ padding: '4px 10px', flex: 'none' }} onClick={onApri}>Guarda</button>
    </div>
  )
}

export function SezionePiano() {
  const user = useLiveQuery(getUser, [])
  const arrivato = useArrivato()
  const [giro, setGiro] = useState<string | null>(null)
  useEffect(() => { void leggiPiano(true) }, [])
  const dati = useLiveQuery(async () => ({
    tipi: (await db.dayTypes.where('userId').equals(LOCAL_USER_ID).toArray()).filter((d) => d.key.startsWith('rs_') && siVede(d)),
    schede: inOrdine((await db.templates.where('userId').equals(LOCAL_USER_ID).toArray()).filter(schedaInPiano)) as { id: string; name: string; items: unknown[] }[],
  }), [])
  if (!user || !dati) return null

  const fonte = fonteDi(user), f = user.pianoFonte, nuovo = daApplicare(user, arrivato), oggi = todayLocal()
  const ordine = ['rs_low_on', 'rs_low_off', 'rs_high_on', 'rs_high_off']
  const tipi = [...dati.tipi].sort((a, b) => ordine.indexOf(a.key) - ordine.indexOf(b.key))
  const ciclo = cicloValido(user.rsCiclo)

  return (
    <div className="col" style={{ gap: 8 }}>
      {nuovo && <Arrivo key={nuovo.n} piano={nuovo} />}

      <div className="card" style={{ marginBottom: 0 }}>
        <div className="row spread" style={{ alignItems: 'baseline' }}>
          <label className="fl" style={{ margin: 0 }}>Chi comanda</label>
          <strong style={{ color: 'var(--rs)' }}>{NOME[fonte]}</strong>
        </div>
        <p className="muted small" style={{ margin: '4px 0 0' }}>
          {f
            ? `Applicato il ${fmtData(f.dal)}${f.ciclo ? ` · ciclo «${f.ciclo}»` : ''}${f.giorni && fonte === 'EP' ? ` · ${f.giorni} giorni a giro` : ''}.`
            : 'Il piano è del coach.'} L'interruttore RS | EP sta nel Cockpit.
        </p>
      </div>

      <div className="card" style={{ marginBottom: 0 }}>
        <label className="fl">Dieta</label>
        {tipi.map((t) => {
          const m = targetsAl(t, oggi)
          return (
            <div key={t.id} className="row spread" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)', alignItems: 'baseline' }}>
              <span style={{ fontSize: 13.5 }}><Nome testo={t.name} /></span>
              <span className="small" style={{ fontVariantNumeric: 'tabular-nums' }}><strong>{Math.round(m.kcal)}</strong> <span className="muted">kcal · {macro(m)}</span></span>
            </div>
          )
        })}
        <Ciclizzazione ciclo={ciclo} ep={fonte === 'EP'} />
      </div>

      {fonte === 'EP' && f?.movimento && (
        <div className="card" style={{ marginBottom: 0 }}>
          <label className="fl">Movimento</label>
          <Riga nome="Passi al giorno" valore={migliaia(f.movimento.passi)} />
          <Riga nome="Cardio" valore={testoCardio(f.movimento.cardio)} />
        </div>
      )}

      <div className="card" style={{ marginBottom: 0 }}>
        <label className="fl">Schede</label>
        {dati.schede.length === 0 && <p className="muted small" style={{ margin: 0 }}>Nessuna scheda nel piano.</p>}
        {dati.schede.map((t) => {
          const p = pezziScheda(t.name)
          return (
            <div key={t.id} className="row spread" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <span style={{ fontSize: 13.5 }}><strong style={{ color: 'var(--rs)' }}><SegnoEp />{p?.codice}</strong> {comeTitolo(p?.nome ?? t.name)}</span>
              <span className="muted small">{t.items.length} esercizi</span>
            </div>
          )
        })}
      </div>

      {!!f?.storia.length && (
        <div className="card" style={{ marginBottom: 0 }}>
          <label className="fl">Storia</label>
          {[...f.storia].reverse().map((s) => (
            <div key={s.n} style={{ padding: '6px 0', borderBottom: '1px solid var(--line)', fontSize: 13 }}>
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(s.dal)}</span> · <strong>{NOME[s.fonte]}</strong>
              {(s.ciclo || s.nota) && <span className="muted"> · {[s.ciclo, s.nota].filter(Boolean).join(' · ')}</span>}
            </div>
          ))}
          <p className="muted small" style={{ margin: '6px 0 0' }}>Prima: RS · coach.</p>
        </div>
      )}

      <button className="chip" style={{ alignSelf: 'center' }} onClick={async () => {
        setGiro('Chiedo al Cockpit…')
        const e = await leggiPiano(true)
        setGiro(e === 'nuovo' ? 'È arrivato un piano nuovo.' : e === 'uguale' || e === 'niente' ? 'Niente di nuovo dal Cockpit.' : e === 'scollegato' ? 'Serve il collegamento a WHOOP (Profilo).' : 'Non riesco a leggere: riprova più tardi.')
      }}>↻ Controlla se c'è un piano nuovo</button>
      {giro && <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>{giro}</p>}
    </div>
  )
}

const Riga = ({ nome, valore }: { nome: string; valore: string }) => (
  <div className="row spread" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)', alignItems: 'baseline' }}>
    <span style={{ fontSize: 13.5 }}>{nome}</span>
    <strong className="small" style={{ fontVariantNumeric: 'tabular-nums' }}>{valore}</strong>
  </div>
)

/** I giorni alti della settimana. Con EP gli altri sono ON o OFF: lo decide la seduta. */
function Ciclizzazione({ ciclo, ep }: { ciclo: string; ep: boolean }) {
  return (
    <div className="row" style={{ gap: 4, marginTop: 8 }}>
      {ciclo.split('').map((c, i) => (
        <span key={i} style={{ flex: 1, textAlign: 'center', fontSize: 10, color: 'var(--muted)' }}>
          {GIORNI[i].slice(0, 3)}
          <b style={{ display: 'block', fontSize: ep && c !== 'H' ? 10 : 11.5, lineHeight: '17px', fontWeight: ep && c !== 'H' ? 400 : 700, color: c === 'H' ? 'var(--rs)' : 'var(--text)' }}>{c === 'H' ? 'HIGH' : ep ? 'ON/OFF' : 'LOW'}</b>
        </span>
      ))}
    </div>
  )
}

const STATO: Record<CambioScheda['stato'], string> = { nuova: 'nuova', cambia: 'cambia', uguale: 'uguale', esce: 'va fra le conservate' }

/** Il piano nuovo, prima di applicarlo: cosa cambia e cosa no. */
function Arrivo({ piano }: { piano: PianoArrivato }) {
  const a = useLiveQuery(() => anteprimaPiano(piano), [piano.n, piano.at])
  const [errore, setErrore] = useState<string | null>(null)
  const [occupato, setOccupato] = useState(false)
  if (!a) return null
  // Passando a EP le giornate si chiamano ON, OFF e HIGH; quella di riposo e' uguale e non si ripete.
  const ep = piano.fonte === 'EP', dieta = ep ? a.dieta.filter((g) => g.nome !== '🦠 HIGH OFF') : a.dieta
  const applica = async () => {
    setOccupato(true); setErrore(null)
    try { await applicaPianoArrivato(piano); void programmaTutto() } catch (e) { setErrore(`Non applicato, è rimasto tutto com'era: ${(e as Error).message}`) } finally { setOccupato(false) }
  }
  return (
    <div className="card" style={{ marginBottom: 0, borderColor: 'var(--gold)' }}>
      <h2 style={{ fontSize: 19, margin: 0 }}>{piano.fonte === 'EP' ? 'Piano EP dal Cockpit' : 'Il piano torna a RS'}</h2>
      <p className="muted small" style={{ margin: '3px 0 8px' }}>
        Vale dal {fmtData(piano.dal)}{piano.nota ? ` · ${piano.nota}` : ''}
        {piano.fonte === 'RS' ? '. Tornano dieta e schede com\'erano quando sei passato a EP.' : ''}
      </p>

      <label className="fl">Dieta</label>
      {dieta.length === 0
        ? <p className="small" style={{ margin: 0 }}>Uguale a quella di adesso.</p>
        : dieta.map((g) => (
          <div key={g.nome} className="small" style={{ padding: '4px 0', fontVariantNumeric: 'tabular-nums' }}>
            <strong>{(ep ? giornataMia(g.nome) : g.nome).replace('🦠 ', '')}</strong> {Math.round(g.prima.kcal)} → <strong>{Math.round(g.dopo.kcal)}</strong> kcal
            <span className="muted" style={{ display: 'block' }}>{macro(g.prima)} → {macro(g.dopo)}</span>
          </div>
        ))}
      {a.pasti.length > 0 && (
        <>
          <label className="fl" style={{ marginTop: 12 }}>Pasti delle giornate tipo</label>
          {[...new Set(a.pasti.map((x) => x.giornata))].map((g) => <RigaPasti key={g} nome={(ep ? giornataMia(g) : g).replace('🦠 ', '')} pasti={a.pasti.filter((x) => x.giornata === g)} />)}
          {a.alimentiNuovi.length > 0 && <p className="muted small" style={{ margin: '6px 0 0' }}>Alimenti nuovi: {a.alimentiNuovi.join(', ')}.</p>}
        </>
      )}
      {(a.doppioni.uniti.length > 0 || a.doppioni.tornano.length > 0) && (
        <>
          <label className="fl" style={{ marginTop: 12 }}>Alimenti doppi</label>
          {a.doppioni.uniti.map((x) => (
            <p key={x.resta} className="small" style={{ margin: '4px 0', lineHeight: 1.4 }}>
              <strong>{x.resta}</strong>{x.stato === 'uguale' ? ': una scheda sola' : x.stato === 'corretto' ? ': valori corretti' : ` al posto di ${x.via.join(', ')}`}
            </p>
          ))}
          {a.doppioni.tornano.length > 0 && <p className="small" style={{ margin: '4px 0' }}>Tornano in elenco: {a.doppioni.tornano.join(', ')}</p>}
          {a.doppioni.uniti.length > 0 && <p className="muted small" style={{ margin: '6px 0 0' }}>I doppi spariscono da elenco e ricerca. I giorni già scritti restano com'erano.</p>}
        </>
      )}
      {a.acquaSale.length > 0 && (
        <>
          <label className="fl" style={{ marginTop: 12 }}>Acqua e sale</label>
          {a.acquaSale.map((g) => (
            <p key={g.nome} className="small" style={{ margin: '4px 0', fontVariantNumeric: 'tabular-nums' }}>
              <strong>{giornataMia(g.nome).replace('🦠 ', '')}</strong> {litri(g.prima.acqua)} → <strong>{litri(g.dopo.acqua)} L</strong>, sale {g.prima.sale == null ? '—' : litri(g.prima.sale)} → <strong>{litri(g.dopo.sale)} g</strong>
            </p>
          ))}
        </>
      )}
      {a.ciclo && (
        <>
          <p className="small" style={{ margin: '6px 0 0' }}>Giorni HIGH: cambiano.</p>
          <Ciclizzazione ciclo={a.ciclo.dopo} ep={ep} />
        </>
      )}

      {(a.passi || a.cardio) && (
        <>
          <label className="fl" style={{ marginTop: 12 }}>Movimento</label>
          {a.passi && <p className="small" style={{ margin: '4px 0', fontVariantNumeric: 'tabular-nums' }}><strong>Passi al giorno</strong> {migliaia(a.passi.prima)} → <strong>{migliaia(a.passi.dopo)}</strong></p>}
          {a.cardio && <p className="small" style={{ margin: '4px 0' }}><strong>Cardio</strong> {testoCardio(a.cardio)}</p>}
        </>
      )}

      <label className="fl" style={{ marginTop: 12 }}>Schede{a.giro ? ` · ${a.giro.nome}, ${a.giro.giorni} giorni a giro` : ''}</label>
      {a.schede.map((s) => <RigaScheda key={s.stato + s.codice} s={s} />)}
      {a.noteFasi.length > 0 && <p className="small" style={{ margin: '8px 0 0', lineHeight: 1.5 }}><strong>Note delle fasi</strong>{a.noteFasi.map((x) => <span key={x} className="muted" style={{ display: 'block' }}>{x}</span>)}</p>}

      <p className="muted small" style={{ margin: '10px 0' }}>
        Diario e sedute già fatte non si toccano{a.pasti.length > 0 ? ': i pasti nuovi valgono dalle giornate che riempi da adesso.' : ', i pasti nemmeno.'}
        {piano.fonte === 'EP' ? ' Giornate tipo e obiettivi di RS restano in Cibo, con scritto «RS».' : ''}
      </p>
      <button className="primary" style={{ width: '100%' }} disabled={!a.pronto || occupato} onClick={() => void applica()}>
        {occupato ? 'Applico…' : a.pronto ? 'Applica' : `Si applica dal ${fmtData(piano.dal)}`}
      </button>
      {errore && <p className="small" style={{ margin: '8px 0 0', color: '#ff8a7f' }}>{errore}</p>}
    </div>
  )
}

const STATO_PASTO: Record<CambioPasto['stato'], string> = { nuovo: 'nuovo', cambia: 'cambia', esce: 'non c\'è più' }

/** Una giornata tipo che cambia: si apre e dice cosa, pasto per pasto. */
function RigaPasti({ nome, pasti }: { nome: string; pasti: CambioPasto[] }) {
  const [aperta, setAperta] = useState(false)
  return (
    <div style={{ borderBottom: '1px solid var(--line)' }}>
      <button aria-expanded={aperta} onClick={() => setAperta(!aperta)}
        style={{ background: 'none', border: 0, borderRadius: 0, padding: '7px 0', width: '100%', display: 'flex', gap: 8, alignItems: 'baseline', textAlign: 'left', color: 'var(--text)', fontSize: 13.5 }}>
        <strong style={{ color: 'var(--gold)' }}>{nome}</strong>
        <span className="small" style={{ flex: 1, minWidth: 0 }}>{pasti.map((x) => x.pasto).join(', ')}</span>
        <span className="small">{aperta ? '▴' : '▾'}</span>
      </button>
      {aperta && (
        <div className="muted small" style={{ paddingBottom: 8, lineHeight: 1.5 }}>
          {pasti.map((x) => <div key={x.pasto} style={{ marginTop: 3 }}><strong style={{ color: 'var(--text)' }}>{x.pasto}</strong>{x.stato === 'cambia' ? '' : ` · ${STATO_PASTO[x.stato]}`}{x.dettagli.map((d, i) => <div key={i}>{d}</div>)}</div>)}
        </div>
      )}
    </div>
  )
}

function RigaScheda({ s }: { s: CambioScheda }) {
  const [aperta, setAperta] = useState(false)
  const apribile = s.dettagli.length > 0
  return (
    <div style={{ borderBottom: '1px solid var(--line)' }}>
      <button disabled={!apribile} aria-expanded={apribile ? aperta : undefined} onClick={() => setAperta(!aperta)}
        style={{ background: 'none', border: 0, borderRadius: 0, padding: '7px 0', width: '100%', display: 'flex', gap: 8, alignItems: 'baseline', textAlign: 'left', color: 'var(--text)', opacity: 1, fontSize: 13.5 }}>
        <strong style={{ color: 'var(--gold)' }}>{s.codice}</strong>
        <span style={{ flex: 1, minWidth: 0 }}>{comeTitolo(s.nome)}</span>
        <span className={s.stato === 'uguale' ? 'muted small' : 'small'}>{STATO[s.stato]}{apribile ? (aperta ? ' ▴' : ' ▾') : ''}</span>
      </button>
      {aperta && <div className="muted small" style={{ paddingBottom: 8, lineHeight: 1.5 }}>{s.dettagli.map((d, i) => <div key={i}>{d}</div>)}</div>}
    </div>
  )
}

