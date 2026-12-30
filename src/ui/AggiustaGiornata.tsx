// «Aggiusta la giornata»: il riquadro che compare in Cibo quando segni saltato
// un pasto con righe dentro, e il foglio con l'anteprima. Niente cambia finche'
// non premi Conferma; dopo, «Annulla» rimette tutto com'era.
// Le regole stanno in rs/aggiusta.ts; mockup public/mockup-aggiusta-giornata.html.

import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { createPortal } from 'react-dom'
import { useBloccoScroll, useIndietro } from './useBloccoScroll'
import { calcolaAggiusta, applicaAggiusta, annullaAggiusta, SOGLIA_EXTRA, type Aggiusta, type OpzioniAggiusta, type Tre } from '../rs/aggiusta'
import { todayDiet, listFoods, type DiaryDay } from '../db/diet'
import { pushUndo } from '../util/undo'
import { copione, type ColonnaAggiusta, type Tripla } from './3d/aggiustaCopione'

/** La scena 3D si scarica solo quando serve; se il pezzo non arriva resta l'anteprima di sempre. */
const carica3D = () => import('./3d/Aggiusta3D')
const Aggiusta3D = lazy(() => carica3D().catch(() => ({ default: () => null })))

/** Appena compare il riquadro la scena si scarica gia': quando apri l'anteprima e' pronta. */
function Precarica3D() {
  useEffect(() => { carica3D().catch(() => {}) }, [])
  return null
}

const n0 = (v: number) => Math.round(v)
const testoTre = (t: Tre) => `C ${n0(t.carbs)} · P ${n0(t.protein)} · G ${n0(t.fat)}`
const elenco = (nomi: string[]) => nomi.length <= 1 ? (nomi[0] ?? '') : `${nomi.slice(0, -1).join(', ')} e ${nomi[nomi.length - 1]}`

/** Dove deve arrivare la giornata: vedi OpzioniAggiusta. */
type Traguardo = Pick<OpzioniAggiusta, 'obiettivo' | 'grassiMax'>

/** Il riquadro sopra i pasti. Solo da oggi in avanti: i giorni passati sono gia' andati. */
export function RiquadroAggiusta({ diary, date, obiettivo, grassiMax }: { diary: DiaryDay | undefined; date: string } & Traguardo) {
  const [aperto, setAperto] = useState(false)
  if (!diary || date < todayDiet()) return null
  const a = calcolaAggiusta(diary, { obiettivo, grassiMax })
  if (!a) return null
  const nomi = a.saltati.map((s) => s.nome)
  return (
    <>
      <Precarica3D />
      <div className="card" style={{ marginBottom: 0, padding: '11px 12px', borderColor: '#4a3d14', background: 'linear-gradient(180deg, #221d0e, #17150f)' }}>
        <strong style={{ fontSize: 14.5 }}>{elenco(nomi)} {nomi.length > 1 ? 'saltati' : 'saltato'}</strong>
        <div style={{ fontSize: 12.5, color: '#c9c4b9', marginTop: 3 }}>
          Restano fuori <b className="num" style={{ fontFamily: 'var(--f-numeri)' }}>{testoTre(a.mancano)}</b>. Si possono spostare sui pasti che mancano.
        </div>
        <button className="primary" style={{ width: '100%', marginTop: 9, padding: 10, fontSize: 14 }} onClick={() => setAperto(true)}>
          Aggiusta la giornata
        </button>
      </div>
      {aperto && <FoglioAggiusta diary={diary} date={date} obiettivo={obiettivo} grassiMax={grassiMax} onClose={() => setAperto(false)} />}
    </>
  )
}

const t3 = (t: Tre): Tripla => [t.carbs, t.protein, t.fat]
/** «Pre-workout» → «Pre»: sotto le colonne lo spazio e' poco. */
const breve = (nome: string) => nome.replace(/[\s-]*(workout|allenamento)\b/i, '').trim() || nome

/**
 * L'anteprima fatta vedere (scena 4): una colonna per pasto, nell'ordine della
 * giornata, e i blocchi dei pasti saltati che volano dove li mette la proposta.
 */
