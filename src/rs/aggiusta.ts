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
// - Grassi: di regola non nel peri-workout, al massimo ~25 g a pasto. Se cosi'
//   ne restano fuori 5 g o piu' (con due pasti saltati la giornata ON finiva a
//   66 g su 81) il conto si rifa' coi limiti alti decisi con Emanuel il
//   30.12.2026, in quest'ordine: il pasto in piu' fino a 50 g di burro; il Pre
//   con 10 g di burro di mandorle o di mandorle, se resta sotto gli 8 g di
//   grassi in tutto; la cena post-workout prende quello che manca ancora.
// - La cena post-workout sta sempre sotto i 20 g di grassi IN TUTTO IL PASTO,
//   non solo dalla sua fonte: se crescendo la carne li passa, scende l'olio.
// - Il traguardo e' l'obiettivo del giorno, non la somma dei pasti scritti (che
//   per gli arrotondamenti gli sta qualche grammo sotto). Se quello che hai
//   scritto e' lontano dall'obiettivo (giornata compilata a meta', un pranzo
//   fuori) vale la somma dei pasti: qui si rimette quello che e' saltato, non si
//   riscrive la giornata.
// - Con due o piu' pasti saltati i grassi si fermano a quelli della giornata ON
//   (`grassiMax`): nella HIGH quelli in piu' diventano carbo, a parita' di
//   calorie. Vanno nel Pre fino a 150 g di corn flakes, poi nelle ciclodestrine
//   dell'Intra fino a 30 g, poi nei pasti normali; la cena no, e' gia' grande.
// - Per il resto l'Intra non si tocca. I pasti gia' mangiati (con l'ora o una
//   spunta) nemmeno.
// - Quello che non ci sta va in un «pasto in piu'» prima di dormire: isolate +
//   burro di mandorle o di arachidi, e un carbo di oggi se i carbo avanzano.
//   Quando c'e', i grassi si dividono anche su di lui (non si riempiono prima i
//   pasti fino a 25 g). Il grasso si puo' cambiare; se non c'e' un burro,
//   l'anteprima chiede quale usare. Si puo' spegnere.
// - Con tanti pasti saltati (Emanuel, 10.12.2026) i pasti in piu' sono al
//   massimo due (pomeriggio e prima di dormire), ognuno come un pasto normale:
//   isolate fino a 50 g di proteine nette, carbo fino a ~60 g (solo dopo il
//   peri-workout e i pasti normali), grassi fino a 25 g. Priorita' proteine,
//   poi carbo, poi grassi; quello che non ci sta resta fuori e si vede.
//
// Il calcolo e' puro (prende il diario e restituisce l'anteprima): scrive solo
// `applicaAggiusta`, e solo quando premi Conferma.

import { db, newId, nowISO } from '../db/db'
import { LOCAL_USER_ID } from '../db/seed'
import { macrosFor, type DiaryDay } from '../db/diet'
import type { Food, FoodLog, Macros, Meal, NutritionContext } from '../db/schema'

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
  // Ogni pasto in piu' e' un pasto normale (Emanuel, 10.12.2026):
  protExtra: 50, // g di proteine nette dall'isolate
  carboExtra: 60, // g di carbo
  grassiExtra: 25, // g di grassi
  pastiExtra: 2, // al massimo: pomeriggio e prima di dormire
  // Solo quando coi limiti qui sopra i grassi non ci stanno (Emanuel, 30.12.2026):
  grassiExtraAlto: 30, // g di grassi nel pasto in piu'…
  gGrassoExtra: 50, // …con al massimo 50 g di burro
  gGrassoPre: 10, // g di burro di mandorle (o mandorle) nel Pre…
  grassiPre: 8, // …se il pasto resta sotto questi grammi di grassi
  grassiPost: 20.49, // g di grassi in tutto nella cena post-workout: 20, arrotondati
  // Solo quando i grassi diventano carbo:
  gCarboPre: 150, // g di corn flakes nel Pre
  gIntra: 30, // g di ciclodestrine
}
/** Oltre questo scarto (calorie) fra i pasti scritti e l'obiettivo, vale la somma dei pasti. */
const SCARTO_OBIETTIVO = 0.15
/** Sotto questi grammi quello che resta fuori non vale un pasto in piu'. */
export const SOGLIA_EXTRA = { protein: 8, carbs: 10, fat: 5 }

