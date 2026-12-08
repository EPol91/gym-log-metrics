import { calcolaMuscoli } from '../../src/scores/muscoliCalcolo'
import type { DatiMuscoli } from './muscoli'
import type { DatiEsami, ValoreEsame } from './esami'
import type { Carta } from '../../src/scores/riepilogoSettimana'
import type { DatiAnno, GiornoAnno } from './anno'
import type { DatiCorpo } from './corpoPC'
import { ggmm, ggmmaa } from './motore'

/**
 * Dai file che il Cockpit ha gia' (backup di ETP, archivio CSV, EMATIC) ai
 * dati delle scene. Niente si scrive: solo lettura.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Qualsiasi = any

const perChiave = (righe: Qualsiasi[], k: string) => {
  const m = new Map<string, Qualsiasi[]>()
  for (const r of righe) { if (r.deleted) continue; const v = r[k]; (m.get(v) ?? m.set(v, []).get(v)!).push(r) }
  return m
}
const isoLocale = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** 2b) Serie per muscolo dei 7 giorni prima del backup di ETP (stesso conto dell'app). */
export function muscoliDaBackup(bk: Qualsiasi): DatiMuscoli {
  const d = bk.data ?? bk
  const ora = Date.parse(bk.exportedAt) || Date.now()
  const da = new Date(ora - 63 * 86_400_000).toISOString(), fino = new Date(ora).toISOString()
  const sedute = (d.sessions as Qualsiasi[]).filter((s) => !s.deleted && s.startedAt >= da && s.startedAt <= fino)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  const entries = perChiave(d.exerciseEntries, 'sessionId'), sets = perChiave(d.sets, 'entryId')
  const lette = sedute.map((s) => { const e = entries.get(s.id) ?? []; return { s, entries: e, serie: e.map((x) => sets.get(x.id) ?? []) } })
  const esercizi = new Map((d.exercises as Qualsiasi[]).map((e) => [e.id, e]))
  const oggi = isoLocale(ora), inizio = isoLocale(ora - 6 * 86_400_000)
  return {
    eyebrow: `Allenamento · ${ggmm(inizio)} – ${ggmm(oggi)} · dal backup ETP`,
    quando: `7 giorni al ${ggmm(oggi)}`,
    muscoli: calcolaMuscoli(lette, esercizi, ora),
  }
}

/** Una riga CSV con le virgolette (i campi nota e tag ne hanno). */
export function leggiCsv(testo: string): Record<string, string>[] {
  const righe = testo.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.length)
  const campi = (l: string) => {
    const o: string[] = []; let c = '', q = false
    for (let i = 0; i < l.length; i++) {
      const ch = l[i]
      if (ch === '"') { if (q && l[i + 1] === '"') { c += '"'; i++ } else q = !q; continue }
      if (ch === ',' && !q) { o.push(c); c = ''; continue }
      c += ch
    }
    o.push(c); return o
  }
  const h = campi(righe[0])
  return righe.slice(1).map((l) => { const v = campi(l); return Object.fromEntries(h.map((k, i) => [k, v[i] ?? ''])) })
}

/** I valori degli esami per organo (scena 3 in EMATIC): chiavi di markers_meta. */
const ORGANI_ESAMI: Record<string, string[]> = {
  Sangue: ['ematocrito', 'emoglobina', 'eritrociti'],
  Cuore: ['hdl', 'ldl', 'colesterolo_totale', 'trigliceridi'],
  Fegato: ['gpt', 'got', 'ggt', 'bilirubina'],
  Reni: ['creatinina', 'egfr', 'cistatina_c', 'egfr_cysc'],
  Tiroide: ['tsh', 'ft3', 'ft4'],
}
const numIt = (v: number) => String(v).replace('.', ',')
/**
 * Da localStorage 'ematic_data' di EMATIC: per ogni organo l'ultimo valore di
 * ogni marker, gli ultimi 3 per la riga, fuori range = fuori da ref_min–ref_max
 * (0 e 999 = nessun limite, come li scrive EMATIC). Null se non ci sono esami.
 */