function ScenaAggiusta({ a, extra, diary, totale }: { a: Aggiusta; extra: Aggiusta['extra']; diary: DiaryDay; totale: Tre }) {
  const [fase, setFase] = useState(0)
  const [rivedi, setRivedi] = useState(0)
  const colonne = useMemo(() => {
    const ordine = new Map(diary.meals.map((m, i) => [m.meal.id, i]))
    const c: { k: number; c: ColonnaAggiusta }[] = [
      ...a.saltati.map((s) => ({ k: ordine.get(s.mealId) ?? 0, c: { nome: breve(s.nome), tipo: 'saltato' as const, prima: [s.fuori.carbs, s.fuori.protein, s.fuori.fat] as Tripla, dopo: [0, 0, 0] as Tripla } })),
      ...a.pasti.map((p) => ({ k: ordine.get(p.mealId) ?? 0, c: { nome: breve(p.nome), tipo: p.fermo ? 'fermo' as const : 'pasto' as const, prima: t3(p.prima), dopo: t3(p.dopo) } })),
    ]
    const out = c.sort((x, y) => x.k - y.k).map((x) => x.c)
    extra?.pasti.forEach((p, i, tutti) => out.push({ nome: tutti.length > 1 ? `In più ${i + 1}` : 'In più', tipo: 'extra', prima: [0, 0, 0], dopo: t3(p.macros) }))
    return out
  }, [a, extra, diary])
  const cop = useMemo(() => copione(colonne, t3(a.piano), t3(totale)), [colonne, a.piano, totale])
  const f = cop.fasi[Math.min(fase, cop.fasi.length - 1)]
  const quadratino = (c: string, l: string) => <span><b style={{ color: c }}>■</b> {l}</span>

  return (
    <div style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 13, overflow: 'hidden', flex: 'none' }}>
      <div style={{ position: 'relative' }}>
        <Suspense fallback={<div style={{ height: 230 }} />}>
          <Aggiusta3D colonne={colonne} voli={cop.voli} fasi={cop.fasi} fine={cop.fine} altezza={230} rivedi={rivedi} onFase={setFase} />
        </Suspense>
        <button className="chip" onClick={() => setRivedi((r) => r + 1)}
          style={{ position: 'absolute', top: 8, right: 8, padding: '4px 10px', fontSize: 12 }}>↺ Rivedi</button>
      </div>
      <div className="row" style={{ gap: 10, fontSize: 11.5, color: 'var(--muted)', padding: '0 11px' }}>
        {quadratino('var(--carb)', 'Carbo')}{quadratino('var(--prot)', 'Proteine')}{quadratino('var(--fat)', 'Grassi')}
        <span style={{ marginLeft: 'auto' }}>altezza = grammi</span>
      </div>
      <div style={{ fontSize: 12.5, lineHeight: 1.45, padding: '6px 11px 9px', minHeight: 44 }}>
        <b>{f.grassetto}</b>{f.resto}
      </div>
    </div>
  )
}

