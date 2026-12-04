// 🦠RS — «Aggiusta la giornata» dopo un pasto saltato.
//
// Un pasto saltato lascia fuori i suoi macro. Qui si rimettono sui pasti che
// restano, cambiando SOLO i grammi degli alimenti che ci sono gia': niente
// alimenti nuovi, verdure e sale uguali. Le regole (decise con Emanuel il
// 04.12.2026, mockup public/mockup-aggiusta-giornata.html):
//
// - Carboidrati: la priorita' e' il peri-workout (lavoro da seduto: lontano
//   dall'allenamento servono meno). Il Post ne regge di piu' (fino a circa
//   +70%) del Pre (circa +30%). Solo quello che avanza va agli altri pasti.
// - Proteine: divise sui pasti normali e sul Post; carne, pollo o pesce al
//   massimo 250 g a pasto. Se avanza, il Pre prende proteine in polvere fino a
//   50 g di proteine nette nel pasto; il resto va nel pasto in piu'.
// - Grassi: mai nel peri-workout (rallentano la digestione), al massimo ~25 g
//   a pasto.
// - L'Intra non si tocca. I pasti gia' mangiati (con l'ora o una spunta) nemmeno.
// - Quello che non ci sta va in un «pasto in piu'» prima di dormire: isolate +
//   burro di mandorle o di arachidi. Quando c'e', i grassi si dividono anche su
//   di lui (non si riempiono prima i pasti fino a 25 g). Il grasso si puo'
//   cambiare; se non c'e' un burro, l'anteprima chiede quale usare. Si puo' spegnere.
//
// Il calcolo e' puro (prende il diario e restituisce l'anteprima): scrive solo
// `applicaAggiusta`, e solo quando premi Conferma.

import { db, newId, nowISO } from '../db/db'
import { LOCAL_USER_ID } from '../db/seed'
import { macrosFor, type DiaryDay } from '../db/diet'
import type { Food, FoodLog, Macros, Meal } from '../db/schema'

const U = LOCAL_USER_ID

export type Ruolo = 'pre' | 'intra' | 'post' | 'normale'
type Chiave = 'carbs' | 'protein' | 'fat'
export interface Tre { carbs: number; protein: number; fat: number }

export function ruoloPasto(nome: string): Ruolo {
  if (/intra/i.test(nome)) return 'intra'
  if (/\bpre[\s-]?w/i.test(nome) || /pre[\s-]?allen/i.test(nome)) return 'pre'
  if (/\bpost[\s-]?w/i.test(nome) || /post[\s-]?allen/i.test(nome)) return 'post'
  return 'normale'
}

/** Quanto puo' crescere un pasto. */
const TETTO = {
  carboPost: 0.7, // +70% dei suoi carbo
  carboPre: 0.3, // +30%
  carboNormale: 1, // al massimo il doppio
  gFonteProteica: 250, // carne, pollo o pesce: al massimo 250 g a pasto (Emanuel, 04.12)
  protPolverePasto: 50, // Pre-workout e pasti con proteine in polvere: al massimo 50 g di proteine nette
  grassiPasto: 25, // g di grassi in tutto, nel pasto
  grassiExtra: 15, // g di grassi nel pasto in piu' (isolate + burro di mandorle/arachidi)
}
/** Sotto questi grammi quello che resta fuori non vale un pasto in piu'. */
const SOGLIA_EXTRA = { protein: 8, fat: 5 }

export interface RigaAggiustata {
  logId: string; foodId: string; nome: string; per100: Macros; gPrima: number; gDopo: number
  /** verdure, frutta leggera, sale, ricette: si mostrano ma non cambiano */
  fissa: boolean
}
export interface PastoAggiustato {
  mealId: string; nome: string; ruolo: Ruolo
  /** gia' mangiato, o Intra: non si tocca */
  fermo: boolean
  prima: Tre; dopo: Tre
  righe: RigaAggiustata[]
}
export interface RigaExtra { foodId: string; nome: string; per100: Macros; g: number }
export interface Aggiusta {
  saltati: { mealId: string; nome: string; logIds: string[]; fuori: NonNullable<Meal['fuori']> }[]
  /** i macro dei pasti saltati */
  mancano: Tre
  pasti: PastoAggiustato[]
  /** il pasto in piu', se serve e se ci sono gli alimenti per farlo */
  extra: {
    righe: RigaExtra[]; macros: Tre
    /** g di grassi che andrebbero qui ma manca l'alimento: l'anteprima chiede quale usare */
    grassiDaScegliere?: number
  } | null
  /** gli alimenti grassi fra cui scegliere per il pasto in piu' (burri prima) */
  opzioniGrasso: { id: string; nome: string }[]
  /** quello usato adesso, se c'e' */
  grassoId: string | null
  /** la giornata come era scritta: e' il traguardo */
  piano: Tre
  /** il pasto in piu' di un aggiusta di prima: alla conferma si toglie e si rifa' */
  extraVecchio: { mealId: string; logIds: string[] } | null
  /** i totali dopo, con e senza il pasto in piu' */
  dopo: Tre
  dopoConExtra: Tre
}

