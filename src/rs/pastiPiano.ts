// I pasti che arrivano dal Cockpit insieme ai macro: le giornate tipo scritte
// da te, con le versioni (la cena ON in due modi) e le alternative.
//
// Cambiano solo le giornate tipo, e solo toccando «Applica»: il diario mai. Il
// foglio si porta dietro anche gli alimenti che usa, perche' uno nuovo scritto
// nel Cockpit sul telefono non c'e': quelli che mancano si creano, quelli che ci
// sono restano coi tuoi valori.

import { db, newId } from '../db/db'
import { LOCAL_USER_ID } from '../db/seed'
import { nomeVersione, quanteVersioni, righeVersione } from '../db/versioniPasto'
import type { DayTemplateItem, DayTemplateMeal, Food, GiornataPianoRs, Macros } from '../db/schema'

const U = LOCAL_USER_ID

export interface PastiPiano {
  /** Le giornate scritte nel Cockpit; quelle che mancano restano come sono. */
  giornate: { key: string; pasti: DayTemplateMeal[] }[]
  /** Tutti gli alimenti usati qui sopra, alternative comprese. */
  alimenti: { id: string; name: string; brand?: string; per100: Macros }[]
}

const n = (s?: string) => (s ?? '').trim().toLowerCase()
const MACRO = ['kcal', 'carbs', 'protein', 'fat'] as const

/** Un pasto a meta' non si propone: ogni riga ha il suo alimento e i suoi grammi. */
export function pastiBuoni(p: PastiPiano | undefined, chiavi: string[]): boolean {
  if (!p || !Array.isArray(p.giornate) || !p.giornate.length || !Array.isArray(p.alimenti)) return false
  const cibi = new Set(p.alimenti.filter((a) => a.id && a.name?.trim() && MACRO.every((k) => Number(a.per100?.[k]) >= 0)).map((a) => a.id))
  const riga = (it: DayTemplateItem) => (it.recipeId ? !!it.macrosSnapshot && !!it.nameSnapshot : cibi.has(it.foodId) && it.grams > 0)
    && (!it.alternativa || (cibi.has(it.alternativa.foodId) && it.alternativa.grams > 0))
  return cibi.size === p.alimenti.length && new Set(p.giornate.map((g) => g.key)).size === p.giornate.length
    && p.giornate.every((g) => chiavi.includes(g.key) && Array.isArray(g.pasti) && g.pasti.length > 0
      && new Set(g.pasti.map((m) => n(m.name))).size === g.pasti.length
      && g.pasti.every((m) => !!m.name?.trim() && Array.from({ length: quanteVersioni(m) }, (_, v) => righeVersione(m, v)).every((r) => Array.isArray(r) && r.length > 0 && r.every(riga))))
}

/** L'alimento del foglio sul telefono: lo stesso id, o stesso nome e stessi valori. */
function gemello(a: PastiPiano['alimenti'][number], tutti: Map<string, Food>): Food | undefined {
  return tutti.get(a.id) ?? [...tutti.values()].find((f) => !f.nascosto && n(f.name) === n(a.name) && MACRO.every((k) => Math.abs((f.per100[k] ?? 0) - a.per100[k]) < 0.05))
}

const macroRiga = (it: DayTemplateItem, cibi: Map<string, { per100: Macros }>): Macros => {
  const f = it.recipeId ? undefined : cibi.get(it.foodId)?.per100
  const k = it.grams / 100
  return f ? { kcal: f.kcal * k, carbs: f.carbs * k, protein: f.protein * k, fat: f.fat * k } : it.macrosSnapshot ?? { kcal: 0, carbs: 0, protein: 0, fat: 0 }
}
const uno = (x: number) => Math.round(x * 10) / 10
const macroPasto = (righe: DayTemplateItem[], cibi: Map<string, { per100: Macros }>) => {
  const t = righe.map((it) => macroRiga(it, cibi)).reduce((a, b) => ({ kcal: a.kcal + b.kcal, carbs: a.carbs + b.carbs, protein: a.protein + b.protein, fat: a.fat + b.fat }), { kcal: 0, carbs: 0, protein: 0, fat: 0 })
  return { kcal: Math.round(t.kcal), carbs: uno(t.carbs), protein: uno(t.protein), fat: uno(t.fat) }
}

