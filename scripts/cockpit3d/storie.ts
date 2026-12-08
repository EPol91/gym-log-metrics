import { montaScena } from '../../src/ui/3d/base'
import { DUR, montaCarte } from '../../src/ui/3d/carte'
import type { Carta } from '../../src/scores/riepilogoSettimana'
import { $, guasto } from './motore'

/**
 * 7b) La settimana a carte (mockup approvato), nel Cockpit dopo il check-in:
 * le stesse carte dell'app, come le storie. Clic a destra = avanti, a
 * sinistra = indietro; frecce, spazio = pausa, Esc = chiudi. Tutti numeri tuoi.
 */
export interface DatiCarte { carte: Carta[]; onChiudi?: () => void }

export async function carte(u: HTMLElement, D: DatiCarte) {
  u.classList.add('storie')
  u.innerHTML = `<div class="vista"></div>
    <div class="segmenti">${D.carte.map(() => '<i><b></b></i>').join('')}</div>
    <div class="zone"><div data-z="-1"></div><div data-z="1" style="flex:2"></div></div>
    <button class="x" aria-label="Chiudi" title="Chiudi (Esc)">✕</button>
    <div class="basso"><button class="chip on" id="pausa">❚❚ Pausa</button><button class="chip" id="capo">↺ Da capo</button></div>`
  let s: ReturnType<typeof montaScena>
  try { s = montaScena($('.vista', u), { cam: [0, 0.1, 5.4], target: [0, 0.1, 0], fov: 36 }) } catch { guasto(u, 'Questo PC non mostra il 3D.'); return null }
  const barre = [...u.querySelectorAll<HTMLElement>('.segmenti b')]
  const m = montaCarte(s, D.carte, () => barre)
  const bP = $('#pausa', u)
  const segna = () => { bP.textContent = m.S.gioca ? '❚❚ Pausa' : '▶ Avanti'; bP.classList.toggle('on', m.S.gioca) }
  const pausa = () => {
    m.S.gioca = !m.S.gioca
    // si riparte da dove era arrivata la barra
    if (m.S.gioca) m.S.tI = s.ora() - (parseFloat(barre[m.S.i]?.style.width ?? '0') || 0) / 100 * DUR
    segna()
  }
  const daCapo = () => { m.S.gioca = true; segna(); m.vai(0) }
  bP.addEventListener('click', pausa)
  $('#capo', u).addEventListener('click', daCapo)
  u.querySelectorAll<HTMLElement>('[data-z]').forEach((z) => z.addEventListener('click', () => m.vai(m.S.i + Number(z.dataset.z))))
  $('.x', u).addEventListener('click', () => D.onChiudi?.())
  const tasti = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') m.vai(m.S.i + 1)
    else if (e.key === 'ArrowLeft') m.vai(m.S.i - 1)
    else if (e.key === ' ') pausa()
    else if (e.key === 'Escape') D.onChiudi?.()
    else return
    e.preventDefault()
  }
  document.addEventListener('keydown', tasti)
  s.extra.push(() => document.removeEventListener('keydown', tasti))
  return s
}