export interface RigaAggiustata {
  logId: string; foodId: string; nome: string; per100: Macros; gPrima: number; gDopo: number
  /** verdure, frutta leggera, sale, ricette: si mostrano ma non cambiano */
  fissa: boolean
  /** il grasso messo nel Pre dall'aggiusta: nel piano non c'era. Senza `logId` la riga e' ancora da scrivere */
  aggiunta?: boolean
}
export interface PastoAggiustato {
  mealId: string; nome: string; ruolo: Ruolo
  /** gia' mangiato, o Intra: non si tocca */
  fermo: boolean
  prima: Tre; dopo: Tre
  righe: RigaAggiustata[]
}
export interface RigaExtra { foodId: string; nome: string; per100: Macros; g: number }
export interface PastoExtra { quando: 'pomeriggio' | 'sera'; righe: RigaExtra[]; macros: Tre }
export interface Aggiusta {
  saltati: { mealId: string; nome: string; logIds: string[]; fuori: NonNullable<Meal['fuori']> }[]
  /** i macro dei pasti saltati */
  mancano: Tre
  pasti: PastoAggiustato[]
  /** i pasti in piu' (uno o due), se servono e se ci sono gli alimenti per farli */
  extra: {
    pasti: PastoExtra[]; macros: Tre
    /** g di grassi che andrebbero qui ma manca l'alimento: l'anteprima chiede quale usare */
    grassiDaScegliere?: number
  } | null
  /** gli alimenti grassi fra cui scegliere per il pasto in piu' (burri prima) */
  opzioniGrasso: { id: string; nome: string }[]
  /** quello usato adesso, se c'e' */
  grassoId: string | null
  /** il traguardo: l'obiettivo del giorno, o la giornata com'era scritta (vedi `daObiettivo`) */
  piano: Tre
  daObiettivo: boolean
  /** i grassi fermati a quelli della giornata ON, e i carbo che ne prendono il posto */
  grassiFissi: { da: number; a: number; carbo: number } | null
  /** il grasso aggiunto nel Pre e fra cosa si puo' scegliere; null se non serve */
  grassoPre: { id: string; opzioni: { id: string; nome: string }[] } | null
  /** i pasti in piu' di un aggiusta di prima: alla conferma si tolgono e si rifanno */
  extraVecchi: { mealId: string; logIds: string[] }[]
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
  // Latte di mandorla, verdure miste, latte: pochi grassi per 100 g. Usarli per i grassi vuol dire litri (10.12.2026).
  if (k === 'fat' && p.fat < 5) return null
  return k
}

const kcalDi = (t: Tre) => t.carbs * 4 + t.protein * 4 + t.fat * 9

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
 * saltato con righe dentro.
 */
export interface OpzioniAggiusta {
  /** il pasto in piu' acceso (di base si') */
  conExtra?: boolean
  /** gli alimenti della libreria: servono a trovare l'isolate e il burro anche se oggi non ci sono */
  libreria?: Food[]
  /** il grasso scelto per il pasto in piu' */
  grassoId?: string | null
  /** il grasso scelto per il Pre (burro di mandorle o mandorle) */
  grassoPreId?: string | null
  /** l'obiettivo di quel giorno */
  obiettivo?: Tre | null
  /** con due o piu' pasti saltati i grassi non passano questi grammi (quelli della giornata ON) */
  grassiMax?: number | null
  /** la giornata e' gia' aggiustata e un pasto e' cambiato: si rifa' il conto senza pasti saltati nuovi */
  rifai?: boolean
}

