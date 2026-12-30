// La giornata del coach, correggibile prima di applicarla.
//
// Prima si poteva solo applicare a scatola chiusa e poi sistemare in Cibo: gli
// stessi tre cambi di alimento, ogni singolo giorno. Qui la giornata si apre,
// si vede riga per riga coi macro, si corregge una volta sola — e da lì in poi
// «Applica» porta in Cibo la TUA versione.
//
// Quello che ha prescritto il coach non si perde: resta sotto ogni riga
// (rsOriginale) ed è quello che l'RS continua a confrontare con quello che
// mangi davvero. Se sostituissimo anche quello, il report direbbe che hai
// seguito il piano alla lettera qualunque cosa tu abbia messo nel piatto.

import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { createPortal } from 'react-dom'
import { getDayTemplate, updateDayTemplateMeals, listFoods, macrosFor, listDayTypes, sincronizzaObiettivo, pastoComeItems } from '../db/diet'
import { pastoCopiato } from '../util/appuntiPasto'
import { computeRecipe, macrosForAmount, type RecipeAmount } from '../db/recipes'
import { FoodChooser } from './FoodChooser'
import { pianoDi, giornataDelPiano, rigaDelCoach, righeMancanti, macroDelPasto, type RigaCoach } from '../rs/piano'
import { getUser } from '../db/repo'
import { useBloccoScroll, useIndietro } from './useBloccoScroll'
import type { DayTemplateItem, DayTemplateMeal, Food, Macros, Recipe } from '../db/schema'
import { nomeVersione, quanteVersioni, righeVersione } from '../db/versioniPasto'
import { conEp } from '../rs/fonte'
import { Nome } from './SegnoPiano'

const VUOTO: Macros = { kcal: 0, carbs: 0, protein: 0, fat: 0 }

const somma = (a: Macros, b: Macros): Macros => ({
  kcal: a.kcal + b.kcal,
  carbs: Math.round((a.carbs + b.carbs) * 10) / 10,
  protein: Math.round((a.protein + b.protein) * 10) / 10,
  fat: Math.round((a.fat + b.fat) * 10) / 10,
})

/** I macro di una riga: dal cibo vero se c'è, altrimenti dalla fotografia salvata. */
function macroDi(it: DayTemplateItem, cibi: Map<string, Food>): Macros {
  const f = cibi.get(it.foodId)
  if (f && !it.recipeId) return macrosFor(f.per100, it.grams)
  return it.macrosSnapshot ?? VUOTO
}

function nomeDi(it: DayTemplateItem, cibi: Map<string, Food>): string {
  return cibi.get(it.foodId)?.name ?? it.nameSnapshot ?? '—'
}