export function esamiDaEmatic(ed: Qualsiasi): DatiEsami | null {
  const meta = ed?.markers_meta ?? {}
  const an = (Array.isArray(ed?.analisi) ? ed.analisi : []).filter((a: Qualsiasi) => a?.markers && /^\d{4}-\d{2}-\d{2}/.test(a.id ?? '')).sort((a: Qualsiasi, b: Qualsiasi) => (a.id < b.id ? -1 : 1))
  if (!an.length) return null
  const ultima = an[an.length - 1].id.slice(0, 10)
  const organi: Record<string, ValoreEsame[]> = {}
  for (const [o, chiavi] of Object.entries(ORGANI_ESAMI)) {
    const val: ValoreEsame[] = []
    for (const k of chiavi) {
      const conV = an.filter((a: Qualsiasi) => typeof a.markers[k] === 'number' && isFinite(a.markers[k]))
      if (!conV.length) continue
      const m = meta[k] ?? {}, ul = conV[conV.length - 1], v: number = ul.markers[k]
      const min = typeof m.ref_min === 'number' && m.ref_min > 0 ? m.ref_min : null
      const max = typeof m.ref_max === 'number' && m.ref_max < 999 ? m.ref_max : null
      const ref = min != null && max != null ? `${numIt(min)}–${numIt(max)}` : min != null ? `> ${numIt(min)}` : max != null ? `< ${numIt(max)}` : '—'
      const id = ul.id.slice(0, 10)
      val.push({
        nome: m.nome_display ?? k, val: numIt(v), unita: m.unita ?? '', ref,
        stato: max != null && v > max ? 'su' : min != null && v < min ? 'giu' : 'ok',
        storia: conV.slice(-3).map((a: Qualsiasi) => a.markers[k] as number),
        data: id !== ultima ? ggmmaa(id) : undefined,
      })
    }
    if (val.length) organi[o] = val
  }
  return Object.keys(organi).length ? { data: ggmmaa(ultima), organi } : null
}

/** Numero della settimana ISO (copia di quella dell'app: quel file legge il database). */
function settimanaIso(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7))
  return Math.ceil(((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7)
}
const sposta = (iso: string, n: number) => { const t = new Date(iso + 'T12:00:00'); t.setDate(t.getDate() + n); return isoLocale(t.getTime()) }
const GG = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab']
const nume = (x: string | undefined) => { const v = Number(String(x ?? '').replace(',', '.')); return x != null && x !== '' && isFinite(v) ? v : null }
const mediaDi = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)

/**
 * Le serie di lavoro dei pesi da allenamenti.csv: niente riscaldamento, niente
 * cardio (righe senza ripetizioni). La stessa seduta puo' esserci due volte (il
 * tuo log in ETP e la copia di RS): nei giorni con righe di ETP si tengono solo quelle.
 */
function serieLavoro(csv: string | null) {
  const A0 = (csv ? leggiCsv(csv) : []).filter((r) => r.riscaldamento !== 'si' && r.data && r.seduta !== 'cardio' && (nume(r.reps) ?? 0) > 0)
  const conEtp = new Set(A0.filter((r) => r.fonte === 'etp').map((r) => r.data))
  return A0.filter((r) => !conEtp.has(r.data) || r.fonte === 'etp')
}

export interface InCarte {
  /** 'AAAA-Wnn', dal (lunedi') e al (domenica) come nel reportino */
  settimana: string; dal: string; al: string
  giorni: string | null; allenamenti: string | null
  /** le risposte del check-in (reportino.risposte) */
  risposte: Qualsiasi
  riga?: string
}
/**
 * 7b) Le carte della settimana del check-in: peso (giorni.csv), dieta (le tue
 * risposte del check-in), allenamento (allenamenti.csv: serie per seduta,
 * record = e1RM migliore di sempre per quell'esercizio, volume contro la
 * settimana prima), sonno (giorni.csv, WHOOP). Una carta senza dati non c'e'.
 */
