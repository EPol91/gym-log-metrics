import { impostaFile } from '../../src/ui/3d/base'
import { impostaFontCarte } from '../../src/ui/3d/carte'
import css from './stile.css?raw'
import { muscoli } from './muscoli'
import { esami } from './esami'
import { carte } from './storie'
import { anno } from './anno'
import { corpo } from './corpoPC'
import { muscoliDaBackup, esamiDaEmatic, carteDaCheckin, annoDaArchivio, corpoDaBackup, leggiCsv } from './dati'
import type { Scena3D } from '../../src/ui/3d/base'

/**
 * Le scene 3D del Cockpit (EP_Cockpit_v2_0.html). Il Cockpit gira da file://
 * e offline: three.js e le scene stanno in 3d/cockpit3d.js, i modelli in
 * 3d/f-*.js (caricati solo quando servono). Sorgente: ETP HEALTH,
 * scripts/cockpit3d (node scripts/cockpit3d/build.mjs).
 *
 * Uso: C3D.apri(tipo, elemento, dati) · C3D.chiudi(elemento). Tipi: muscoli (2b, Schede),
 * esami (3, EMATIC), carte (7b, reportino), anno (8, Cruscotto), corpo (1, Check fisico).
 */
const BASE = (document.currentScript as HTMLScriptElement | null)?.src.replace(/[^/]*$/, '') ?? '3d/'
type Finestra = Window & { C3D_FILE?: Record<string, string> }
const w = window as Finestra
const caricati: Record<string, Promise<void>> = {}
const script = (nome: string) => (caricati[nome] ??= new Promise<void>((ok, ko) => {
  const s = document.createElement('script'); s.src = BASE + nome
  s.onload = () => ok(); s.onerror = () => { delete caricati[nome]; s.remove(); ko(new Error('manca ' + nome)) }
  document.head.appendChild(s)
}))
impostaFile(async (nome) => {
  if (!w.C3D_FILE?.[nome]) await script(`f-${nome}.js`)
  return w.C3D_FILE![nome]
})
impostaFontCarte({ testo: "'Space Grotesk', system-ui, sans-serif", num: "Georgia, 'Times New Roman', serif" })

if (!document.getElementById('c3dStile')) {
  const st = document.createElement('style'); st.id = 'c3dStile'; st.textContent = css; document.head.appendChild(st)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Scena = (u: HTMLElement, dati: any) => Promise<Scena3D | null>
const SCENE: Record<string, Scena> = { muscoli, esami, carte, anno, corpo }
const aperte = new Map<HTMLElement, Promise<Scena3D | null>>()

/** Monta una scena nell'elemento (toglie quella che c'era). */
export async function apri(tipo: string, el: HTMLElement, dati: unknown) {
  await chiudi(el)
  el.classList.add('c3d')
  const p = SCENE[tipo](el, dati).catch((e) => { el.innerHTML = `<div class="pc-msg">3D non disponibile: ${String(e?.message ?? e)}</div>`; return null })
  aperte.set(el, p)
  return p
}
/** Smonta la scena (libera la scheda video). */
export async function chiudi(el: HTMLElement) {
  const p = aperte.get(el)
  if (!p) return
  aperte.delete(el)
  const s = await p
  s?.smonta()
  el.innerHTML = ''
}
export const dati = { muscoliDaBackup, esamiDaEmatic, carteDaCheckin, annoDaArchivio, corpoDaBackup, leggiCsv }
export const versione = '2026-12-08'