const zero = (): Tre => ({ carbs: 0, protein: 0, fat: 0 })
const piu = (a: Tre, b: Tre): Tre => ({ carbs: a.carbs + b.carbs, protein: a.protein + b.protein, fat: a.fat + b.fat })
const tre = (m: Tre): Tre => ({ carbs: m.carbs, protein: m.protein, fat: m.fat })
const arrot5 = (g: number) => Math.max(0, Math.round(g / 5) * 5)

/** Di che cosa e' fatto un alimento: il macro che porta piu' calorie. Verdure, frutta leggera e sale: niente. */
function dominante(p: Macros): Chiave | null {
  const c = p.carbs * 4, pr = p.protein * 4, f = p.fat * 9
  const tot = c + pr + f
  if (tot <= 0) return null
  const k: Chiave = f >= c && f >= pr ? 'fat' : pr >= c ? 'protein' : 'carbs'
  if (k !== 'fat' && tot < 45) return null // verdure, ananas, mirtilli: restano come sono
  return k
}

function totaleRighe(righe: RigaAggiustata[], fisse: Tre): Tre {
  return righe.filter((r) => !r.fissa).reduce((s, r) => piu(s, tre(macrosFor(r.per100, r.gDopo))), fisse)
}

/** Riempie fino ai tetti, a parti uguali (o in proporzione al peso): quello che un pasto non regge passa agli altri. */
function dividi(quanto: number, posti: { tetto: number; peso: number }[]): number[] {
  const dato = posti.map(() => 0)
  let resto = quanto
  for (let giro = 0; giro < 6 && resto > 0.5; giro++) {
    const aperti = posti.map((_, i) => i).filter((i) => posti[i].tetto - dato[i] > 0.5)
    if (!aperti.length) break
    const pesi = aperti.reduce((s, i) => s + posti[i].peso, 0) || aperti.length
    let usato = 0
    for (const i of aperti) {
      const parte = resto * ((posti[i].peso || 1) / pesi)
      const d = Math.min(parte, posti[i].tetto - dato[i])
      dato[i] += d; usato += d
    }
    resto -= usato
  }
  return dato
}

/**
 * L'anteprima. `null` quando non c'e' niente da aggiustare: nessun pasto
 * saltato con righe dentro, o nessun pasto rimasto da toccare.
 */
export interface OpzioniAggiusta {
  /** il pasto in piu' acceso (di base si') */
  conExtra?: boolean
  /** gli alimenti della libreria: servono a trovare l'isolate e il burro anche se oggi non ci sono */
  libreria?: Food[]
  /** il grasso scelto per il pasto in piu' */
  grassoId?: string | null
}

