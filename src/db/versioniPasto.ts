// Un pasto in piu' versioni, e una riga con la sua alternativa.
//
// Decise con Emanuel il 30.12.2026: la cena ON si mangia in due modi (cereali
// oppure riso e merluzzo) e il merluzzo si scambia col petto di pollo. Le
// versioni stanno nella giornata tipo; in Cibo si passa dall'una all'altra coi
// numeri accanto al nome del pasto, un tocco sull'alternativa scambia la riga.
//
// - Un pasto gia' mangiato (con l'ora o una spunta) non cambia.
// - Quello che hai aggiunto tu a mano nel pasto resta.
// - Se la giornata e' gia' aggiustata dopo un pasto saltato, il conto si rifa'
//   sul pasto nuovo: se no la cena tornerebbe ai grammi di un giorno normale.
// - Tutto si annulla in un colpo.

import { db, newId, nowISO } from './db'
import { LOCAL_USER_ID } from './seed'
import { computeDiary, listDayTypes, listFoods, prescrizione } from './diet'
import { getNutrition } from './repo'
import { traguardoDi } from './targetStorico'
import { giornataDelPiano, pianoRs } from '../rs/piano'
import { conEp } from '../rs/fonte'
import { applicaAggiusta, annullaAggiusta, calcolaAggiusta } from '../rs/aggiusta'
import type { DayTemplate, DayTemplateItem, DayTemplateMeal, FoodLog, Meal } from './schema'

const U = LOCAL_USER_ID

export interface VersioniPasto { nomi: string[] }

/** Il nome di una versione: quello scritto, se no i primi alimenti. */
export function nomeVersione(m: DayTemplateMeal, v: number): string {
  const scritto = v === 0 ? m.nomeVersione : m.versioni?.[v - 1]?.nome
  return scritto?.trim() || righeVersione(m, v).slice(0, 2).map((it) => it.nameSnapshot).filter(Boolean).join(' e ') || `Versione ${v + 1}`
}

/** Le righe di una versione: la 0 e' il pasto com'e' scritto. */
export const righeVersione = (m: DayTemplateMeal, v: number): DayTemplateItem[] => (v === 0 ? m.items : m.versioni?.[v - 1]?.items ?? [])

/** Quante versioni ha un pasto, contando la prima. */
export const quanteVersioni = (m: DayTemplateMeal): number => 1 + (m.versioni?.length ?? 0)

/** La giornata tipo che quel giorno stai seguendo. */
async function modelloDel(date: string): Promise<DayTemplate | undefined> {
  const chiave = (await getNutrition(date))?.dayType
  if (!chiave) return undefined
  const tipo = (await listDayTypes()).find((t) => t.key === chiave)
  return tipo ? (await db.dayTemplates.where('userId').equals(U).toArray()).find((t) => t.name === tipo.name) : undefined
}

/** I pasti di quel giorno che hanno piu' versioni, per nome. */
export async function versioniDel(date: string): Promise<Map<string, VersioniPasto>> {
  const t = await modelloDel(date)
  return new Map((t?.meals ?? []).filter((m) => quanteVersioni(m) > 1)
    .map((m) => [m.name, { nomi: Array.from({ length: quanteVersioni(m) }, (_, v) => nomeVersione(m, v)) }]))
}

/** I nomi degli alimenti di quegli id (per dire con cosa si scambia una riga). */
export async function nomiCibi(ids: string[]): Promise<Map<string, string>> {
  return new Map((await db.foods.bulkGet(ids)).flatMap((f) => (f ? [[f.id, f.name] as const] : [])))
}

/** Gia' mangiato: ha l'ora, o almeno una riga spuntata. */
export const mangiato = (meal: Meal, righe: FoodLog[]): boolean => !!meal.ora || righe.some((l) => l.rsDone)

type Annulla = () => Promise<void>

/** Se la giornata era gia' aggiustata, rifa' il conto coi pasti di adesso. */
async function riaggiusta(date: string): Promise<Annulla | null> {
  const diario = await computeDiary(date)
  if (!diario.meals.some((m) => m.meal.aggiustato && !m.entries.length)) return null
  // Il pasto in piu' c'e' solo se c'era: chi l'aveva spento non se lo ritrova.
  const conExtra = diario.meals.some((m) => m.entries.length > 0 && m.entries.every((e) => e.log.aggiusta?.daG === 0))
  const chiave = (await getNutrition(date))?.dayType
  const a = calcolaAggiusta(diario, { rifai: true, conExtra, libreria: await listFoods(), ...traguardoDi(await listDayTypes(), chiave, date, conEp()) })
  if (!a) return null
  const x = await applicaAggiusta(date, a, conExtra)
  return () => annullaAggiusta(x)
}

