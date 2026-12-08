import type { BodyMeasurement } from '../../src/db/schema'
import { corpoTempo, fattori, SETT_AVANTI, type Campo, type Misure } from '../../src/metrics/corpoTempo'
import { BLU, baseOlo, caricaCorpo, creaOlo, pedanaOlo } from '../../src/ui/3d/corpo'
import { $, ggmm, giraVerso, guasto, it, montaPC } from './motore'

/**
 * 1) Il tuo corpo (mockup approvato), nel Check fisico del Cockpit: lo stesso
 * ologramma dell'app con le proporzioni delle tue misure (torace, vita,
 * braccio, coscia) dal backup di ETP. La linea del tempo va dalla prima misura
 * con le circonferenze a oggi; oltre oggi la tendenza delle ultime 10
 * settimane che rallenta, in oro: tendenza, non promessa. Il fantasma viola
 * e' il corpo della prima misura.
 */
export interface DatiCorpo { righe: BodyMeasurement[] }

const ORO = 0xf2c34e, VIOLA = 0xb07cff
const POSE = [{ l: 'Fronte', a: 0 }, { l: 'Lato', a: Math.PI / 2 }, { l: 'Retro', a: Math.PI }]
const CELLE: { n: string; c: Campo; um: string; d: number; buono: boolean }[] = [
  { n: 'Peso', c: 'peso', um: 'kg', d: 1, buono: true }, { n: 'BF', c: 'bf', um: '%', d: 1, buono: true },
  { n: 'Vita', c: 'vita', um: 'cm', d: 0, buono: true }, { n: 'Torace', c: 'torace', um: 'cm', d: 0, buono: false },
  { n: 'Braccio', c: 'braccio', um: 'cm', d: 1, buono: false }, { n: 'Coscia', c: 'coscia', um: 'cm', d: 1, buono: false },
]