/** Riga di macro compatta, coi colori di sempre: C, P, G. */
function Macro({ m, grande }: { m: Macros; grande?: boolean }) {
  return (
    <span style={{ flex: 'none', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
      <span style={{ display: 'block', color: 'var(--gold)', fontSize: grande ? 14 : undefined }}>{m.kcal}</span>
      <span style={{ fontSize: 11 }}>
        <span style={{ color: 'var(--carb)' }}>C: {m.carbs}</span>,{' '}
        <span style={{ color: 'var(--prot)' }}>P: {m.protein}</span>,{' '}
        <span style={{ color: 'var(--fat)' }}>G: {m.fat}</span>
      </span>
    </span>
  )
}

/** Oltre questo scarto il numero si colora: sotto, la differenza e' rumore. */
const SOGLIA_G = 5
const SOGLIA_KCAL = 50

/** Le colonne della tabella del pasto: chiave, intestazione, colore, soglia. */
const COLONNE: { k: keyof Macros; h: string; c: string; soglia: number }[] = [
  { k: 'kcal', h: 'kcal', c: 'var(--gold)', soglia: SOGLIA_KCAL },
  { k: 'carbs', h: 'C', c: 'var(--carb)', soglia: SOGLIA_G },
  { k: 'protein', h: 'P', c: 'var(--prot)', soglia: SOGLIA_G },
  { k: 'fat', h: 'G', c: 'var(--fat)', soglia: SOGLIA_G },
]

/** Un decimale con la virgola; le kcal intere. */
const cifra = (k: keyof Macros, n: number) =>
  (k === 'kcal' ? String(Math.round(n)) : String(Math.round(n * 10) / 10)).replace('.', ',')

/**
 * Il pasto a confronto, in colonna: tu, il coach (i macro della sua app) e lo
 * scarto tuo − suo, ogni numero sotto quello con cui va confrontato. Lo scarto
 * e' ambra se sei sopra, azzurro se sei sotto, grigio dentro la soglia.
 */
function TabellaPasto({ nome, tuo, rs }: { nome: string; tuo: Macros; rs: Macros }) {
  const griglia: React.CSSProperties = {
    display: 'grid', gridTemplateColumns: '1fr 46px 42px 42px 42px', columnGap: 2, alignItems: 'baseline',
  }
  const val: React.CSSProperties = { textAlign: 'right', fontSize: 15 }
  return (
    <div style={{ marginBottom: 6 }}>
      <strong style={{ fontSize: 14 }}>{nome}</strong>
      <div style={{ ...griglia, marginTop: 4 }}>
        <span />
        {COLONNE.map((x) => (
          <span key={x.k} style={{ fontSize: 10.5, textAlign: 'right', letterSpacing: '.04em', color: x.c }}>{x.h}</span>
        ))}

        <span style={{ fontSize: 12 }}>Tu</span>
        {COLONNE.map((x) => (
          <span key={x.k} className="num" style={{ ...val, color: x.c }}>{cifra(x.k, tuo[x.k] ?? 0)}</span>
        ))}

        <span style={{ fontSize: 12, color: 'var(--rs)', fontWeight: 600 }}><Nome testo={conEp() ? '🦠 EP' : '🦠 RS'} /></span>
        {COLONNE.map((x) => (
          <span key={x.k} className="num muted" style={val}>{cifra(x.k, rs[x.k] ?? 0)}</span>
        ))}

        <span style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--line)', margin: '3px 0' }} />

        <span className="muted" style={{ fontSize: 12 }}>Scarto</span>
        {COLONNE.map((x) => {
          const d = Math.round(((tuo[x.k] ?? 0) - (rs[x.k] ?? 0)) * 10) / 10
          const fuori = Math.abs(d) >= x.soglia
          const testo = d === 0 ? '0' : (d > 0 ? '+' : '−') + cifra(x.k, Math.abs(d))
          return (
            <span key={x.k} className="num" style={{ ...val, color: fuori ? (d > 0 ? '#e0a030' : '#6aa8e0') : 'var(--muted)' }}>
              {testo}
            </span>
          )
        })}
      </div>
    </div>
  )
}

/** Il pannello di una riga: grammi, sostituzione, ritorno al coach, elimina. */
function RigaSheet({ it, nome, altro, suo, onGrammi, onSostituisci, onAlternativa, onElimina, onClose }: {
  it: DayTemplateItem; nome: string
  /** Il nome dell'alternativa, se la riga ne ha una. */
  altro?: string
  /** La voce del coach dietro questa riga, com'e' nel piano di adesso. */
  suo: RigaCoach | undefined
  onGrammi: (g: number, gAltro?: number) => void; onSostituisci: () => void
  /** Sceglie l'alternativa, o la toglie. */
  onAlternativa: (togli?: boolean) => void
  onElimina: () => void; onClose: () => void
}) {
  useBloccoScroll()
  useIndietro(onClose)
  const [g, setG] = useState(String(it.grams))
  const [gAltro, setGAltro] = useState(String(it.alternativa?.grams ?? ''))
  const originale = it.rsOriginale
  const tolta = originale != null && suo == null
  const cambiata = suo != null && (suo.alimento !== nome || suo.g !== it.grams)

  function salva() {
    const n = Number(g.replace(',', '.'))
    const a = Number(gAltro.replace(',', '.'))
    if (Number.isFinite(n) && n > 0) onGrammi(Math.round(n), it.alternativa && Number.isFinite(a) && a > 0 ? Math.round(a) : undefined)
    onClose()
  }

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}
      onClick={onClose}>
      <div className="card" style={{ width: 'min(420px, 100%)', margin: 0 }} onClick={(e) => e.stopPropagation()}>
        <strong style={{ display: 'block' }}>{nome}</strong>
        {suo && (
          <p className="muted small" style={{ margin: '2px 0 0' }}>
            {conEp() ? 'Il piano' : 'Il coach'} qui scrive: {suo.alimento} · {suo.g} g
          </p>
        )}
        {tolta && (
          <p className="small" style={{ margin: '2px 0 0', color: 'var(--rs)' }}>
            {conEp() ? 'Questa riga nel piano non c\'è più' : 'Questa riga il coach l\'ha tolta dal suo piano'} (c'era: {originale!.nome} · {originale!.g} g).
          </p>
        )}

        {/* Riga-ricetta: la quantita' e' in porzioni, e si cambia rifacendo la
            scelta — non scrivendoci dentro dei grammi che non vogliono dire niente. */}
        {it.recipeId ? (
          <p className="muted small" style={{ margin: '10px 0 0' }}>
            📖 Ricetta · {it.portions != null ? `${String(it.portions).replace('.', ',')} ${it.portions === 1 ? 'porzione' : 'porzioni'}` : `${it.grams} g`}
          </p>
        ) : (
          <>
            <label className="fl" style={{ marginTop: 10 }}>Grammi</label>
            <input inputMode="decimal" value={g} onChange={(e) => setG(e.target.value)} autoFocus
              style={{ width: '100%', fontSize: 20, textAlign: 'center', fontVariantNumeric: 'tabular-nums', padding: '8px 0' }} />
          </>
        )}

        {/* L'alternativa: in Cibo la riga si scambia con un tocco, ognuna coi suoi grammi. */}
        {it.alternativa && (
          <div className="row" style={{ gap: 8, marginTop: 12, alignItems: 'center' }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: 13.5 }}>oppure {altro}</span>
            <input inputMode="decimal" value={gAltro} onChange={(e) => setGAltro(e.target.value)} aria-label={`Grammi di ${altro}`}
              style={{ width: 76, fontSize: 16, textAlign: 'center', padding: '6px 0', fontVariantNumeric: 'tabular-nums' }} />
            <span className="muted small">g</span>
            <button className="ghost" style={{ width: 34, height: 34, padding: 0 }} onClick={() => onAlternativa(true)} aria-label="Togli l'alternativa">✕</button>
          </div>
        )}

        <div className="row" style={{ gap: 6, marginTop: 10 }}>
          <button className="chip" style={{ flex: 1 }} onClick={onSostituisci}>⇄ Sostituisci</button>
          {!it.recipeId && !it.alternativa && <button className="chip" style={{ flex: 1 }} onClick={() => onAlternativa()}>＋ Alternativa</button>}
          {/* Torna ai grammi che chiede ADESSO, non a quelli di quando hai importato. */}
          {cambiata && <button className="chip" style={{ flex: 1 }} onClick={() => { onClose(); onGrammi(suo!.g) }}>↺ Come {conEp() ? 'nel piano' : 'il coach'}</button>}
        </div>

        <div className="row" style={{ gap: 6, marginTop: 10 }}>
          <button className="ghost" style={{ flex: 1, color: '#e57373' }} onClick={() => { onElimina(); onClose() }}>🗑 Elimina</button>
          <button className="ghost" style={{ flex: 1 }} onClick={onClose}>Annulla</button>
          <button className="primary" style={{ flex: 1 }} onClick={salva}>Salva</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Quante porzioni (o quanti grammi) di ricetta mettere nella riga. */
function QuantitaRicetta({ ricetta, cibi, onConferma, onClose }: {
  ricetta: Recipe; cibi: Map<string, Food>
  onConferma: (item: DayTemplateItem) => void; onClose: () => void
}) {
  useBloccoScroll()
  useIndietro(onClose)
  const aPorzioni = ricetta.mode === 'servings'
  const [q, setQ] = useState(aPorzioni ? '1' : '150')
  const calc = computeRecipe(ricetta, cibi)
  const n = Number(q.replace(',', '.'))
  const valido = Number.isFinite(n) && n > 0
  const amount: RecipeAmount | null = !valido ? null : aPorzioni ? { portions: n } : { grams: n }
  const macros = amount ? macrosForAmount(ricetta, calc, amount) : VUOTO

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 1300, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}
      onClick={onClose}>
      <div className="card" style={{ width: 'min(420px, 100%)', margin: 0 }} onClick={(e) => e.stopPropagation()}>
        <strong style={{ display: 'block' }}>📖 {ricetta.name}</strong>
        <label className="fl" style={{ marginTop: 10 }}>{aPorzioni ? 'Quante porzioni' : 'Quanti grammi'}</label>
        <input inputMode="decimal" value={q} autoFocus onChange={(e) => setQ(e.target.value)}
          style={{ width: '100%', fontSize: 20, textAlign: 'center', padding: '8px 0', fontVariantNumeric: 'tabular-nums' }} />
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          {macros.kcal} kcal · <span style={{ color: 'var(--carb)' }}>C: {macros.carbs}</span>,{' '}
          <span style={{ color: 'var(--prot)' }}>P: {macros.protein}</span>,{' '}
          <span style={{ color: 'var(--fat)' }}>G: {macros.fat}</span>
        </p>
        <div className="row" style={{ gap: 6, marginTop: 12 }}>
          <button className="ghost" style={{ flex: 1 }} onClick={onClose}>Annulla</button>
          <button className="primary" style={{ flex: 1 }} disabled={!valido}
            onClick={() => onConferma({
              foodId: '', recipeId: ricetta.id,
              grams: aPorzioni ? 0 : Math.round(n),
              ...(aPorzioni ? { portions: n } : {}),
              nameSnapshot: ricetta.name, macrosSnapshot: macros,
            })}>Metti</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function GiornataEditor({ templateId, onClose }: { templateId: string; onClose: () => void }) {
  useIndietro(onClose)
  const modello = useLiveQuery(() => getDayTemplate(templateId), [templateId])
  const cibiElenco = useLiveQuery(listFoods, []) ?? []
  const tipi = useLiveQuery(listDayTypes, []) ?? []
  const utente = useLiveQuery(getUser, [])
  const cibi = useMemo(() => new Map(cibiElenco.map((f) => [f.id, f])), [cibiElenco])

  // La bozza: si tocca qui e si scrive solo con Salva. Applicare per sbaglio
  // una giornata mezza corretta sarebbe peggio di non poterla correggere.
  const [bozza, setBozza] = useState<DayTemplateMeal[] | null>(null)
  const [apri, setApri] = useState<{ m: number; i: number } | null>(null)
  const [scegli, setScegli] = useState<{ m: number; i: number | null; alternativa?: boolean } | null>(null)
  // Quale versione di ogni pasto stai guardando: tutto quello che si tocca qui sotto vale per lei.
  const [vista, setVista] = useState<Record<number, number>>({})
  const vDi = (mi: number) => vista[mi] ?? 0
  const [ricetta, setRicetta] = useState<{ r: Recipe; dove: { m: number; i: number | null } } | null>(null)
  const [salvato, setSalvato] = useState(false)
  const [nota, setNota] = useState<string | null>(null)
  // Il pasto copiato in Cibo: si legge quando apri, non serve che cambi dopo.
  const [appunti] = useState(pastoCopiato)

  // La bozza nasce già in ordine di pasto: così l'indice della riga a schermo è
  // lo stesso della riga nella bozza, e una correzione non finisce sul pasto sbagliato.
  const copiaOrdinata = (meals: DayTemplateMeal[]) => [...meals]
    .sort((a, b) => a.order - b.order)
    .map((m) => ({
      ...m, items: m.items.map((it) => ({ ...it })),
      ...(m.versioni ? { versioni: m.versioni.map((v) => ({ ...v, items: v.items.map((it) => ({ ...it })) })) } : {}),
    }))

  useEffect(() => {
    if (modello && bozza == null) setBozza(copiaOrdinata(modello.meals))
    // Corretta prima che l'obiettivo la seguisse: si allinea aprendola, senza
    // che tu debba risalvarla a mano.
    if (modello?.modificata) void sincronizzaObiettivo(modello.id)
  }, [modello, bozza]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!modello || !bozza) return <p className="muted">Apro…</p>

  const obiettivi = tipi.find((t) => t.name === modello.name)?.targets
  // Quello che ha scritto il coach per questa giornata, com'e' arrivato: e' il
  // metro del controllo, e non lo tocca nessuno — nemmeno le tue correzioni.
  const g = giornataDelPiano(pianoDi(utente), modello.name)
  const piano: Macros | null = g
    ? { kcal: g.targets.kcal, carbs: g.targets.carbs, protein: g.targets.protein, fat: g.targets.fat }
    : null
  const scarto = (mio: number, suo: number) => {
    const d = Math.round((mio - suo) * 10) / 10
    return `${d > 0 ? '+' : ''}${d}`
  }
  const pasti = bozza
  const totale = pasti.reduce((a, m) => m.items.reduce((x, it) => somma(x, macroDi(it, cibi)), a), VUOTO)
  const sporco = JSON.stringify(bozza) !== JSON.stringify(copiaOrdinata(modello.meals))

  /** Riscrive le righe di un pasto, nella versione che stai guardando. */
  function righe(mi: number, fai: (items: DayTemplateItem[]) => DayTemplateItem[]) {
    const v = vDi(mi)
    setBozza((b) => b?.map((m, i) => {
      if (i !== mi) return m
      if (v === 0) return { ...m, items: fai(m.items) }
      return { ...m, versioni: m.versioni?.map((x, k) => (k === v - 1 ? { ...x, items: fai(x.items) } : x)) }
    }) ?? b)
  }

  /** Cambia una riga sul posto, tenendo la fotografia dei macro aggiornata. */
  function tocca(mi: number, ii: number, patch: Partial<DayTemplateItem>) {
    righe(mi, (items) => items.map((x, k) => {
      if (k !== ii) return x
      const it = { ...x, ...patch }
      if ('alternativa' in patch && !patch.alternativa) delete it.alternativa
      const f = cibi.get(it.foodId)
      if (f && !it.recipeId) { it.macrosSnapshot = macrosFor(f.per100, it.grams); it.nameSnapshot = f.name }
      return it
    }))
  }

  function elimina(mi: number, ii: number) {
    righe(mi, (items) => items.filter((_, x) => x !== ii))
  }

  /** Una versione nuova parte da quella che stai guardando: si cambia solo quello che serve. */
  function aggiungiVersione(mi: number) {
    const m = bozza![mi]
    const nuova = { items: righeVersione(m, vDi(mi)).map(({ rsOriginale: _r, ...it }) => ({ ...it })) }
    setBozza((b) => b?.map((x, i) => (i === mi ? { ...x, versioni: [...(x.versioni ?? []), nuova] } : x)) ?? b)
    setVista((s) => ({ ...s, [mi]: quanteVersioni(m) }))
  }

  /** Toglie la versione che stai guardando. La prima non si toglie. */
  function togliVersione(mi: number) {
    const v = vDi(mi)
    if (!v) return
    setBozza((b) => b?.map((x, i) => {
      if (i !== mi) return x
      const { versioni, ...resto } = x
      const altre = versioni?.filter((_, k) => k !== v - 1) ?? []
      return altre.length ? { ...resto, versioni: altre } : resto
    }) ?? b)
    setVista((s) => ({ ...s, [mi]: v - 1 }))
  }

  function chiamaVersione(mi: number, nome: string) {
    const v = vDi(mi)
    setBozza((b) => b?.map((x, i) => (i !== mi ? x : v === 0 ? { ...x, nomeVersione: nome }
      : { ...x, versioni: x.versioni?.map((y, k) => (k === v - 1 ? { ...y, nome } : y)) })) ?? b)
  }

  /**
   * Incolla dentro un pasto le righe di quello copiato in Cibo.
   *
   * Va nella bozza, non su disco: resta una modifica come le altre, che Salva
   * conferma e «Annulla modifiche» butta via.
   */
  async function incolla(mi: number) {
    if (!appunti) return
    const p = await pastoComeItems(appunti.mealId)
    if (!p?.items.length) { setNota(`«${appunti.name}» non c'è più, o è vuoto.`); return }
    righe(mi, (items) => [...items, ...p.items])
    setNota(`${p.items.length} righe da «${p.nome}». Salva per tenerle.`)
  }

  /** Il pasto copiato diventa un pasto nuovo in fondo alla giornata. */
  async function incollaComePasto() {
    if (!appunti) return
    const p = await pastoComeItems(appunti.mealId)
    if (!p?.items.length) { setNota(`«${appunti.name}» non c'è più, o è vuoto.`); return }
    setBozza((b) => [...(b ?? []), { name: p.nome, order: (b?.length ?? 0), items: p.items }])
    setNota(`Pasto «${p.nome}» aggiunto in fondo. Salva per tenerlo.`)
  }

  /**
   * Mette una ricetta al posto di una riga, tenendo la prescrizione del coach.
   *
   * La riga cambia natura — non e' piu' un alimento — ma resta la stessa riga
   * del piano: `rsOriginale` non si tocca, altrimenti il confronto direbbe che
   * quella voce non c'era.
   */
  function sostituisciConRiga(mi: number, ii: number, item: DayTemplateItem) {
    righe(mi, (items) => items.map((vecchia, k) => (k === ii ? { ...item, ...(vecchia.rsOriginale ? { rsOriginale: vecchia.rsOriginale } : {}) } : vecchia)))
  }

  function metti(f: Food) {
    const dove = scegli
    setScegli(null)
    if (!dove) return
    if (dove.i != null && dove.alternativa) {
      // Stessi grammi della riga: da li' li correggi.
      tocca(dove.m, dove.i, { alternativa: { foodId: f.id, grams: righeVersione(pasti[dove.m], vDi(dove.m))[dove.i].grams } })
      setApri({ m: dove.m, i: dove.i })
      return
    }
    if (dove.i != null) { tocca(dove.m, dove.i, { foodId: f.id, nameSnapshot: f.name }); return }
    righe(dove.m, (items) => [...items, { foodId: f.id, grams: 100, nameSnapshot: f.name, macrosSnapshot: macrosFor(f.per100, 100) }])
  }

  async function salva() {
    await updateDayTemplateMeals(templateId, bozza!)
    setSalvato(true)
    setTimeout(() => setSalvato(false), 2500)
  }

  const aperta = apri && pasti[apri.m] ? righeVersione(pasti[apri.m], vDi(apri.m))[apri.i] : null

  return (
    <div className="col">
      <div className="row spread" style={{ alignItems: 'center' }}>
        <button className="ghost small" onClick={onClose}>‹ Giornate</button>
        <span className="muted small">{modello.conservata ? 'di RS, conservata' : modello.modificata ? 'corretta da te' : conEp() ? 'come nel piano' : 'come l\'ha scritta il coach'}</span>
      </div>

      <h2 style={{ margin: '6px 0 0', fontSize: 20 }}><Nome testo={modello.name} /></h2>
      <p className="muted small" style={{ margin: 0 }}>
        Correggi qui gli alimenti e i grammi: «Applica» porterà in Cibo questa versione, non quella {conEp() ? 'del piano' : 'del coach'}.
      </p>

      {pasti.map((m, mi) => {
        const v = vDi(mi), quante = quanteVersioni(m), items = righeVersione(m, v)
        const tot = items.reduce((a, it) => somma(a, macroDi(it, cibi)), VUOTO)
        // Le versioni dopo la prima sono tue: il confronto riga per riga col piano vale per la prima.
        const rs = v === 0 ? macroDelPasto(g, m.name) : undefined
        return (
          <div className="card" key={`${m.name}-${m.order}`} style={{ padding: '10px 12px' }}>
            {rs ? (
              <TabellaPasto nome={m.name} tuo={tot} rs={rs} />
            ) : (
              <div className="row spread" style={{ alignItems: 'baseline' }}>
                <strong style={{ fontSize: 14 }}>{m.name}</strong>
                <Macro m={tot} />
              </div>
            )}

            {quante > 1 && (
              <div className="row" style={{ gap: 8, alignItems: 'center', margin: '6px 0 8px' }}>
                {quante > 1 && (
                  <span className="versioni-pasto" role="group" aria-label={`Versione di ${m.name}`}>
                    {Array.from({ length: quante }, (_, k) => (
                      <button key={k} aria-pressed={k === v} onClick={() => setVista((s) => ({ ...s, [mi]: k }))}>{k + 1}</button>
                    ))}
                  </span>
                )}
                {quante > 1 && (
                  <input value={(v === 0 ? m.nomeVersione : m.versioni?.[v - 1]?.nome) ?? ''} placeholder={nomeVersione({ ...m, nomeVersione: undefined, versioni: m.versioni?.map((x) => ({ items: x.items })) }, v)}
                    onChange={(e) => chiamaVersione(mi, e.target.value)} aria-label="Nome della versione"
                    style={{ flex: 1, minWidth: 0, padding: '6px 9px', fontSize: 13 }} />
                )}
                {v > 0 && <button className="ghost" style={{ width: 34, height: 32, padding: 0, color: '#e57373', flex: 'none' }} aria-label="Togli questa versione" onClick={() => togliVersione(mi)}>🗑</button>}
              </div>
            )}

            {items.map((it, ii) => {
              const nome = nomeDi(it, cibi)
              const orig = v === 0 ? it.rsOriginale : undefined
              // Cosa chiede il coach qui adesso: se ha cambiato i grammi, la nota
              // cambia con lui senza reimportare niente.
              const suo = orig ? rigaDelCoach(g, m.name, orig.nome) : undefined
              const tolta = orig != null && suo == null
              const cambiata = suo != null && (suo.alimento !== nome || suo.g !== it.grams)
              return (
                <div key={ii} onClick={() => setApri({ m: mi, i: ii })}
                  className="row spread"
                  style={{ alignItems: 'center', gap: 8, padding: '7px 0', borderTop: '1px solid var(--line)', cursor: 'pointer' }}>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 14 }}>
                      {it.recipeId ? '📖 ' : ''}{nome}
                      {cambiata && <span style={{ color: 'var(--rs)', fontSize: 11 }}> · corretta</span>}
                      {tolta && <span style={{ color: 'var(--rs)', fontSize: 11 }}> · fuori piano</span>}
                    </span>
                    <span className="muted" style={{ fontSize: 11 }}>
                      {it.recipeId && it.portions != null
                        ? `${String(it.portions).replace('.', ',')} ${it.portions === 1 ? 'porzione' : 'porzioni'}`
                        : `${it.grams} g`}
                      {cambiata && suo ? ` · ${conEp() ? 'piano' : 'coach'}: ${suo.alimento} ${suo.g} g` : ''}
                      {tolta ? conEp() ? ' · nel piano non c\'è più' : ' · il coach l\'ha tolta' : ''}
                      {it.alternativa ? ` · o ${cibi.get(it.alternativa.foodId)?.name ?? '?'} ${it.alternativa.grams} g` : ''}
                    </span>
                  </span>
                  <Macro m={macroDi(it, cibi)} />
                </div>
              )
            })}

            {/* Quello che lui ha qui e tu no: righe aggiunte dopo, o che hai
                tolto. Si dice e basta — cosa farne lo decidi tu. */}
            {(() => {
              if (v > 0) return null
              const nomiTuoi = m.items.flatMap((it) => [it.rsOriginale?.nome ?? '', nomeDi(it, cibi)])
              const mancanti = righeMancanti(g, m.name, nomiTuoi)
              if (!mancanti.length) return null
              return (
                <p className="small" style={{ margin: '7px 0 0', paddingTop: 7, borderTop: '1px solid var(--line)', color: 'var(--rs)', lineHeight: 1.5 }}>
                  {conEp() ? 'Il piano' : 'Il coach'} qui ha anche: {mancanti.map((r) => `${r.alimento} ${r.g} g`).join(' · ')}
                  <span className="muted" style={{ display: 'block', fontSize: 11 }}>
                    Non c'è nella tua versione. Aggiungila se vuoi: non la mette nessuno al posto tuo.
                  </span>
                </p>
              )
            })()}

            <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              <button className="chip" onClick={() => setScegli({ m: mi, i: null })}>＋ Aggiungi alimento</button>
              {!modello.conservata && <button className="chip" onClick={() => aggiungiVersione(mi)}>＋ Versione {quante + 1}</button>}
              {/* Il pasto che hai gia' sistemato in Cibo entra qui dentro com'e':
                  le sostituzioni le hai gia' fatte una volta. */}
              {appunti && (
                <button className="chip" onClick={() => void incolla(mi)}>
                  📥 Incolla «{appunti.name}»
                </button>
              )}
            </div>
          </div>
        )
      })}

      {appunti && (
        <button className="chip" style={{ alignSelf: 'flex-start' }} onClick={() => void incollaComePasto()}>
          📥 Incolla «{appunti.name}» come nuovo pasto
        </button>
      )}
      {nota && <p className="small" style={{ margin: 0, color: 'var(--gold)' }}>{nota}</p>}

      {/*
        Due totali, non uno.
        Il tuo — quello che mangerai davvero, coi tuoi alimenti — e quello che ha
        prescritto il coach. Sono la stessa giornata scritta da due persone
        diverse: metterli uno sotto l'altro è l'unico modo per controllare in un
        colpo d'occhio quanto ti sei allontanato dal piano.
      */}
      <div className="card" style={{ padding: '10px 12px' }}>
        <div className="row spread" style={{ alignItems: 'baseline' }}>
          <strong style={{ fontSize: 14 }}>Totale mio</strong>
          <Macro m={totale} grande />
        </div>

        {piano && (
          <>
            <div className="row spread" style={{ alignItems: 'baseline', marginTop: 8, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
              <span style={{ fontSize: 13, color: 'var(--rs)' }}>{conEp() ? 'Totale del piano EP' : 'Totale RS · piano del coach'}</span>
              <Macro m={piano} />
            </div>
            <p className="muted small" style={{ margin: '6px 0 0' }}>
              differenza {scarto(totale.kcal, piano.kcal)} kcal ·{' '}
              <span style={{ color: 'var(--carb)' }}>C {scarto(totale.carbs, piano.carbs)}</span>,{' '}
              <span style={{ color: 'var(--prot)' }}>P {scarto(totale.protein, piano.protein)}</span>,{' '}
              <span style={{ color: 'var(--fat)' }}>G {scarto(totale.fat, piano.fat)}</span>
            </p>
          </>
        )}

        {!piano && obiettivi && (
          <p className="muted small" style={{ margin: '6px 0 0' }}>
            Obiettivo: {obiettivi.kcal} kcal · <span style={{ color: 'var(--carb)' }}>C: {obiettivi.carbs}</span>,{' '}
            <span style={{ color: 'var(--prot)' }}>P: {obiettivi.protein}</span>,{' '}
            <span style={{ color: 'var(--fat)' }}>G: {obiettivi.fat}</span>
          </p>
        )}
      </div>

      <div className="row" style={{ gap: 8, position: 'sticky', bottom: 0, background: 'var(--bg)', padding: '8px 0' }}>
        <button className="ghost" style={{ flex: 1 }} disabled={!sporco}
          onClick={() => setBozza(copiaOrdinata(modello.meals))}>
          Annulla modifiche
        </button>
        <button className="primary" style={{ flex: 2 }} disabled={!sporco} onClick={salva}>
          {salvato ? '✓ Salvata' : 'Salva'}
        </button>
      </div>
      {salvato && <p className="small" style={{ margin: 0, color: 'var(--good)' }}>Da adesso «Applica» usa questa versione.</p>}

      {aperta && apri && (
        <RigaSheet
          it={aperta}
          nome={nomeDi(aperta, cibi)}
          altro={aperta.alternativa ? cibi.get(aperta.alternativa.foodId)?.name ?? '?' : undefined}
          suo={aperta.rsOriginale && vDi(apri.m) === 0 ? rigaDelCoach(g, pasti[apri.m].name, aperta.rsOriginale.nome) : undefined}
          onGrammi={(gr, altro) => tocca(apri.m, apri.i, { grams: gr, ...(altro && aperta.alternativa ? { alternativa: { ...aperta.alternativa, grams: altro } } : {}) })}
          onAlternativa={(togli) => {
            if (togli) tocca(apri.m, apri.i, { alternativa: undefined })
            else { setScegli({ m: apri.m, i: apri.i, alternativa: true }); setApri(null) }
          }}
          onSostituisci={() => { setScegli({ m: apri.m, i: apri.i }); setApri(null) }}
          onElimina={() => elimina(apri.m, apri.i)}
          onClose={() => setApri(null)}
        />
      )}

      {scegli && (
        <FoodChooser onPick={metti} onClose={() => setScegli(null)}
          onPickRecipe={(r) => { setRicetta({ r, dove: scegli }); setScegli(null) }} />
      )}

      {/* Quanto ne metti: porzioni se la ricetta va a porzioni, grammi se va a
          peso. Stessa domanda del ricettario, fatta qui perche' la riga la stai
          scrivendo dentro la giornata. */}
      {ricetta && (
        <QuantitaRicetta ricetta={ricetta.r} cibi={cibi}
          onClose={() => setRicetta(null)}
          onConferma={(item) => {
            const dove = ricetta.dove
            setRicetta(null)
            if (dove.i != null) sostituisciConRiga(dove.m, dove.i, item)
            else righe(dove.m, (items) => [...items, item])
          }} />
      )}
    </div>
  )
}