function FoglioAggiusta({ diary, date, obiettivo, grassiMax, onClose }: { diary: DiaryDay; date: string; onClose: () => void } & Traguardo) {
  useBloccoScroll()
  useIndietro(onClose)
  const [conExtra, setConExtra] = useState(true)
  const [lavoro, setLavoro] = useState(false)
  // Il grasso del pasto in piu': di base il burro di mandorle o di arachidi; «cambia» apre la scelta.
  const [grassoId, setGrassoId] = useState<string | null>(null)
  const [scegli, setScegli] = useState(false)
  const [grassoPreId, setGrassoPreId] = useState<string | null>(null)
  // La libreria serve a trovare isolate e burro anche se oggi non sono nel diario.
  const libreria = useLiveQuery(listFoods, [])
  // Due conti: col pasto in piu' (i grassi si dividono anche su di lui) e senza.
  const conE = calcolaAggiusta(diary, { conExtra: true, libreria, grassoId, grassoPreId, obiettivo, grassiMax })
  const senza = calcolaAggiusta(diary, { conExtra: false, libreria, grassoPreId, obiettivo, grassiMax })
  const a = conExtra ? conE : senza
  if (!a || !conE || !senza) return null
  const ex = conE.extra
  const nomi = a.saltati.map((s) => s.nome)
  const totale = a.dopoConExtra
  const fuori = { carbs: senza.piano.carbs - senza.dopo.carbs, protein: senza.piano.protein - senza.dopo.protein, fat: senza.piano.fat - senza.dopo.fat }

  // Quello che non ci sta da nessuna parte: si dice, non si lascia da indovinare
  // dalla tabella. I grassi che aspettano la scelta dell'alimento li chiede gia' il riquadro.
  const nonCiSta = conExtra ? (['carbs', 'protein', 'fat'] as const)
    .map((k) => ({ k, g: a.piano[k] - totale[k] - (k === 'fat' ? ex?.grassiDaScegliere ?? 0 : 0) }))
    .filter((x) => x.g >= SOGLIA_EXTRA[x.k])
    .map((x) => `${{ carbs: 'C', protein: 'P', fat: 'G' }[x.k]} ${n0(x.g)}`) : []

  // I pasti fermi uno dopo l'altro si mostrano in una riga sola, come nel mockup.
  const blocchi: ({ tipo: 'fermi'; nomi: string[]; gia: boolean } | { tipo: 'pasto'; i: number })[] = []
  a.pasti.forEach((p, i) => {
    const cambia = p.righe.some((r) => r.gDopo !== r.gPrima)
    if (!p.fermo && cambia) { blocchi.push({ tipo: 'pasto', i }); return }
    const gia = p.fermo && p.ruolo !== 'intra'
    const ult = blocchi[blocchi.length - 1]
    if (ult && ult.tipo === 'fermi' && ult.gia === gia) ult.nomi.push(p.nome)
    else blocchi.push({ tipo: 'fermi', nomi: [p.nome], gia })
  })

  const conferma = async () => {
    if (lavoro) return
    setLavoro(true)
    try {
      const x = await applicaAggiusta(date, a, conExtra)
      pushUndo('Giornata aggiustata', () => annullaAggiusta(x), 30000)
      onClose()
    } finally { setLavoro(false) }
  }

  const g = (v: number) => <span style={{ fontFamily: 'var(--f-numeri)', fontSize: 14 }}>{v} g</span>
  const scatola = { background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 13, padding: '8px 11px' } as const
  const tratteggio = { border: '1px dashed var(--line)', borderRadius: 13, padding: '7px 11px' } as const
  const perche = { fontSize: 11.5, color: 'var(--muted)', marginTop: 4, fontStyle: 'italic' } as const

  return createPortal(
    <div onClick={onClose}
      style={{ position: 'fixed', left: 0, right: 0, top: 'var(--vvtop, 0px)', height: 'var(--vvh, 100dvh)', zIndex: 1200, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(520px, 100%)', maxHeight: 'calc(100% - 34px)', display: 'flex', flexDirection: 'column',
          background: 'var(--surface)', borderTop: '1px solid var(--line)', borderRadius: '22px 22px 0 0', boxShadow: '0 -18px 40px #000a',
        }}>
        <div style={{ width: 40, height: 4, borderRadius: 9, background: '#3a3730', margin: '8px auto 4px', flex: 'none' }} />
        <div style={{ padding: '4px 16px 8px', flex: 'none' }}>
          <div className="eyebrow">Anteprima · niente è ancora cambiato</div>
          <div style={{ fontFamily: 'var(--f-titoli)', fontSize: 20, fontWeight: 700, margin: '2px 0 3px' }}>
            {a.saltati.length > 1 ? `La giornata senza ${elenco(nomi)}` : `La giornata senza ${nomi[0]}`}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            {testoTre(a.mancano)} da spostare sui pasti che restano. Le righe di {elenco(nomi)} escono dal diario.
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 16px 8px', display: 'flex', flexDirection: 'column', gap: 7 }}>
          <ScenaAggiusta a={a} extra={conExtra ? ex : null} diary={diary} totale={totale} />

          <div style={{ ...tratteggio, opacity: .55 }} className="row spread">
            <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{elenco(nomi)}</span>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{a.saltati.length > 1 ? 'saltati' : 'saltato'}</span>
          </div>

          {blocchi.map((b, k) => {
            if (b.tipo === 'fermi') return (
              <div key={k} style={tratteggio} className="row spread">
                <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{b.nomi.join(' · ')}</span>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>{b.gia ? 'già mangiato' : 'come da piano'}</span>
              </div>
            )
            const p = a.pasti[b.i]
            const su = (k2: keyof Tre) => n0(p.dopo[k2]) !== n0(p.prima[k2])
            const m = (k2: keyof Tre, l: string) => <>{l} {su(k2) ? <b style={{ color: 'var(--gold)', fontWeight: 600 }}>{n0(p.dopo[k2])}</b> : n0(p.dopo[k2])}</>
            const grassoNelPre = p.righe.find((r) => r.aggiunta && r.gDopo > 0)
            const nota = grassoNelPre ? `${n0(grassoNelPre.gDopo)} g di ${grassoNelPre.nome.toLowerCase()}: il pasto resta a ${n0(p.dopo.fat)} g di grassi. Negli altri pasti non ci stavano.`
              : p.ruolo === 'pre' ? (p.dopo.fat >= 5 ? 'Carbo veloci e proteine in polvere: i grassi restano quelli che ci sono già.' : 'Solo carbo veloci e proteine in polvere: niente grassi né fibre prima di allenarti.')
              : p.ruolo === 'post' && su('carbs') ? 'Carbo in più prima nel peri-workout, la parte grossa qui: dopo l\'allenamento se ne gestiscono di più.'
                + (p.dopo.fat - p.prima.fat >= 2 ? ' Anche un po\' di grassi, che negli altri pasti non ci stavano.' : '')
              : null
            return (
              <div key={k} style={scatola}>
                <div className="row spread" style={{ alignItems: 'baseline' }}>
                  <strong style={{ fontSize: 13.5 }}>{p.nome}</strong>
                  <span style={{ fontFamily: 'var(--f-numeri)', fontSize: 13, color: 'var(--muted)' }}>{m('carbs', 'C')} · {m('protein', 'P')} · {m('fat', 'G')}</span>
                </div>
                <div style={{ display: 'grid', gap: 2, marginTop: 5 }}>
                  {p.righe.filter((r) => !/^sale(\s|$)/i.test(r.nome.trim())).map((r) => {
                    const cambia = r.gDopo !== r.gPrima
                    // Il grasso del Pre: un tocco lo scambia fra burro di mandorle e mandorle.
                    const altro = r.aggiunta && r.gDopo > 0 ? a.grassoPre?.opzioni.find((o) => o.id !== r.foodId) : undefined
                    return (
                      <div key={r.logId || r.foodId} className="row spread" style={{ fontSize: 12.5, gap: 8, color: cambia ? 'var(--text)' : '#c9c4b9' }}>
                        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {r.nome}
                          {altro && (
                            <button onClick={() => setGrassoPreId(altro.id)}
                              style={{ marginLeft: 8, background: 'none', border: 0, padding: 0, color: 'var(--gold)', fontSize: 12, textDecoration: 'underline' }}>
                              usa {altro.nome.toLowerCase()}
                            </button>
                          )}
                        </span>
                        <span style={{ color: cambia ? 'var(--gold)' : 'var(--muted)', flex: 'none' }}>
                          {cambia && r.gPrima > 0 && <s style={{ color: 'var(--faint)', marginRight: 4, fontFamily: 'var(--f-numeri)', fontSize: 14 }}>{r.gPrima}</s>}
                          {g(r.gDopo)}
                        </span>
                      </div>
                    )
                  })}
                </div>
                {nota && <div style={perche}>{nota}</div>}
              </div>
            )
          })}

          {ex && (
            <div style={{ ...scatola, borderColor: conExtra ? '#4a3d14' : 'var(--line)', background: conExtra ? '#1d1a10' : 'transparent', display: 'grid', gap: 8 }}>
              {(ex.pasti.length ? ex.pasti : [null]).map((px, k) => (
                <div key={k}>
                  <div className="row spread" style={{ alignItems: 'baseline' }}>
                    <strong style={{ fontSize: 13.5, color: conExtra ? undefined : 'var(--muted)' }}>
                      Pasto in più · {px?.quando === 'pomeriggio' ? 'pomeriggio' : 'prima di dormire'}
                    </strong>
                    {px && <span style={{ fontFamily: 'var(--f-numeri)', fontSize: 13, color: 'var(--muted)' }}>{testoTre(px.macros)}</span>}
                  </div>
                  {conExtra && px && (
                    <div style={{ display: 'grid', gap: 2, marginTop: 5 }}>
                      {px.righe.map((r) => {
                        const ilGrasso = r.foodId === conE.grassoId
                        return (
                          <div key={r.foodId} className="row spread" style={{ fontSize: 12.5, gap: 8 }}>
                            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.nome}
                              {ilGrasso && k === 0 && conE.opzioniGrasso.length > 1 && (
                                <button onClick={() => setScegli((v) => !v)}
                                  style={{ marginLeft: 8, background: 'none', border: 0, padding: 0, color: 'var(--gold)', fontSize: 12, textDecoration: 'underline' }}>
                                  cambia
                                </button>
                              )}
                            </span>
                            <span style={{ color: 'var(--gold)', flex: 'none' }}>{g(r.g)}</span>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))}
              {conExtra && ex.grassiDaScegliere != null && (
                <div style={{ fontSize: 12.5, color: 'var(--text)' }}>
                  Ci sono <b style={{ color: 'var(--gold)' }}>{ex.grassiDaScegliere} g di grassi</b> da mettere qui: quale alimento vuoi usare?
                </div>
              )}
              {conExtra && (scegli || ex.grassiDaScegliere != null) && (
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {conE.opzioniGrasso.map((o) => (
                    <button key={o.id} className="chip" onClick={() => { setGrassoId(o.id); setScegli(false) }}
                      style={o.id === conE.grassoId ? { borderColor: 'var(--gold)', color: 'var(--gold)' } : undefined}>
                      {o.nome}
                    </button>
                  ))}
                  {!conE.opzioniGrasso.length && <span className="muted" style={{ fontSize: 12 }}>Nessun alimento grasso nella libreria.</span>}
                </div>
              )}
              <button className="row spread" onClick={() => setConExtra((v) => !v)} aria-pressed={conExtra}
                style={{ width: '100%', background: 'none', border: 0, padding: 0, fontSize: 12.5 }}>
                <span style={{ color: 'var(--muted)', textAlign: 'left' }}>
                  {`Senza: restano fuori ${Math.max(0, n0(fuori.carbs)) >= 5 ? `C ${n0(fuori.carbs)} · ` : ''}P ${Math.max(0, n0(fuori.protein))} · G ${Math.max(0, n0(fuori.fat))}`}
                </span>
                <span style={{ width: 36, height: 20, borderRadius: 20, flex: 'none', position: 'relative', background: conExtra ? 'var(--gold)' : 'var(--surface-3)' }}>
                  <span style={{ position: 'absolute', top: 2, [conExtra ? 'right' : 'left']: 2, width: 16, height: 16, borderRadius: '50%', background: conExtra ? '#17140a' : 'var(--muted)' }} />
                </span>
              </button>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1fr 1fr', gap: '3px 10px', alignItems: 'baseline', padding: '8px 11px', borderRadius: 13, border: '1px solid var(--line)' }}>
            {(['', 'C', 'P', 'G'] as const).map((t) => <span key={t} className="eyebrow" style={{ textAlign: t ? 'right' : undefined }}>{t}</span>)}
            <span className="eyebrow">Giornata</span>
            {(['carbs', 'protein', 'fat'] as const).map((k2) => <span key={k2} style={{ fontFamily: 'var(--f-numeri)', fontSize: 15, textAlign: 'right' }}>{n0(totale[k2])}</span>)}
            <span className="eyebrow">{a.daObiettivo ? 'Obiettivo' : 'Piano'}</span>
            {(['carbs', 'protein', 'fat'] as const).map((k2) => <span key={k2} style={{ fontFamily: 'var(--f-numeri)', fontSize: 15, textAlign: 'right', color: 'var(--muted)' }}>{n0(a.piano[k2])}</span>)}
            {a.grassiFissi && (
              <span style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--line)', marginTop: 3, paddingTop: 6, fontSize: 12.5, color: 'var(--text)' }}>
                Senza {elenco(a.saltati.length > 1 ? nomi : ['due pasti'])} i grassi si fermano a <b style={{ color: 'var(--gold)' }}>{n0(a.grassiFissi.a)}</b>, come nella ON: gli altri {n0(a.grassiFissi.da - a.grassiFissi.a)} g diventano {n0(a.grassiFissi.carbo)} g di carbo.
              </span>
            )}
            {nonCiSta.length > 0 && (
              <span style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--line)', marginTop: 3, paddingTop: 6, fontSize: 12.5, color: 'var(--text)' }}>
                Restano fuori <b style={{ color: 'var(--gold)' }}>{nonCiSta.join(' · ')}</b>: nei pasti che restano non ci stanno.
              </span>
            )}
          </div>
        </div>

        <div style={{ padding: '8px 16px calc(14px + var(--sicuro-basso))', borderTop: '1px solid var(--line)', display: 'grid', gridTemplateColumns: '1fr 1.6fr', gap: 8, flex: 'none' }}>
          <button className="ghost" style={{ padding: 10, fontSize: 14 }} onClick={onClose}>Annulla</button>
          <button className="primary" style={{ padding: 10, fontSize: 14 }} disabled={lavoro} onClick={conferma}>Conferma</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