/** I pasti di riferimento del piano: con EP sono i tuoi, non piu' quelli di RS. */
export function riferimentoDi(p: PastiPiano, g: GiornataPianoRs): GiornataPianoRs['pasti'] {
  const x = p.giornate.find((y) => y.key === g.key)
  if (!x) return g.pasti
  const cibi = new Map(p.alimenti.map((a) => [a.id, a]))
  return x.pasti.map((m) => ({
    nome: m.name.trim(),
    righe: m.items.map((it) => ({ alimento: (it.recipeId ? it.nameSnapshot : cibi.get(it.foodId)?.name) ?? '', g: it.grams })),
    macro: macroPasto(m.items, cibi),
  }))
}

// --- Cosa cambierebbe ------------------------------------------------------------

export interface CambioPasto { giornata: string; pasto: string; stato: 'nuovo' | 'cambia' | 'esce'; dettagli: string[] }

/** Pasto per pasto, cosa cambia rispetto alle giornate tipo che hai sul telefono. */
export async function cambiPasti(p: PastiPiano, giornate: GiornataPianoRs[]): Promise<{ pasti: CambioPasto[]; nuovi: string[] }> {
  const tutti = new Map((await db.foods.where('userId').equals(U).toArray()).map((f) => [f.id, f]))
  const modelli = await db.dayTemplates.where('userId').equals(U).toArray()
  const delFoglio = new Map(p.alimenti.map((a) => [a.id, gemello(a, tutti)?.id ?? a.id]))
  const nomi = new Map([...p.alimenti.map((a) => [delFoglio.get(a.id)!, a.name] as const), ...[...tutti.values()].map((f) => [f.id, f.name] as const)])
  const chi = (it: DayTemplateItem, foglio: boolean) => it.recipeId ?? (foglio ? delFoglio.get(it.foodId) ?? it.foodId : it.foodId)
  const nome = (it: DayTemplateItem, foglio: boolean) => (it.recipeId ? it.nameSnapshot : nomi.get(chi(it, foglio)) ?? it.nameSnapshot) ?? '?'
  const altra = (it: DayTemplateItem, foglio: boolean) => (it.alternativa ? `${foglio ? delFoglio.get(it.alternativa.foodId) ?? it.alternativa.foodId : it.alternativa.foodId}@${it.alternativa.grams}` : '')
  const elenco = (righe: DayTemplateItem[]) => righe.map((it) => `${nome(it, true)} ${it.grams} g${it.alternativa ? ` (o ${nomi.get(delFoglio.get(it.alternativa.foodId) ?? '') ?? '?'} ${it.alternativa.grams} g)` : ''}`).join(', ')

  const pasti = p.giornate.flatMap((g): CambioPasto[] => {
    const titolo = giornate.find((x) => x.key === g.key)?.nome ?? g.key
    const mio = modelli.find((m) => m.name === titolo)?.meals ?? []
    const out: CambioPasto[] = []
    for (const m of g.pasti) {
      const v = mio.find((x) => n(x.name) === n(m.name))
      if (!v) { out.push({ giornata: titolo, pasto: m.name, stato: 'nuovo', dettagli: [elenco(m.items)] }); continue }
      const dettagli: string[] = []
      for (let k = 0; k < Math.max(quanteVersioni(m), quanteVersioni(v)); k++) {
        const eti = k ? `versione ${k + 1}` : ''
        if (k >= quanteVersioni(m)) { dettagli.push(`${eti}: non c'è più`); continue }
        const dopo = righeVersione(m, k)
        if (k >= quanteVersioni(v)) { dettagli.push(`${eti} nuova, ${nomeVersione(m, k)}: ${elenco(dopo)}`); continue }
        // Due righe dello stesso alimento restano due: si abbinano in ordine.
        const restano = [...righeVersione(v, k)]
        const pre = eti ? `${eti}, ` : ''
        for (const it of dopo) {
          const i = restano.findIndex((x) => chi(x, false) === chi(it, true))
          const era = i >= 0 ? restano.splice(i, 1)[0] : undefined
          if (!era) dettagli.push(`${pre}+ ${elenco([it])}`)
          else if (era.grams !== it.grams || (era.portions ?? 0) !== (it.portions ?? 0)) dettagli.push(`${pre}${nome(it, true)} ${era.grams} → ${it.grams} g`)
          else if (altra(era, false) !== altra(it, true)) dettagli.push(`${pre}${elenco([it])}`)
        }
        for (const x of restano) dettagli.push(`${pre}− ${nome(x, false)}`)
      }
      if (dettagli.length) out.push({ giornata: titolo, pasto: m.name, stato: 'cambia', dettagli })
    }
    for (const v of mio) if (!g.pasti.some((m) => n(m.name) === n(v.name))) out.push({ giornata: titolo, pasto: v.name, stato: 'esce', dettagli: [] })
    return out
  })
  return { pasti, nuovi: p.alimenti.filter((a) => !gemello(a, tutti)).map((a) => a.name) }
}