const BURRO = /burro (di|d')\s*(mandorle|arachidi)|crema (di|alle) (mandorle|arachidi)|peanut|almond butter/i
const POLVERE = /prote|whey|isola|isopure|casein/i

export function calcolaAggiusta(diario: DiaryDay, opz: OpzioniAggiusta = {}): Aggiusta | null {
  const conExtra = opz.conExtra ?? true
  const saltati = diario.meals.filter((m) => m.meal.saltato && m.entries.length > 0)
  if (!saltati.length) return null

  // Il traguardo e' il piano com'era prima di ogni aggiusta: ogni riga ai suoi
  // grammi di prima (quelle aggiunte da un aggiusta non c'erano), piu' quello
  // che i pasti gia' aggiustati avevano. Cosi' aggiustare dopo il Pasto 1 e poi
  // dopo il Pasto 2 da' lo stesso di saltarli insieme.
  type Voce = DiaryDay['meals'][number]['entries'][number]
  const macroBase = (e: Voce): Tre => {
    const daG = e.log.aggiusta?.daG
    if (daG == null) return tre(e.macros)
    if (daG === 0) return zero()
    return e.log.recipeId || e.log.portions != null ? tre(e.macros) : tre(macrosFor(e.food.per100, daG))
  }
  const basePasto = (m: DiaryDay['meals'][number]) => m.entries.reduce((s, e) => piu(s, macroBase(e)), zero())
  const giaAggiustati = diario.meals.filter((m) => m.meal.aggiustato && m.entries.length === 0)
  // Aggiusti di prima del 04.12.2026 non salvavano `fuori`: li' il traguardo e' la giornata com'e'.
  const piano = giaAggiustati.some((m) => !m.meal.fuori)
    ? diario.meals.reduce((s, m) => piu(s, tre(m.totals)), zero())
    : diario.meals.reduce((s, m) => piu(piu(s, basePasto(m)), m.meal.fuori && m.entries.length === 0 ? tre(m.meal.fuori) : zero()), zero())
  const mancano = saltati.reduce((s, m) => piu(s, basePasto(m)), zero())
  const fuoriDi = (m: DiaryDay['meals'][number]) => ({ ...basePasto(m), cibi: [...new Set(m.entries.filter((e) => !e.log.recipeId).map((e) => e.food.id))] })

  const mangiatoPasto = (m: DiaryDay['meals'][number]) => !!m.meal.ora || m.entries.some((e) => e.log.rsDone)
  // Il pasto in piu' di un aggiusta di prima (non ancora mangiato): si rifa' da capo.
  const vecchio = diario.meals.find((m) => !m.meal.saltato && m.entries.length > 0 && !mangiatoPasto(m)
    && m.entries.every((e) => e.log.aggiusta?.daG === 0))

  type Lav = PastoAggiustato & { base: Tre; fisse: Tre; fonte: Partial<Record<Chiave, RigaAggiustata>> }
  const lav: Lav[] = diario.meals.filter((m) => !m.meal.saltato && m.entries.length > 0 && m !== vecchio).map((m) => {
    const ruolo = ruoloPasto(m.meal.name)
    const fermo = mangiatoPasto(m) || ruolo === 'intra'
    const righe: RigaAggiustata[] = []
    let fisse = zero()
    const fonte: Lav['fonte'] = {}
    for (const e of m.entries) {
      const k = !fermo && !e.log.recipeId && e.log.portions == null ? dominante(e.food.per100) : null
      // Si riparte dai grammi di prima di ogni aggiusta: aggiustare dopo il
      // Pasto 1 e poi dopo il Pasto 2 da' lo stesso di saltarli insieme.
      const daG = e.log.aggiusta?.daG
      const base = k && daG && daG > 0 ? daG : e.log.grams
      const r: RigaAggiustata = { logId: e.log.id, foodId: e.log.foodId, nome: e.food.name, per100: e.food.per100, gPrima: e.log.grams, gDopo: base, fissa: !k }
      righe.push(r)
      if (!k) { fisse = piu(fisse, tre(e.macros)); continue }
      // La fonte di un macro e' la riga che ne porta di piu'.
      const att = fonte[k]
      if (!att || r.per100[k] * r.gDopo > att.per100[k] * att.gDopo) fonte[k] = r
    }
    return { mealId: m.meal.id, nome: m.meal.name, ruolo, fermo, prima: tre(m.totals), dopo: tre(m.totals), base: totaleRighe(righe, fisse), righe, fisse, fonte }
  })
  const vivi = lav.filter((p) => !p.fermo)
  if (!vivi.length) return null

  const ora = (p: Lav) => totaleRighe(p.righe, p.fisse)
  const totale = () => lav.reduce((s, p) => piu(s, ora(p)), zero())
  /** `maxG`: i grammi oltre cui la riga non va; l'arrotondamento a 5 non lo supera. */
  const aggiungi = (p: Lav, k: Chiave, g: number, maxG = Infinity) => {
    const f = p.fonte[k]
    if (!f || g <= 0 || f.per100[k] <= 0) return
    // Sotto i 5 g di differenza la riga resta com'e' (anche se non e' tonda).
    const nuovo = Math.min(arrot5(f.gDopo + g / (f.per100[k] / 100)), Math.floor(maxG / 5) * 5)
    if (nuovo - f.gDopo >= 2.5) f.gDopo = nuovo
  }
  const inPolvere = (r: RigaAggiustata) => r.per100.protein >= 60 && POLVERE.test(r.nome)
  /** Fin dove puo' arrivare la fonte proteica di un pasto, in grammi. */
  const maxProt = (p: Lav): number => {
    const f = p.fonte.protein!
    // Polvere: conta il pasto (proteine nette); carne, pollo, pesce: la porzione.
    if (inPolvere(f) || p.ruolo === 'pre') return f.gDopo + Math.max(0, TETTO.protPolverePasto - ora(p).protein) / (f.per100.protein / 100)
    return Math.max(f.gDopo, TETTO.gFonteProteica)
  }

  // 1) Proteine: pasti normali e Post, poi il Pre in polvere.
  {
    const posti = vivi.filter((p) => (p.ruolo === 'normale' || p.ruolo === 'post') && p.fonte.protein)
    const quanto = piano.protein - totale().protein
    const dato = dividi(quanto, posti.map((p) => {
      const f = p.fonte.protein!
      return { tetto: Math.max(0, (maxProt(p) - f.gDopo) * f.per100.protein / 100), peso: 1 }
    }))
    posti.forEach((p, i) => aggiungi(p, 'protein', dato[i], maxProt(p)))
    const resto = piano.protein - totale().protein
    const pre = vivi.find((p) => p.ruolo === 'pre' && p.fonte.protein)
    if (pre && resto > 3) aggiungi(pre, 'protein', resto, maxProt(pre))
  }

  // 2) Carboidrati: prima il peri-workout (Post piu' del Pre), poi gli altri pasti.
  {
    const peri = vivi.filter((p) => (p.ruolo === 'post' || p.ruolo === 'pre') && p.fonte.carbs)
    let quanto = piano.carbs - totale().carbs
    const dato = dividi(quanto, peri.map((p) => {
      const t = p.base.carbs * (p.ruolo === 'post' ? TETTO.carboPost : TETTO.carboPre)
      return { tetto: t, peso: t }
    }))
    peri.forEach((p, i) => aggiungi(p, 'carbs', dato[i]))
    quanto = piano.carbs - totale().carbs
    // Pochi grammi che avanzano dal peri-workout non valgono un cambio negli altri pasti.
    if (quanto < 5) quanto = 0
    const altri = vivi.filter((p) => p.ruolo === 'normale' && p.fonte.carbs)
    const dato2 = dividi(quanto, altri.map((p) => ({ tetto: p.base.carbs * TETTO.carboNormale, peso: p.base.carbs })))
    altri.forEach((p, i) => aggiungi(p, 'carbs', dato2[i]))
  }

  // Gli alimenti per il pasto in piu': prima quelli di oggi, poi la libreria.
  // Il pasto in piu' vecchio non conta come «oggi»: si sceglie come la prima volta.
  const idFuori = new Set(giaAggiustati.flatMap((m) => m.meal.fuori?.cibi ?? []))
  const cibiOggi = [
    ...diario.meals.filter((m) => m !== vecchio).flatMap((m) => m.entries).filter((e) => !e.log.recipeId).map((e) => e.food),
    ...(opz.libreria ?? []).filter((f) => idFuori.has(f.id)),
  ]
  const cibiVecchio = vecchio?.entries.map((e) => e.food) ?? []
  const tutti = [...new Map([...cibiOggi, ...(opz.libreria ?? []), ...cibiVecchio].map((f) => [f.id, f])).values()]
  const primaOggi = (a: Food, b: Food) => Number(cibiOggi.some((f) => f.id === b.id)) - Number(cibiOggi.some((f) => f.id === a.id))
  const polvere = tutti.filter((f) => f.per100.protein >= 60 && POLVERE.test(f.name))
    .sort((a, b) => primaOggi(a, b) || b.per100.protein - a.per100.protein)[0]
  const grassi = tutti.filter((f) => dominante(f.per100) === 'fat' && f.per100.fat >= 30)
    .sort((a, b) => Number(BURRO.test(b.name)) - Number(BURRO.test(a.name)) || primaOggi(a, b) || a.name.localeCompare(b.name))
  // Il grasso: quello scelto adesso, se no quello del pasto in piu' di prima, se no un burro.
  const grassoVecchio = cibiVecchio.find((f) => grassi.some((g) => g.id === f.id))
  const grasso = (opz.grassoId ? grassi.find((f) => f.id === opz.grassoId) : undefined) ?? grassoVecchio ?? grassi.find((f) => BURRO.test(f.name))

  // Il pasto in piu' serve quando avanzano proteine che i pasti non reggono.
  const restaP0 = piano.protein - totale().protein
  const conIsolate = conExtra && !!polvere && restaP0 >= SOGLIA_EXTRA.protein

  // 3) Grassi: pasti normali e, se c'e', il pasto in piu' — a parti uguali.
  let grassiExtra = 0
  {
    const posti = vivi.filter((p) => p.ruolo === 'normale' && p.fonte.fat)
    const quanto = piano.fat - totale().fat
    const tetti = posti.map((p) => ({ tetto: Math.max(0, TETTO.grassiPasto - ora(p).fat), peso: 1 }))
    if (conIsolate) tetti.push({ tetto: TETTO.grassiExtra, peso: 1 })
    const dato = dividi(quanto, tetti)
    posti.forEach((p, i) => aggiungi(p, 'fat', dato[i]))
    if (conIsolate) grassiExtra = dato[posti.length]
  }

  for (const p of lav) p.dopo = ora(p)
  const dopo = totale()

  // 4) Il pasto in piu': isolate + grasso, oppure solo il grasso che i pasti non reggono.
  let extra: Aggiusta['extra'] = null
  if (conExtra) {
    // Quello che resta dopo l'arrotondamento dei pasti: cosi' i 5 g tondi non si mangiano i grassi.
    const restaG = Math.max(0, piano.fat - dopo.fat)
    grassiExtra = conIsolate ? Math.min(restaG, TETTO.grassiExtra) : restaG
    const righe: RigaExtra[] = []
    let grassiDaScegliere: number | undefined
    let pDalGrasso = 0
    if (grassiExtra >= SOGLIA_EXTRA.fat || (conIsolate && grassiExtra >= 2.5)) {
      if (grasso) {
        const g = arrot5(grassiExtra / (grasso.per100.fat / 100))
        if (g > 0) { righe.push({ foodId: grasso.id, nome: grasso.name, per100: grasso.per100, g }); pDalGrasso = grasso.per100.protein * g / 100 }
      } else grassiDaScegliere = Math.round(grassiExtra)
    }
    const restaP = piano.protein - dopo.protein - pDalGrasso
    if (polvere && conIsolate && restaP >= SOGLIA_EXTRA.protein / 2) {
      const g = arrot5(restaP / (polvere.per100.protein / 100))
      if (g > 0) righe.unshift({ foodId: polvere.id, nome: polvere.name, per100: polvere.per100, g })
    }
    if (righe.length || grassiDaScegliere) {
      extra = { righe, macros: righe.reduce((s2, r2) => piu(s2, tre(macrosFor(r2.per100, r2.g))), zero()), ...(grassiDaScegliere ? { grassiDaScegliere } : {}) }
    }
  }

  return {
    saltati: saltati.map((m) => ({ mealId: m.meal.id, nome: m.meal.name, logIds: m.entries.map((e) => e.log.id), fuori: fuoriDi(m) })),
    mancano, piano,
    extraVecchio: vecchio ? { mealId: vecchio.meal.id, logIds: vecchio.entries.map((e) => e.log.id) } : null,
    pasti: lav.map(({ fisse: _f, fonte: _o, base: _b, ...p }) => p),
    extra, dopo, dopoConExtra: extra ? piu(dopo, extra.macros) : dopo,
    opzioniGrasso: grassi.slice(0, 12).map((f) => ({ id: f.id, nome: f.name })),
    grassoId: extra?.righe.find((x) => x.foodId === grasso?.id) ? grasso!.id : null,
  }
}

/** Per annullare: com'erano le righe e i pasti prima della conferma. */
export interface AnnullaAggiusta {
  righePrima: FoodLog[]; tolte: FoodLog[]; pastiPrima: Meal[]; creati: string[]; pastoCreato?: string
  /** il pasto in piu' di prima, tolto per rifarlo */
  extraTolto?: { meal: Meal; logs: FoodLog[] }
}

/**
 * Conferma: cambia i grammi, toglie dal diario le righe dei pasti saltati (non
 * le hai mangiate) e, se acceso, aggiunge il pasto in piu'. Le righe toccate
 * portano `aggiusta` con i grammi di prima; quelle del coach tengono la sua
 * prescrizione (`rsPlanned`). I pasti saltati restano, vuoti e segnati.
 */
export async function applicaAggiusta(date: string, a: Aggiusta, conExtra: boolean): Promise<AnnullaAggiusta> {
  const ts = nowISO()
  const cambiate = a.pasti.flatMap((p) => p.righe).filter((r) => r.gDopo !== r.gPrima)
  const idSaltati = a.saltati.flatMap((s) => s.logIds)
  const out: AnnullaAggiusta = { righePrima: [], tolte: [], pastiPrima: [], creati: [] }

  await db.transaction('rw', db.foodLogs, db.meals, async () => {
    const vecchie = (await db.foodLogs.bulkGet(cambiate.map((r) => r.logId))).filter((l): l is FoodLog => !!l)
    out.righePrima = vecchie.map((l) => ({ ...l }))
    for (const l of vecchie) {
      const r = cambiate.find((x) => x.logId === l.id)!
      await db.foodLogs.update(l.id, { grams: r.gDopo, aggiusta: { daG: l.aggiusta?.daG ?? l.grams }, updatedAt: ts })
    }

    out.tolte = (await db.foodLogs.bulkGet(idSaltati)).filter((l): l is FoodLog => !!l)
    await db.foodLogs.bulkDelete(idSaltati)

    const pasti = (await db.meals.bulkGet(a.saltati.map((s) => s.mealId))).filter((m): m is Meal => !!m)
    out.pastiPrima = pasti.map((m) => ({ ...m }))
    for (const m of pasti) await db.meals.update(m.id, { aggiustato: true, fuori: a.saltati.find((s) => s.mealId === m.id)?.fuori, updatedAt: ts })

    // Il pasto in piu' di prima esce: i suoi macro sono gia' nel conto, si rifa' qui sotto.
    if (a.extraVecchio) {
      const meal = await db.meals.get(a.extraVecchio.mealId)
      const logs = (await db.foodLogs.bulkGet(a.extraVecchio.logIds)).filter((l): l is FoodLog => !!l)
      if (meal) {
        out.extraTolto = { meal: { ...meal }, logs: logs.map((l) => ({ ...l })) }
        await db.foodLogs.bulkDelete(logs.map((l) => l.id))
        await db.meals.delete(meal.id)
      }
    }

    if (conExtra && a.extra) {
      const tutti = await db.meals.where('date').equals(date).filter((m) => m.userId === U).toArray()
      const mealId = newId()
      await db.meals.add({
        id: mealId, userId: U, createdAt: ts, updatedAt: ts, date, name: 'Pasto in più',
        order: Math.max(0, ...tutti.map((m) => m.order)) + 1,
      })
      const righe: FoodLog[] = a.extra.righe.map((r, i) => ({
        id: newId(), userId: U, createdAt: ts, updatedAt: ts, date, mealId, foodId: r.foodId, grams: r.g, order: i,
        aggiusta: { daG: 0 },
      }))
      await db.foodLogs.bulkAdd(righe)
      out.pastoCreato = mealId
      out.creati = righe.map((r) => r.id)
    }
  })
  return out
}

/** Rimette la giornata com'era prima della conferma. */
export async function annullaAggiusta(x: AnnullaAggiusta): Promise<void> {
  await db.transaction('rw', db.foodLogs, db.meals, async () => {
    if (x.creati.length) await db.foodLogs.bulkDelete(x.creati)
    if (x.pastoCreato) await db.meals.delete(x.pastoCreato)
    if (x.righePrima.length) await db.foodLogs.bulkPut(x.righePrima)
    if (x.tolte.length) await db.foodLogs.bulkPut(x.tolte)
    if (x.pastiPrima.length) await db.meals.bulkPut(x.pastiPrima)
    if (x.extraTolto) {
      await db.meals.put(x.extraTolto.meal)
      if (x.extraTolto.logs.length) await db.foodLogs.bulkPut(x.extraTolto.logs)
    }
  })
}