export function carteDaCheckin(d: InCarte): Carta[] {
  const n = Number(d.settimana.slice(6)), lun = d.dal, dom = d.al
  const carte: Carta[] = [{ k: 'apertura', settimana: n, periodo: `${ggmm(lun)} – ${ggmm(dom)}.${dom.slice(0, 4)}` }]
  const G = d.giorni ? leggiCsv(d.giorni) : []

  // Peso: la media di ogni settimana, le ultime 8 (fino a quella del check-in).
  const pesi = Array.from({ length: 8 }, (_, i) => {
    const l = sposta(lun, -7 * (7 - i)), f = sposta(l, 6)
    const v = mediaDi(G.filter((r) => r.data >= l && r.data <= f).flatMap((r) => { const p = nume(r.peso); return p == null ? [] : [p] }))
    return { sett: settimanaIso(l), kg: v == null ? null : Math.round(v * 10) / 10 }
  })
  const ora = pesi[7].kg, prima = pesi[6].kg
  if (ora != null) carte.push({ k: 'corpo', pesi, media: ora, delta: prima != null ? Math.round((ora - prima) * 10) / 10 : null })

  // Dieta: quello che hai confermato nel check-in.
  const pct = nume(d.risposte?.dieta?.pct)
  if (pct != null) {
    const fu = nume(d.risposte?.pasti?.n)
    carte.push({ k: 'anello', aderenza: Math.round(pct), precisione: null, extra: 0, sostituzioni: 0, fuori: fu ?? undefined })
  }

  // Allenamento.
  const A = serieLavoro(d.allenamenti)
  const e1 = (r: Record<string, string>) => { const kg = nume(r.kg), rp = nume(r.reps); return kg != null && rp != null && kg > 0 && rp > 0 ? kg * (1 + rp / 30) : 0 }
  const vol = (rr: Record<string, string>[]) => rr.reduce((t, r) => t + (nume(r.kg) ?? 0) * (nume(r.reps) ?? 0), 0)
  const questa = A.filter((r) => r.data >= lun && r.data <= dom)
  if (questa.length) {
    const sedute = new Map<string, Record<string, string>[]>()
    for (const r of questa) { const k = `${r.data}|${r.seduta}`; (sedute.get(k) ?? sedute.set(k, []).get(k)!).push(r) }
    const righe = [...sedute.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, rr]) => {
      const data = k.slice(0, 10)
      const record = [...new Set(rr.map((r) => r.esercizio))].some((es) => {
        const ora = Math.max(...rr.filter((r) => r.esercizio === es).map(e1))
        const prima = A.filter((r) => r.esercizio === es && r.data < data).map(e1)
        return prima.length > 0 && ora > Math.max(...prima)
      })
      return { giorno: GG[new Date(data + 'T12:00:00').getDay()], serie: rr.length, record }
    })
    const vPrima = vol(A.filter((r) => r.data >= sposta(lun, -7) && r.data < lun))
    carte.push({
      k: 'barre', sedute: righe, serie: righe.reduce((t, s) => t + s.serie, 0),
      volume: vPrima > 0 ? Math.round((vol(questa) / vPrima - 1) * 100) : null,
      record: righe.filter((s) => s.record).length,
    })
  }

  // Sonno: le notti di WHOOP, con la linea delle 6 ore.
  const notti = Array.from({ length: 7 }, (_, i) => sposta(lun, i)).filter((g) => g <= dom)
    .map((g) => ({ giorno: GG[new Date(g + 'T12:00:00').getDay()], ore: nume(G.find((r) => r.data === g)?.sonno_h) }))
  const ore = notti.flatMap((x) => (x.ore == null ? [] : [x.ore]))
  if (ore.length) carte.push({ k: 'notti', notti, media: mediaDi(ore)!, corte: ore.filter((h) => h < 6).length })

  carte.push({ k: 'fine', settimana: n, riga: d.riga })
  return carte
}

/**
 * 8) Il nastro dell'anno: dal 1° gennaio all'ultimo giorno dell'archivio (mai
 * oltre oggi). Sonno e passi da giorni.csv, serie e seduta da allenamenti.csv.
 */
export function annoDaArchivio(giorni: string | null, allenamenti: string | null, oggi = isoLocale(Date.now())): DatiAnno | null {
  const G = (giorni ? leggiCsv(giorni) : []).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.data) && r.data <= oggi)
  if (!G.length) return null
  const ultimo = G.reduce((m, r) => (r.data > m ? r.data : m), G[0].data), anno = Number(ultimo.slice(0, 4))
  const perData = new Map(G.map((r) => [r.data, r]))
  const sedute = new Map<string, { serie: number; nomi: Set<string> }>()
  for (const r of serieLavoro(allenamenti)) {
    if (!r.data.startsWith(String(anno))) continue
    const x = sedute.get(r.data) ?? sedute.set(r.data, { serie: 0, nomi: new Set() }).get(r.data)!
    x.serie++; x.nomi.add(r.seduta)
  }
  const out: GiornoAnno[] = []
  for (let g = `${anno}-01-01`; g <= ultimo; g = sposta(g, 1)) {
    const r = perData.get(g), x = sedute.get(g)
    out.push({ data: g, sonno: nume(r?.sonno_h), passi: nume(r?.passi), serie: x?.serie ?? 0, seduta: x ? [...x.nomi].join(' + ') : '' })
  }
  return { anno, giorni: out }
}

/** 1) Le misure del corpo dal backup di ETP (le stesse della schermata Corpo dell'app). */
export function corpoDaBackup(bk: Qualsiasi): DatiCorpo {
  const d = bk.data ?? bk
  return { righe: (Array.isArray(d.bodyMeasurements) ? d.bodyMeasurements : []).filter((r: Qualsiasi) => r && !r.deleted && typeof r.date === 'string') }
}
