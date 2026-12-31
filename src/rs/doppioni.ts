// Gli alimenti doppi che hai sistemato nel Cockpit, quando arrivano col piano.
//
// Qui non si cancella niente. Il diario calcola i giorni passati coi valori
// dell'alimento, quindi: il doppione si nasconde (resta salvato, coi suoi
// valori, per i giorni in cui l'hai usato) e un alimento corretto e' una scheda
// nuova, mai la vecchia riscritta. Cambiano solo l'elenco, la ricerca e le
// giornate tipo, che dal doppione passano a quello che hai tenuto.
//
// Quello che nasconde il Cockpit porta il segno `sostituitoDa`: se nel Cockpit
// annulli l'unione, torna. Quello che hai tolto tu dalla libreria non si tocca.

import { db } from '../db/db'
import { LOCAL_USER_ID } from '../db/seed'
import { macrosFor } from '../db/diet'
import type { DayTemplateItem, Food, Macros } from '../db/schema'

const U = LOCAL_USER_ID
const MACRO = ['kcal', 'carbs', 'protein', 'fat'] as const
const n = (s?: string) => (s ?? '').trim().toLowerCase()

export interface DoppioniPiano {
  /** Il doppione e quello che hai tenuto. */
  via: { da: string; a: string }[]
  /** Quelli tenuti, coi loro valori: uno corretto nel Cockpit qui puo' non esserci ancora. */
  cibi: { id: string; name: string; brand?: string; per100: Macros }[]
}

export function doppioniBuoni(d: DoppioniPiano): boolean {
  if (!Array.isArray(d.via) || !Array.isArray(d.cibi)) return false
  const cibi = new Set(d.cibi.filter((a) => a.id && a.name?.trim() && MACRO.every((k) => Number(a.per100?.[k]) >= 0)).map((a) => a.id))
  const da = new Set(d.via.map((v) => v.da))
  return cibi.size === d.cibi.length && da.size === d.via.length && d.via.every((v) => !!v.da && cibi.has(v.a) && !da.has(v.a))
}

const stessi = (a: Macros, b: Macros) => MACRO.every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 0.05)

interface Conto {
  nascondi: { food: Food; a: string }[]
  /** Quelli tenuti che qui mancano. */
  crea: DoppioniPiano['cibi']
  /** Nascosti da un'unione che nel Cockpit non c'e' piu', o tenuti che erano fuori dall'elenco. */
  tornano: Food[]
  nomi: Map<string, { name: string; brand?: string; per100: Macros }>
}

/** Cosa cambierebbe adesso. `nelPiano`: gli alimenti dei pasti del foglio, che non si nascondono mai. */
async function conta(d: DoppioniPiano, nelPiano: Set<string>): Promise<Conto> {
  const tutti = new Map((await db.foods.where('userId').equals(U).toArray()).map((f) => [f.id, f]))
  const via = d.via.filter((v) => tutti.has(v.da) && !nelPiano.has(v.da))
  const doppi = new Set(via.map((v) => v.da))
  const nomi: Conto['nomi'] = new Map(), crea: Conto['crea'] = [], tornano = new Map<string, Food>(), nascondi: Conto['nascondi'] = []
  for (const v of via) {
    const food = tutti.get(v.da)!, c = d.cibi.find((x) => x.id === v.a)!
    if (food.nascosto && !food.sostituitoDa) continue // l'hai tolto tu
    const qui = tutti.get(v.a) ?? [...tutti.values()].find((f) => !doppi.has(f.id) && !f.nascosto && n(f.name) === n(c.name) && stessi(f.per100, c.per100))
    if (!qui && !crea.includes(c)) crea.push(c)
    if (qui?.nascosto) tornano.set(qui.id, qui)
    const a = qui?.id ?? c.id
    nomi.set(a, qui ?? c)
    if (food.sostituitoDa !== a) nascondi.push({ food, a })
  }
  for (const f of tutti.values()) if (f.sostituitoDa && !doppi.has(f.id)) tornano.set(f.id, f)
  return { nascondi, crea, tornano: [...tornano.values()], nomi }
}

export interface CambioDoppione { resta: string; via: string[]; stato: 'unito' | 'uguale' | 'corretto' }

const conMarca = (f: { name: string; brand?: string }) => f.name + (f.brand ? ` ${f.brand}` : '')

/** Per l'anteprima: per ogni alimento che resta, quelli che spariscono dall'elenco. */
export async function cambiDoppioni(d: DoppioniPiano, nelPiano: Set<string>): Promise<{ uniti: CambioDoppione[]; tornano: string[] }> {
  const c = await conta(d, nelPiano), per = new Map<string, Food[]>()
  for (const x of c.nascondi) per.set(x.a, [...(per.get(x.a) ?? []), x.food])
  const uniti = [...per].map(([a, l]): CambioDoppione => {
    const r = c.nomi.get(a)!, omonimi = l.every((f) => n(conMarca(f)) === n(conMarca(r)))
    return { resta: conMarca(r), via: l.map(conMarca), stato: !omonimi ? 'unito' : l.every((f) => stessi(f.per100, r.per100)) ? 'uguale' : 'corretto' }
  })
  return { uniti: uniti.sort((a, b) => a.resta.localeCompare(b.resta, 'it')), tornano: c.tornano.map(conMarca) }
}

/** Scrive. Va chiamata dentro la transazione di «Applica» (foods, dayTemplates), dopo i pasti. */
export async function scriviDoppioni(d: DoppioniPiano, nelPiano: Set<string>, ts: string): Promise<void> {
  const c = await conta(d, nelPiano)
  for (const a of c.crea) {
    await db.foods.add({ id: a.id, userId: U, createdAt: ts, updatedAt: ts, name: a.name.trim(), ...(a.brand ? { brand: a.brand } : {}), per100: a.per100, source: 'mine' })
  }
  for (const f of c.tornano) await db.foods.update(f.id, { nascosto: false, sostituitoDa: undefined, updatedAt: ts })
  for (const { food, a } of c.nascondi) await db.foods.update(food.id, { nascosto: true, sostituitoDa: a, updatedAt: ts })

  // Le giornate tipo passano a quello tenuto. Le copie conservate di RS restano com'erano.
  const foods = await db.foods.where('userId').equals(U).toArray(), cibi = new Map(foods.map((f) => [f.id, f]))
  const al = (id: string) => { const a = cibi.get(id)?.sostituitoDa; return a && cibi.has(a) ? a : id }
  const riga = (it: DayTemplateItem): DayTemplateItem => {
    const a = it.recipeId ? it.foodId : al(it.foodId), f = cibi.get(a)
    const alt = it.alternativa && al(it.alternativa.foodId)
    if (a === it.foodId && alt === it.alternativa?.foodId) return it
    return {
      ...it, ...(a !== it.foodId && f ? { foodId: a, nameSnapshot: f.name, macrosSnapshot: macrosFor(f.per100, it.grams) } : {}),
      ...(it.alternativa && alt ? { alternativa: { ...it.alternativa, foodId: alt } } : {}),
    }
  }
  for (const t of await db.dayTemplates.where('userId').equals(U).toArray()) {
    if (t.conservata) continue
    const meals = t.meals.map((m) => ({ ...m, items: m.items.map(riga), ...(m.versioni ? { versioni: m.versioni.map((v) => ({ ...v, items: v.items.map(riga) })) } : {}) }))
    if (JSON.stringify(meals) !== JSON.stringify(t.meals)) await db.dayTemplates.update(t.id, { meals, updatedAt: ts })
  }
}