export async function corpo(u: HTMLElement, D: DatiCorpo) {
  const righe = D.righe.filter((r) => !r.deleted).sort((a, b) => a.date.localeCompare(b.date))
  const ct = corpoTempo(righe)
  if (!ct) { u.innerHTML = '<div class="pc-msg">Il tuo corpo: nessuna misura nel backup di ETP.</div>'; return null }
  const settOggi = ct.settOggi, fine = ct.settFine, haCirc = !!ct.ultimaCirc
  const oggiM = ct.a(settOggi), primo = ct.a(0)
  u.innerHTML = `
    <div class="pc-testa"><div><div class="pc-ey">Corpo · misure del ${ggmm(ct.ultimaCirc ?? righe[righe.length - 1].date)} · dal backup ETP</div><div class="pc-tit">Il tuo corpo</div></div>
      ${haCirc && ct.inizio < ct.oggi ? `<button class="chip" id="cfr">Confronta ${ggmm(ct.inizio)}</button>` : ''}</div>
    <div class="pc-corpo" style="grid-template-columns:1fr 350px">
      <div class="pc-vista" style="background:#02060c">
        <div class="pose" id="pose">${POSE.map((p, i) => `<button class="${i === 0 ? 'on' : ''}" data-i="${i}">${p.l}</button>`).join('')}</div>
        <div class="tag" id="tag" style="opacity:0;transition:opacity .3s;border:1px solid #8a6f30;z-index:2">Proiezione · tendenza, non promessa</div>
      </div>
      <div class="pc-card" style="display:flex;flex-direction:column;gap:12px">
        ${fine > 0 ? `<div class="riga" style="gap:10px"><button class="play" id="play">▶</button><div style="flex:1;min-width:0">
          <input type="range" id="w" min="0" max="${fine}" step="0.05" value="${settOggi}" aria-label="Settimana">
          <div class="linea"><span style="left:0;transform:none">${ggmm(ct.inizio)}</span>${ct.proiezione ? `<span style="left:${settOggi / fine * 100}%;color:#FFC63D">oggi</span>` : ''}<span style="left:auto;right:0;transform:none">${ct.proiezione ? `+${SETT_AVANTI} sett.` : 'oggi'}</span></div></div></div>` : ''}
        <div class="riga spazia" style="align-items:baseline"><span class="num" id="quando" style="font-size:17px;font-weight:600"></span><span class="pc-mut" id="nota"></span></div>
        <div class="cifre" id="cifre"></div>
        <div class="pc-mut" style="font-size:12px;margin-top:auto">${haCirc ? 'Il corpo prende le proporzioni da petto, vita, braccio e coscia delle tue misure.' : 'Senza circonferenze il corpo resta quello di base: le metti in ETP, Corpo → Circonferenze.'}<span id="nobf"></span> Trascina per girare.</div>
      </div>
    </div>`
  const vista = $('.pc-vista', u)
  let s: ReturnType<typeof montaPC>
  try { s = montaPC(vista, { cam: [0, 1.05, 3.9], target: [0, 0.9, 0], fov: 35, polare: [0.9, 1.75], minD: 2.4, maxD: 6, gira: true, giraVel: 0.45, bloom: { forza: 0.85, soglia: 0.16 } }) } catch { guasto(vista, 'Questo PC non mostra il 3D.'); return null }
  s.ticks.push(pedanaOlo(s.scene))
  let B
  try { B = baseOlo(await caricaCorpo()) } catch { guasto(vista, 'Manca il file del corpo 3D (cartella 3d).'); return s }
  if (!s.vivo) return s
  const olo = creaOlo(B), ombra = creaOlo(B, { col: VIOLA, plexus: false, fantasma: true })
  ombra.g.visible = false; ombra.aggiorna(fattori(primo, oggiM))
  s.scene.add(olo.g, ombra.g)

  let w = settOggi, gioca = false, eraOro: boolean | null = null, ultimoF = '', verso: number | null = null
  const range = u.querySelector<HTMLInputElement>('#w'), play = u.querySelector<HTMLElement>('#play')
  const cella = (m: Misure, x: typeof CELLE[number]) => {
    const v = m[x.c], z = primo[x.c], dd = v != null && z != null ? v - z : null
    const r = dd == null ? '' : it(Math.abs(dd), x.d), zero = !Number(r.replace(',', '.'))
    // niente «−0»: se arrotondato fa zero, niente segno
    const dz = dd == null ? '&nbsp;' : `${zero ? '' : dd! > 0 ? '+' : '−'}${r}`
    return `<div><div class="d">${x.n}</div><div class="v">${v == null ? '—' : it(v, x.d)}<small> ${x.um}</small></div><div class="d" style="${x.buono && dd != null && !zero && dd < 0 ? 'color:#5bc27a' : ''}">${dz}</div></div>`
  }
  const disegna = () => {
    const m = ct.a(w), pro = w > settOggi + 0.01, oggi = Math.abs(w - settOggi) <= 0.01
    const f = fattori(m, oggiM), k = f.join(',')
    if (k !== ultimoF) { olo.aggiorna(f); ultimoF = k }
    if (pro !== eraOro) { olo.tinta(pro ? ORO : BLU); eraOro = pro; $('#tag', u).style.opacity = pro ? '1' : '0' }
    $('#quando', u).textContent = oggi ? `Oggi · ${ggmm(ct.oggi)}` : pro ? `Fra ${Math.round(w - settOggi)} sett. · ${ggmm(ct.data(w))}` : `Settimana del ${ggmm(ct.data(w))}`
    $('#nota', u).textContent = pro ? 'se continui così' : `dal ${ggmm(ct.inizio)}`
    $('#cifre', u).innerHTML = CELLE.map((x) => cella(m, x)).join('')
    $('#nobf', u).textContent = m.bf == null ? ' Il BF compare quando metti la % di grasso.' : ''
    if (range) range.value = String(w)
  }
  range?.addEventListener('input', () => { gioca = false; if (play) play.textContent = '▶'; w = +range.value; disegna() })
  play?.addEventListener('click', () => {
    if (!gioca && w >= fine - 0.1) w = 0
    gioca = !gioca; play.textContent = gioca ? '❚❚' : '▶'
  })
  u.querySelector('#cfr')?.addEventListener('click', (e) => { ombra.g.visible = !ombra.g.visible; (e.currentTarget as HTMLElement).classList.toggle('on', ombra.g.visible) })
  $('#pose', u).querySelectorAll<HTMLElement>('[data-i]').forEach((b) => b.addEventListener('click', () => {
    verso = POSE[+b.dataset.i!].a; s.controls.autoRotate = false
    $('#pose', u).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b))
  }))
  s.ticks.push((t, dt) => {
    olo.tick(t); ombra.tick(t)
    if (verso != null && giraVerso(s, verso, dt, 1.4)) verso = null
    if (gioca) {
      w = Math.min(fine, w + dt * 4.2)
      if (w >= fine) { gioca = false; if (play) play.textContent = '▶' }
      disegna()
    }
  })
  disegna()
  return s
}