/** Passa il pasto alla versione `v`. Null se non si puo' (gia' mangiato, o la giornata tipo non ce l'ha). */
export async function cambiaVersione(mealId: string, v: number): Promise<{ nome: string; annulla: Annulla } | null> {
  const meal = await db.meals.get(mealId)
  if (!meal || (meal.versione ?? 0) === v) return null
  const t = await modelloDel(meal.date)
  const pasto = t?.meals.find((m) => m.name === meal.name)
  if (!t || !pasto || v < 0 || v >= quanteVersioni(pasto)) return null
  const dalPiano = t.name.startsWith('🦠')
  const giornata = dalPiano ? giornataDelPiano(await pianoRs(), t.name) : undefined
  const ts = nowISO()
  let tolte: FoodLog[] = [], nuove: FoodLog[] = [], spostate: FoodLog[] = []

  const fatto = await db.transaction('rw', db.foodLogs, db.meals, async () => {
    const righe = (await db.foodLogs.where('mealId').equals(mealId).toArray()).sort((a, b) => a.order - b.order)
    if (mangiato(meal, righe)) return false
    // Le righe messe a mano restano; se nessuna porta il segno del piano, il pasto e' tutto da cambiare.
    const segnate = righe.filter((l) => l.rsPlanned || l.aggiusta || l.alternativa)
    tolte = segnate.length ? segnate : righe
    const tue = righe.filter((l) => !tolte.includes(l))
    nuove = righeVersione(pasto, v).map((it, i) => ({
      id: newId(), userId: U, createdAt: ts, updatedAt: ts, date: meal.date, mealId, foodId: it.foodId, grams: it.grams, order: i,
      ...(it.recipeId ? { recipeId: it.recipeId, nameSnapshot: it.nameSnapshot, macrosSnapshot: it.macrosSnapshot } : {}),
      ...(it.portions != null ? { portions: it.portions } : {}),
      ...(it.alternativa ? { alternativa: { ...it.alternativa } } : {}),
      ...(dalPiano ? { rsPlanned: prescrizione(it, meal.name, giornata) } : {}),
    }))
    spostate = tue.map((l) => ({ ...l }))
    await db.foodLogs.bulkDelete(tolte.map((l) => l.id))
    await db.foodLogs.bulkAdd(nuove)
    for (const [i, l] of tue.entries()) await db.foodLogs.update(l.id, { order: nuove.length + i })
    await db.meals.update(mealId, { versione: v, updatedAt: ts })
    return true
  })
  if (!fatto) return null
  const rifatto = await riaggiusta(meal.date)
  return {
    nome: nomeVersione(pasto, v),
    annulla: async () => {
      await rifatto?.()
      await db.transaction('rw', db.foodLogs, db.meals, async () => {
        await db.foodLogs.bulkDelete(nuove.map((l) => l.id))
        await db.foodLogs.bulkPut([...tolte, ...spostate])
        await db.meals.put(meal)
      })
    },
  }
}

/** Scambia la riga con la sua alternativa (merluzzo ⇄ petto di pollo), ognuna coi suoi grammi. */
export async function scambiaAlternativa(logId: string): Promise<{ nome: string; annulla: Annulla } | null> {
  const log = await db.foodLogs.get(logId)
  const meal = log && await db.meals.get(log.mealId)
  if (!log?.alternativa || !meal) return null
  if (mangiato(meal, await db.foodLogs.where('mealId').equals(meal.id).toArray())) return null
  const cibo = await db.foods.get(log.alternativa.foodId)
  if (!cibo) return null
  const { aggiusta, alternativa, ...resto } = log
  await db.foodLogs.put({
    ...resto, foodId: cibo.id, grams: alternativa.grams, updatedAt: nowISO(),
    alternativa: { foodId: log.foodId, grams: aggiusta?.daG || log.grams },
    // L'alternativa e' piano anche lei: non e' una sostituzione.
    ...(log.rsPlanned ? { rsPlanned: { nome: cibo.name, g: alternativa.grams } } : {}),
  })
  const rifatto = await riaggiusta(log.date)
  return { nome: cibo.name, annulla: async () => { await rifatto?.(); await db.foodLogs.put(log) } }
}