// --- Applicare ---------------------------------------------------------------------

/** Scrive le giornate tipo. Va chiamata dentro la transazione di «Applica» (foods, dayTemplates). */
export async function scriviPasti(p: PastiPiano, giornate: GiornataPianoRs[], foglio: number, ts: string): Promise<void> {
  const tutti = new Map((await db.foods.where('userId').equals(U).toArray()).map((f) => [f.id, f]))
  const id = new Map<string, string>()
  for (const a of p.alimenti) {
    const c = gemello(a, tutti)
    if (c) { id.set(a.id, c.id); continue }
    const f: Food = { id: a.id, userId: U, createdAt: ts, updatedAt: ts, name: a.name.trim(), ...(a.brand ? { brand: a.brand } : {}), per100: a.per100, source: 'mine' }
    await db.foods.add(f)
    tutti.set(f.id, f)
    id.set(a.id, f.id)
  }
  const riga = (it: DayTemplateItem): DayTemplateItem => {
    const f = it.recipeId ? undefined : tutti.get(id.get(it.foodId)!)
    return {
      foodId: f?.id ?? it.foodId, grams: it.grams, ...(it.recipeId ? { recipeId: it.recipeId } : {}), ...(it.portions != null ? { portions: it.portions } : {}),
      nameSnapshot: f?.name ?? it.nameSnapshot, macrosSnapshot: f ? macroPasto([{ foodId: f.id, grams: it.grams }], tutti) : it.macrosSnapshot,
      ...(it.alternativa ? { alternativa: { foodId: id.get(it.alternativa.foodId)!, grams: it.alternativa.grams } } : {}),
    }
  }
  const modelli = await db.dayTemplates.where('userId').equals(U).toArray()
  for (const g of p.giornate) {
    const nome = giornate.find((x) => x.key === g.key)?.nome
    if (!nome) continue
    const meals = g.pasti.map((m, order): DayTemplateMeal => ({
      name: m.name.trim(), order, items: m.items.map(riga),
      ...(m.nomeVersione?.trim() ? { nomeVersione: m.nomeVersione.trim() } : {}),
      ...(m.versioni?.length ? { versioni: m.versioni.map((v) => ({ ...(v.nome?.trim() ? { nome: v.nome.trim() } : {}), items: v.items.map(riga) })) } : {}),
    }))
    const t = modelli.find((x) => x.name === nome)
    if (t) {
      // put e non update: «corretta da te» deve sparire, adesso e' come nel piano.
      const { modificata: _m, ...resto } = t
      await db.dayTemplates.put({ ...resto, meals, dalFoglio: foglio, updatedAt: ts })
    } else await db.dayTemplates.add({ id: newId(), userId: U, createdAt: ts, updatedAt: ts, name: nome, meals, dalFoglio: foglio })
  }
}

/** Tornando a RS, le giornate scritte dal Cockpit tornano com'erano quando sei passato a EP. */
export async function rimettiPastiRs(giornate: GiornataPianoRs[], ts: string): Promise<void> {
  for (const t of await db.dayTemplates.where('userId').equals(U).toArray()) {
    const g = t.dalFoglio ? giornate.find((x) => x.nome === t.name) : undefined
    const copia = g && await db.dayTemplates.get(`tenuta-${g.key}`)
    if (!copia) continue
    const { dalFoglio: _d, modificata: _m, ...resto } = t
    await db.dayTemplates.put({ ...resto, meals: copia.meals, ...(copia.modificata ? { modificata: true } : {}), updatedAt: ts })
  }
}