const BURRO = /burro (di|d')\s*(mandorle|arachidi)|crema (di|alle) (mandorle|arachidi)|peanut|almond butter/i
const BURRO_MANDORLE = /(burro (di|d')|crema (di|alle))\s*mandorl|almond butter/i
const MANDORLE = /^mandorl/i
const POLVERE = /prote|whey|isola|isopure|casein/i

export function calcolaAggiusta(diario: DiaryDay, opz: OpzioniAggiusta = {}): Aggiusta | null {
  const a = calcola(diario, opz, false)
  if (!a) return null
  // Quelli che aspettano solo la scelta dell'alimento il posto ce l'hanno gia'.
  const fuori = a.piano.fat - a.dopoConExtra.fat - (a.extra?.grassiDaScegliere ?? 0)
  return fuori >= SOGLIA_EXTRA.fat ? calcola(diario, opz, true) : a
}

/** `grassiAlti`: il secondo giro, coi limiti dei grassi piu' alti. */
function calcola(diario: DiaryDay, opz: OpzioniAggiusta, grassiAlti: boolean): Aggiusta | null {
  const conExtra = opz.conExtra ?? true
  const saltati = diario.meals.filter((m) => m.meal.saltato && m.entries.length > 0)
  const giaAggiustati = diario.meals.filter((m) => m.meal.aggiustato && m.entries.length === 0)
  if (!saltati.length && !(opz.rifai && giaAggiustati.length)) return null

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
  // Aggiusti di prima del 04.12.2026 non salvavano `fuori`: li' il traguardo e' la giornata com'e'.
  const scritto = giaAggiustati.some((m) => !m.meal.fuori)
    ? diario.meals.reduce((s, m) => piu(s, tre(m.totals)), zero())
    : diario.meals.reduce((s, m) => piu(piu(s, basePasto(m)), m.meal.fuori && m.entries.length === 0 ? tre(m.meal.fuori) : zero()), zero())
  const ob = opz.obiettivo
  const daObiettivo = !!ob && kcalDi(ob) > 0 && Math.abs(kcalDi(scritto) - kcalDi(ob)) <= kcalDi(ob) * SCARTO_OBIETTIVO
  const piano = daObiettivo ? tre(ob!) : scritto
  // Due o piu' pasti saltati: i grassi oltre quelli della giornata ON diventano carbo.
  let grassiFissi: Aggiusta['grassiFissi'] = null
  if (opz.grassiMax && [...saltati, ...giaAggiustati].filter((m) => ruoloPasto(m.meal.name) === 'normale').length >= 2) {
    // Mai sotto quelli che nei pasti rimasti ci sono gia'.
    const restano = diario.meals.filter((m) => !m.meal.saltato).reduce((s, m) => s + basePasto(m).fat, 0)
    const a = Math.max(opz.grassiMax, Math.round(restano))
    if (piano.fat - a >= 1) {
      grassiFissi = { da: piano.fat, a, carbo: Math.round((piano.fat - a) * 9 / 4) }
      piano.fat = a
      piano.carbs += grassiFissi.carbo
    }
  }
  const mancano = saltati.reduce((s, m) => piu(s, basePasto(m)), zero())
  const fuoriDi = (m: DiaryDay['meals'][number]) => ({ ...basePasto(m), cibi: [...new Set(m.entries.filter((e) => !e.log.recipeId).map((e) => e.food.id))] })

  const mangiatoPasto = (m: DiaryDay['meals'][number]) => !!m.meal.ora || m.entries.some((e) => e.log.rsDone)
  // I pasti in piu' di un aggiusta di prima (non ancora mangiati): si rifanno da capo.
  const vecchi = diario.meals.filter((m) => !m.meal.saltato && m.entries.length > 0 && !mangiatoPasto(m)
    && m.entries.every((e) => e.log.aggiusta?.daG === 0))

  type Lav = PastoAggiustato & { base: Tre; fisse: Tre; fonte: Partial<Record<Chiave, RigaAggiustata>> }
  const lav: Lav[] = diario.meals.filter((m) => !m.meal.saltato && m.entries.length > 0 && !vecchi.includes(m)).map((m) => {
    const ruolo = ruoloPasto(m.meal.name)
    const fermo = mangiatoPasto(m)
    const righe: RigaAggiustata[] = []
    let fisse = zero()
    const fonte: Lav['fonte'] = {}
    for (const e of m.entries) {
      // Il grasso messo nel Pre da un aggiusta di prima: si riparte senza, e se serve torna.
      if (!fermo && ruolo === 'pre' && e.log.aggiusta?.daG === 0) {
        righe.push({ logId: e.log.id, foodId: e.log.foodId, nome: e.food.name, per100: e.food.per100, gPrima: e.log.grams, gDopo: 0, fissa: false, aggiunta: true })
        continue
      }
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
  // Anche senza pasti da toccare (tutti saltati o gia' mangiati) restano i pasti in piu'.

  const ora = (p: Lav) => totaleRighe(p.righe, p.fisse)
  const totale = () => lav.reduce((s, p) => piu(s, ora(p)), zero())
  /** `maxG`: i grammi oltre cui la riga non va; l'arrotondamento (a 5, l'olio della cena a 1) non lo supera. */
  const aggiungi = (p: Lav, k: Chiave, g: number, maxG = Infinity, minimo = 2.5, passo = 5) => {
    const f = p.fonte[k]
    if (!f || g <= 0 || f.per100[k] <= 0) return
    // Sotto i 5 g di differenza la riga resta com'e' (anche se non e' tonda).
    const nuovo = Math.min(Math.round((f.gDopo + g / (f.per100[k] / 100)) / passo) * passo, Math.floor(maxG / passo) * passo)
    if (nuovo - f.gDopo >= minimo) f.gDopo = nuovo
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
    let quanto = piano.carbs - (grassiFissi?.carbo ?? 0) - totale().carbs
    const dato = dividi(quanto, peri.map((p) => {
      const t = p.base.carbs * (p.ruolo === 'post' ? TETTO.carboPost : TETTO.carboPre)
      return { tetto: t, peso: t }
    }))
    peri.forEach((p, i) => aggiungi(p, 'carbs', dato[i]))
    quanto = piano.carbs - (grassiFissi?.carbo ?? 0) - totale().carbs
    // Pochi grammi che avanzano dal peri-workout non valgono un cambio negli altri pasti.
    if (quanto < 5) quanto = 0
    const altri = vivi.filter((p) => p.ruolo === 'normale' && p.fonte.carbs)
    const dato2 = dividi(quanto, altri.map((p) => ({ tetto: p.base.carbs * TETTO.carboNormale, peso: p.base.carbs })))
    altri.forEach((p, i) => aggiungi(p, 'carbs', dato2[i]))

    // I carbo che prendono il posto dei grassi: Pre, Intra, poi i pasti normali.
    if (grassiFissi) {
      const resta = () => piano.carbs - totale().carbs
      const fino = (p: Lav, tetto: number) => p.fonte.carbs!.gDopo + Math.max(0, tetto - ora(p).carbs) / (p.fonte.carbs!.per100.carbs / 100)
      const pre = vivi.find((p) => p.ruolo === 'pre' && p.fonte.carbs)
      if (pre) aggiungi(pre, 'carbs', resta(), Math.min(fino(pre, pre.base.carbs * (1 + TETTO.carboPre)), Math.max(TETTO.gCarboPre, pre.fonte.carbs!.gDopo)))
      const intra = vivi.find((p) => p.ruolo === 'intra' && p.fonte.carbs)
      if (intra) aggiungi(intra, 'carbs', resta(), Math.max(TETTO.gIntra, intra.fonte.carbs!.gDopo))
      const dato3 = dividi(resta(), altri.map((p) => ({ tetto: Math.max(0, p.base.carbs * (1 + TETTO.carboNormale) - ora(p).carbs), peso: p.base.carbs })))
      altri.forEach((p, i) => aggiungi(p, 'carbs', dato3[i]))
    }
  }

  // Gli alimenti per i pasti in piu': prima quelli di oggi, poi la libreria.
  // I pasti in piu' vecchi non contano come «oggi»: si sceglie come la prima volta.
  const idFuori = new Set(giaAggiustati.flatMap((m) => m.meal.fuori?.cibi ?? []))
  const cibiOggi = [
    ...diario.meals.filter((m) => !vecchi.includes(m)).flatMap((m) => m.entries).filter((e) => !e.log.recipeId).map((e) => e.food),
    ...(opz.libreria ?? []).filter((f) => idFuori.has(f.id)),
  ]
  const cibiVecchio = vecchi.flatMap((m) => m.entries.map((e) => e.food))
  const tutti = [...new Map([...cibiOggi, ...(opz.libreria ?? []), ...cibiVecchio].map((f) => [f.id, f])).values()]
  const primaOggi = (a: Food, b: Food) => Number(cibiOggi.some((f) => f.id === b.id)) - Number(cibiOggi.some((f) => f.id === a.id))
  const polvere = tutti.filter((f) => f.per100.protein >= 60 && POLVERE.test(f.name))
    .sort((a, b) => primaOggi(a, b) || b.per100.protein - a.per100.protein)[0]
  const grassi = tutti.filter((f) => dominante(f.per100) === 'fat' && f.per100.fat >= 30)
    .sort((a, b) => Number(BURRO.test(b.name)) - Number(BURRO.test(a.name)) || primaOggi(a, b) || a.name.localeCompare(b.name))
  // Il grasso: quello scelto adesso, se no quello del pasto in piu' di prima, se no un burro.
  const grassoVecchio = cibiVecchio.find((f) => grassi.some((g) => g.id === f.id))
  const grasso = (opz.grassoId ? grassi.find((f) => f.id === opz.grassoId) : undefined) ?? grassoVecchio ?? grassi.find((f) => BURRO.test(f.name))
  // Il carbo: uno che c'e' gia' oggi. Prima quelli dei pasti saltati (era li' che
  // l'avresti mangiato), poi i pasti normali, poi il peri-workout; mai l'Intra.
  const rangoCarbo = (id: string) => {
    for (const [k, gruppo] of [[0, saltati], [1, diario.meals.filter((m) => ruoloPasto(m.meal.name) === 'normale')], [2, diario.meals.filter((m) => /pre|post/.test(ruoloPasto(m.meal.name)))]] as const)
      if (gruppo.some((m) => m.entries.some((e) => e.food.id === id && !e.log.recipeId))) return k
    return 9
  }
  const carbo = [...new Map(cibiOggi.map((f) => [f.id, f])).values()]
    .filter((f) => dominante(f.per100) === 'carbs' && f.per100.carbs >= 15 && rangoCarbo(f.id) < 9)
    .sort((a, b) => rangoCarbo(a.id) - rangoCarbo(b.id) || b.per100.carbs - a.per100.carbs)[0]

  // Il grasso del Pre: quello scelto adesso, se no quello di prima, se no il burro di mandorle.
  const preVivo = vivi.find((p) => p.ruolo === 'pre')
  const idPreVecchio = preVivo?.righe.find((r) => r.aggiunta)?.foodId
  const daPre = [
    tutti.filter((f) => BURRO_MANDORLE.test(f.name) && f.per100.fat >= 30).sort(primaOggi)[0],
    tutti.filter((f) => MANDORLE.test(f.name) && f.per100.fat >= 40).sort(primaOggi)[0],
  ].filter((f): f is Food => !!f)
  const grassoPre = tutti.find((f) => f.id === opz.grassoPreId) ?? tutti.find((f) => f.id === idPreVecchio) ?? daPre[0]
  let messoNelPre = false

  // Quanti pasti in piu': quelli che servono a proteine e carbo, mai piu' di due.
  // I grassi da soli ne fanno uno al massimo (sono i primi a restare fuori).
  const restaP0 = piano.protein - totale().protein
  const restaC0 = piano.carbs - totale().carbs
  const conIsolate = conExtra && !!polvere && restaP0 >= SOGLIA_EXTRA.protein
  const conCarbo = conExtra && !!carbo && restaC0 >= SOGLIA_EXTRA.carbs
  let nExtra = Math.min(TETTO.pastiExtra, Math.max(
    conIsolate ? Math.ceil(restaP0 / TETTO.protExtra) : 0,
    conCarbo ? Math.ceil(restaC0 / TETTO.carboExtra) : 0))

  // 3) Grassi: pasti normali e, se ci sono, i pasti in piu' — a parti uguali.
  {
    const posti = vivi.filter((p) => p.ruolo === 'normale' && p.fonte.fat)
    const quanto = piano.fat - totale().fat
    const tetti = posti.map((p) => ({ tetto: Math.max(0, TETTO.grassiPasto - ora(p).fat), peso: 1 }))
    for (let k = 0; k < nExtra; k++) tetti.push({ tetto: TETTO.grassiExtra, peso: 1 })
    const dato = dividi(quanto, tetti)
    // Se i grassi sono tanti contano anche i 2 g che portano l'olio da 18 a 20.
    posti.forEach((p, i) => aggiungi(p, 'fat', dato[i], p.fonte.fat!.gDopo + Math.max(0, TETTO.grassiPasto + 0.49 - ora(p).fat) / (p.fonte.fat!.per100.fat / 100), grassiAlti ? 1 : undefined))
    // Quello che manca ancora, contando un pasto in piu' pieno.
    const inUnExtra = grasso ? Math.min(TETTO.grassiExtraAlto, grasso.per100.fat * TETTO.gGrassoExtra / 100) : TETTO.grassiExtraAlto
    const manca = () => piano.fat - totale().fat - (conExtra ? Math.max(1, nExtra) : 0) * inUnExtra
    if (grassiAlti && preVivo && grassoPre && manca() >= SOGLIA_EXTRA.fat) {
      const g = Math.min(TETTO.gGrassoPre, Math.floor((TETTO.grassiPre - ora(preVivo).fat) / (grassoPre.per100.fat / 100) / 5) * 5)
      if (g > 0) {
        const c = preVivo.righe.find((r) => r.aggiunta && r.foodId === grassoPre.id)
        if (c) c.gDopo = g
        else preVivo.righe.push({ logId: '', foodId: grassoPre.id, nome: grassoPre.name, per100: grassoPre.per100, gPrima: 0, gDopo: g, fissa: false, aggiunta: true })
        messoNelPre = true
      }
    }
    const post = vivi.find((p) => p.ruolo === 'post' && p.fonte.fat)
    if (post) {
      const f = post.fonte.fat!, perG = f.per100.fat / 100, passo = f.per100.fat >= 90 ? 1 : 5
      const oltre = ora(post).fat - TETTO.grassiPost
      if (grassiAlti) aggiungi(post, 'fat', manca(), f.gDopo + Math.max(0, -oltre) / perG, passo === 1 ? 1 : 2.5, passo)
      // La carne cresciuta porta la cena oltre i 20 g: scende l'olio.
      if (oltre > 0 && post.base.fat <= TETTO.grassiPost) f.gDopo = Math.max(0, Math.floor((f.gDopo - oltre / perG) / passo) * passo)
    }
  }

  for (const p of lav) {
    p.dopo = ora(p)
    // L'Intra che non cambia si mostra come i pasti fermi.
    if (p.ruolo === 'intra' && p.righe.every((r) => r.gDopo === r.gPrima)) p.fermo = true
  }
  const dopo = totale()

  // 4) I pasti in piu': quello che resta dopo l'arrotondamento dei pasti (cosi' i
  //    5 g tondi non si mangiano niente), diviso in parti uguali e coi tetti di un pasto.
  let extra: Aggiusta['extra'] = null
  if (conExtra) {
    const restaG = Math.max(0, piano.fat - dopo.fat)
    if (!nExtra && restaG >= SOGLIA_EXTRA.fat) nExtra = 1
    const pasti: PastoExtra[] = []
    let grassiDaScegliere: number | undefined
    if (nExtra) {
      const riga = (f: Food, g: number): RigaExtra => ({ foodId: f.id, nome: f.name, per100: f.per100, g })
      const tettoG = grassiAlti ? TETTO.grassiExtraAlto : TETTO.grassiExtra
      const fatTot = Math.min(restaG, tettoG * nExtra)
      const cTot = conCarbo ? Math.min(Math.max(0, piano.carbs - dopo.carbs), TETTO.carboExtra * nExtra) : 0
      if (!grasso && fatTot >= SOGLIA_EXTRA.fat) grassiDaScegliere = Math.round(fatTot)
      // In ogni pasto in piu': grammi a 5, ma mai oltre il tetto del pasto.
      const da = (f: Food | undefined, g: number, k: Chiave) => f ? f.per100[k] * g / 100 : 0
      const fino = (x: number, per100: number, tetto: number) => Math.min(arrot5(x / (per100 / 100)), Math.floor(tetto / (per100 / 100) / 5) * 5)
      const perC = cTot / nExtra, perG = fatTot / nExtra, perP = Math.max(0, piano.protein - dopo.protein) / nExtra
      const gCarbo = carbo && perC >= 5 ? fino(perC, carbo.per100.carbs, TETTO.carboExtra) : 0
      // Il grasso e le proteine che portano gli altri alimenti del pasto non si chiedono due volte.
      const grassoG = (gPolv: number) => {
        const x = perG - da(carbo, gCarbo, 'fat') - da(polvere, gPolv, 'fat')
        if (!grasso || x < (conIsolate || conCarbo ? 2.5 : SOGLIA_EXTRA.fat)) return 0
        const g = fino(x, grasso.per100.fat, tettoG - da(carbo, gCarbo, 'fat') - da(polvere, gPolv, 'fat'))
        // Non oltre i 50 g di burro (un alimento meno grasso tiene il suo limite di sempre).
        return grassiAlti ? Math.min(g, Math.max(TETTO.gGrassoExtra, fino(Infinity, grasso.per100.fat, TETTO.grassiExtra))) : g
      }
      const polvereG = (gGr: number) => {
        const x = Math.min(TETTO.protExtra, perP - da(carbo, gCarbo, 'protein') - da(grasso, gGr, 'protein'))
        return polvere && conIsolate && x >= SOGLIA_EXTRA.protein / 2 ? fino(x, polvere.per100.protein, TETTO.protExtra) : 0
      }
      const gPolvere = polvereG(grassoG(0))
      const gGrasso = grassoG(gPolvere)
      for (let k = 0; k < nExtra; k++) {
        const righe: RigaExtra[] = []
        if (gPolvere) righe.push(riga(polvere!, gPolvere))
        if (gCarbo) righe.push(riga(carbo!, gCarbo))
        if (gGrasso) righe.push(riga(grasso!, gGrasso))
        if (righe.length) pasti.push({ quando: nExtra > 1 && k === 0 ? 'pomeriggio' : 'sera', righe, macros: righe.reduce((s2, r2) => piu(s2, tre(macrosFor(r2.per100, r2.g))), zero()) })
      }
    }
    if (pasti.length || grassiDaScegliere) {
      extra = { pasti, macros: pasti.reduce((s2, p) => piu(s2, p.macros), zero()), ...(grassiDaScegliere ? { grassiDaScegliere } : {}) }
    }
  }

  return {
    saltati: saltati.map((m) => ({ mealId: m.meal.id, nome: m.meal.name, logIds: m.entries.map((e) => e.log.id), fuori: fuoriDi(m) })),
    mancano, piano, daObiettivo, grassiFissi,
    grassoPre: messoNelPre ? { id: grassoPre!.id, opzioni: [...new Map([...daPre, grassoPre!].map((x) => [x.id, { id: x.id, nome: x.name }])).values()] } : null,
    extraVecchi: vecchi.map((m) => ({ mealId: m.meal.id, logIds: m.entries.map((e) => e.log.id) })),
    pasti: lav.map(({ fisse: _f, fonte: _o, base: _b, ...p }) => p),
    extra, dopo, dopoConExtra: extra ? piu(dopo, extra.macros) : dopo,
    opzioniGrasso: grassi.slice(0, 12).map((f) => ({ id: f.id, nome: f.name })),
    grassoId: extra?.pasti.some((p) => p.righe.some((x) => x.foodId === grasso?.id)) ? grasso!.id : null,
  }
}

/** Per annullare: com'erano le righe e i pasti prima della conferma. */
export interface AnnullaAggiusta {
  righePrima: FoodLog[]; tolte: FoodLog[]; pastiPrima: Meal[]; creati: string[]; pastiCreati: string[]
  /** i pasti in piu' di prima, tolti per rifarli */
  extraTolti: { meal: Meal; logs: FoodLog[] }[]
  /** la giornata com'era, se l'obiettivo e' cambiato (grassi fermati a quelli della ON) */
  giornataPrima?: NutritionContext
}

/**
 * Conferma: cambia i grammi, toglie dal diario le righe dei pasti saltati (non
 * le hai mangiate) e, se acceso, aggiunge i pasti in piu'. Le righe toccate
 * portano `aggiusta` con i grammi di prima; quelle del coach tengono la sua
 * prescrizione (`rsPlanned`). I pasti saltati restano, vuoti e segnati.
 */
export async function applicaAggiusta(date: string, a: Aggiusta, conExtra: boolean): Promise<AnnullaAggiusta> {
  const ts = nowISO()
  const righe = a.pasti.flatMap((p) => p.righe.map((r) => ({ ...r, mealId: p.mealId })))
  const cambiate = righe.filter((r) => r.logId && r.gDopo !== r.gPrima && !(r.aggiunta && r.gDopo === 0))
  const daTogliere = righe.filter((r) => r.logId && r.aggiunta && r.gDopo === 0)
  const nuove = righe.filter((r) => !r.logId && r.gDopo > 0)
  const idSaltati = [...a.saltati.flatMap((s) => s.logIds), ...daTogliere.map((r) => r.logId)]
  const out: AnnullaAggiusta = { righePrima: [], tolte: [], pastiPrima: [], creati: [], pastiCreati: [], extraTolti: [] }

  await db.transaction('rw', db.foodLogs, db.meals, db.nutrition, async () => {
    const vecchie = (await db.foodLogs.bulkGet(cambiate.map((r) => r.logId))).filter((l): l is FoodLog => !!l)
    out.righePrima = vecchie.map((l) => ({ ...l }))
    for (const l of vecchie) {
      const r = cambiate.find((x) => x.logId === l.id)!
      await db.foodLogs.update(l.id, { grams: r.gDopo, aggiusta: { daG: l.aggiusta?.daG ?? l.grams }, updatedAt: ts })
    }

    // Il grasso nel Pre: una riga in piu' in fondo al pasto (`daG: 0`, come nel pasto in piu').
    for (const r of nuove) {
      const nelPasto = await db.foodLogs.where('mealId').equals(r.mealId).toArray()
      const id = newId()
      await db.foodLogs.add({
        id, userId: U, createdAt: ts, updatedAt: ts, date, mealId: r.mealId, foodId: r.foodId, grams: r.gDopo,
        order: Math.max(-1, ...nelPasto.map((l) => l.order)) + 1, aggiusta: { daG: 0 },
      })
      out.creati.push(id)
    }

    out.tolte = (await db.foodLogs.bulkGet(idSaltati)).filter((l): l is FoodLog => !!l)
    await db.foodLogs.bulkDelete(idSaltati)

    const pasti = (await db.meals.bulkGet(a.saltati.map((s) => s.mealId))).filter((m): m is Meal => !!m)
    out.pastiPrima = pasti.map((m) => ({ ...m }))
    for (const m of pasti) await db.meals.update(m.id, { aggiustato: true, fuori: a.saltati.find((s) => s.mealId === m.id)?.fuori, updatedAt: ts })

    // L'obiettivo del giorno segue la scelta: grassi fermi e carbo al loro posto.
    const giorno = await db.nutrition.where('date').equals(date).filter((x) => x.userId === U).first()
    if (giorno && (a.grassiFissi ? a.daObiettivo : giorno.obiettivoAggiustato)) {
      out.giornataPrima = { ...giorno }
      const { obiettivoAggiustato: _v, ...resto } = giorno
      await db.nutrition.put({
        ...resto, updatedAt: ts,
        ...(a.grassiFissi && giorno.dayType ? { obiettivoAggiustato: { tipo: giorno.dayType, targets: { ...tre(a.piano), kcal: Math.round(kcalDi(a.piano)) } } } : {}),
      })
    }

    // I pasti in piu' di prima escono: i loro macro sono gia' nel conto, si rifanno qui sotto.
    for (const v of a.extraVecchi) {
      const meal = await db.meals.get(v.mealId)
      const logs = (await db.foodLogs.bulkGet(v.logIds)).filter((l): l is FoodLog => !!l)
      if (!meal) continue
      out.extraTolti.push({ meal: { ...meal }, logs: logs.map((l) => ({ ...l })) })
      await db.foodLogs.bulkDelete(logs.map((l) => l.id))
      await db.meals.delete(meal.id)
    }

    if (conExtra && a.extra) {
      const tutti = (await db.meals.where('date').equals(date).filter((m) => m.userId === U).toArray()).sort((x, y) => x.order - y.order)
      const ultimo = Math.max(0, ...tutti.map((m) => m.order))
      // Quello del pomeriggio va dopo l'ultimo pasto normale, quello della sera in fondo.
      const normali = tutti.filter((m) => ruoloPasto(m.name) === 'normale')
      for (const p of a.extra.pasti) {
        const mealId = newId()
        const sera = p.quando === 'sera'
        await db.meals.add({
          id: mealId, userId: U, createdAt: ts, updatedAt: ts, date, name: sera ? 'Pasto in più' : 'Pasto in più (pomeriggio)',
          order: sera || !normali.length ? ultimo + (sera ? 1 : 0.5) : normali[normali.length - 1].order + 0.5,
        })
        const righe: FoodLog[] = p.righe.map((r, k) => ({
          id: newId(), userId: U, createdAt: ts, updatedAt: ts, date, mealId, foodId: r.foodId, grams: r.g, order: k,
          aggiusta: { daG: 0 },
        }))
        await db.foodLogs.bulkAdd(righe)
        out.pastiCreati.push(mealId)
        out.creati.push(...righe.map((r) => r.id))
      }
    }
  })
  return out
}

/** Rimette la giornata com'era prima della conferma. */
export async function annullaAggiusta(x: AnnullaAggiusta): Promise<void> {
  await db.transaction('rw', db.foodLogs, db.meals, db.nutrition, async () => {
    if (x.giornataPrima) await db.nutrition.put(x.giornataPrima)
    if (x.creati.length) await db.foodLogs.bulkDelete(x.creati)
    if (x.pastiCreati.length) await db.meals.bulkDelete(x.pastiCreati)
    if (x.righePrima.length) await db.foodLogs.bulkPut(x.righePrima)
    if (x.tolte.length) await db.foodLogs.bulkPut(x.tolte)
    if (x.pastiPrima.length) await db.meals.bulkPut(x.pastiPrima)
    for (const t of x.extraTolti) {
      await db.meals.put(t.meal)
      if (t.logs.length) await db.foodLogs.bulkPut(t.logs)
    }
  })
}
