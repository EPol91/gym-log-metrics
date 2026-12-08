import * as THREE from 'three'
import { BLU, REG, baseOlo, caricaCorpo, caricaMuscoli, creaOlo, creaScuoiato, pedanaOlo } from '../../src/ui/3d/corpo'
import type { DatoMuscolo, Zona } from '../../src/scores/muscoliCalcolo'
import { $, C, esc, guasto, montaPC } from './motore'

/**
 * 2b) La mappa dei muscoli nel Cockpit (mockup approvato): corpo davanti e
 * dietro, a sinistra la lista con le barre (tacca bianca = la tua media), a
 * destra il dettaglio. Clic sul corpo o nella lista. «Muscoli veri» = corpo
 * scuoiato di Z-Anatomy (CC BY-SA). Solo dati.
 */
const coloreSerie = (m: DatoMuscolo) => (m.serie < m.media * 0.7 ? C(0xe0a030) : C(0x3d382c).lerp(C(0xead27a), Math.min(1, Math.max(0, m.serie / 16))))
const coloreOre = (o: number | null) => C(o == null ? 0x5bc27a : o < 24 ? 0xe06060 : o < 48 ? 0xe0a030 : o < 72 ? 0xd4af37 : 0x5bc27a)

export interface DatiMuscoli { eyebrow: string; quando: string; muscoli: Record<Zona, DatoMuscolo> }

export async function muscoli(u: HTMLElement, D: DatiMuscoli) {
  const M = D.muscoli as Record<string, DatoMuscolo>
  u.innerHTML = `
    <div class="pc-testa"><div><div class="pc-ey">${esc(D.eyebrow)}</div><div class="pc-tit">Mappa dei muscoli</div></div>
      <div class="riga" style="gap:10px"><div class="pc-sw"><button id="vero">Muscoli veri</button></div>
      <div class="pc-sw"><button class="on" data-m="serie">Serie</button><button data-m="ore">Recupero</button></div></div></div>
    <div class="pc-corpo" style="grid-template-columns:250px 1fr 260px">
      <div class="pc-card" id="lista"></div>
      <div class="pc-vista"><span class="pc-lab" style="left:28%">FRONTE</span><span class="pc-lab" style="left:72%">RETRO</span><div class="pc-leg" id="leg"></div>
        <span class="pc-lab" id="cred" style="display:none;top:auto;bottom:12px;left:auto;right:14px;transform:none;letter-spacing:.05em;color:#8a857d">Z-Anatomy / BodyParts3D © DBCLS · CC BY-SA</span></div>
      <div class="pc-card" id="dett"></div>
    </div>`
  const vista = $('.pc-vista', u)
  let s: ReturnType<typeof montaPC>
  try { s = montaPC(vista, { cam: [0, 0.98, 3.55], target: [0, 0.9, 0], fov: 34, polare: [1.0, 1.85], azimut: [-0.6, 0.6], minD: 2.2, maxD: 5.5, bloom: { forza: 0.5, soglia: 0.28 } }) } catch { guasto(vista, 'Questo PC non mostra il 3D.'); return null }
  let B
  try { B = baseOlo(await caricaCorpo()) } catch { guasto(vista, 'Manca il file del corpo 3D (cartella 3d).'); return s }
  if (!s.vivo) return s
  const fronte = creaOlo(B, { mappa: true }), retro = creaOlo(B, { mappa: true })
  fronte.g.position.x = -0.47; retro.g.position.x = 0.47; retro.g.rotation.y = Math.PI
  s.scene.add(fronte.g, retro.g)
  s.ticks.push(pedanaOlo(s.scene, { x: -0.47, s: 0.62 }), pedanaOlo(s.scene, { x: 0.47, s: 0.62 }))
  s.pick = [fronte.mesh, retro.mesh]
  let modo: 'serie' | 'ore' = 'serie', scelto: string | null = null
  const hex = (c: THREE.Color) => '#' + c.getHexString()
  const colMus = (m: DatoMuscolo) => (modo === 'serie' ? coloreSerie(m) : coloreOre(m.ore))
  const oreTxt = (o: number | null) => (o == null ? '—' : String(o))
  type Scuoiato = ReturnType<typeof creaScuoiato>
  let veri: Scuoiato[] | null = null, conVeri = false
  const coloraVeri = () => { if (veri) for (const v of veri) for (const [z, ms] of Object.entries(v.zone)) for (const m of ms) m.material.color.copy(!M[z] ? C(0x6e3833) : colMus(M[z]).multiplyScalar(0.6)) }
  $('#vero', u).addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLElement
    conVeri = !conVeri; b.classList.toggle('on', conVeri)
    if (conVeri && !veri) {
      b.textContent = 'Carico…'
      try { const Z = await caricaMuscoli(); if (!s.vivo) return; veri = [creaScuoiato(Z), creaScuoiato(Z)] } catch { b.textContent = 'Muscoli veri'; conVeri = false; b.classList.remove('on'); return }
      veri[0].g.position.x = -0.47; veri[1].g.position.x = 0.47; veri[1].g.rotation.y = Math.PI
      s.scene.add(veri[0].g, veri[1].g); b.textContent = 'Muscoli veri'; coloraVeri()
    }
    if (veri) for (const v of veri) v.g.visible = conVeri
    fronte.g.visible = retro.g.visible = !conVeri
    s.pick = conVeri && veri ? veri.flatMap((v) => v.g.children.filter((m) => m.userData.zona)) : [fronte.mesh, retro.mesh]
    if (s.bagliore) s.bagliore.strength = conVeri ? 0.16 : 0.5
    u.querySelectorAll<HTMLElement>('.pc-lab:not(#cred)').forEach((l) => { l.style.color = conVeri ? '#c9c4b9' : '' })
    $('#cred', u).style.display = conVeri ? '' : 'none'
  })
  const disegna = () => {
    coloraVeri()
    for (const c of [fronte, retro]) { c.colora((g) => (g === 'Base' || !M[g] ? C(BLU).multiplyScalar(0.32) : colMus(M[g]))); c.mat.uniforms.uSel.value = scelto ? REG.indexOf(scelto) : -1 }
    const max = Math.max(18, ...Object.values(M).map((m) => Math.max(m.serie, m.media)))
    $('#lista', u).innerHTML = `<div class="pc-ey" style="margin-bottom:8px">${modo === 'serie' ? 'SERIE · MEDIA 8 SETT.' : 'ORE DALL\'ULTIMA VOLTA'}</div>` + Object.entries(M).map(([n, m]) => {
      const sotto = modo === 'serie' && m.serie < m.media * 0.7
      const val = modo === 'serie' ? `${m.serie}<small>/${m.media}</small>` : `${oreTxt(m.ore)}<small> h</small>`
      const larg = modo === 'serie' ? Math.min(100, m.serie / max * 100) : Math.min(100, (m.ore ?? 96) / 96 * 100)
      return `<button class="pc-r ${n === scelto ? 'on' : ''} ${sotto ? 'sotto' : ''}" data-g="${n}"><span>${n}</span><span class="num">${val}</span>
        <span class="pc-b"><i style="width:${larg}%;background:${hex(colMus(m))}"></i>${modo === 'serie' ? `<em style="left:${Math.min(100, m.media / max * 100)}%"></em>` : ''}</span></button>`
    }).join('')
    $('#lista', u).querySelectorAll<HTMLElement>('[data-g]').forEach((b) => b.addEventListener('click', () => { scelto = scelto === b.dataset.g ? null : b.dataset.g!; disegna() }))
    $('#leg', u).innerHTML = modo === 'serie'
      ? `<span>0</span><i class="pc-sc" style="background:linear-gradient(90deg,#3d382c,#ead27a)"></i><span>16+ serie</span><span style="margin-left:12px"><b style="color:#e0a030">●</b> sotto la tua media</span>`
      : `<span><b style="color:#e06060">●</b> &lt;24 h</span><span><b style="color:#e0a030">●</b> 24–48 h</span><span><b style="color:#d4af37">●</b> 48–72 h</span><span><b style="color:#5bc27a">●</b> oltre 72 h</span>`
    const tot = Object.values(M).reduce((t, m) => t + m.serie, 0), totM = Object.values(M).reduce((t, m) => t + m.media, 0)
    if (!scelto) {
      const sotto = Object.entries(M).filter(([, m]) => m.serie < m.media * 0.7)
      $('#dett', u).innerHTML = `<div class="pc-ey">${esc(D.quando)}</div><div class="pc-big num">${tot}<small> serie</small></div><div class="pc-mut">media 8 settimane: ${totM}</div>
        <div class="pc-ey" style="margin-top:18px">SOTTO LA TUA MEDIA</div>` + (sotto.length ? sotto.map(([n, m]) => `<div class="pc-riga"><span>${n}</span><span class="num" style="color:#e0a030">${m.serie} <small class="pc-mut">/ ${m.media}</small></span></div>`).join('') : '<div class="pc-mut" style="margin-top:6px">nessun muscolo</div>')
        + `<div class="pc-mut" style="margin-top:18px">Clicca un muscolo, sul corpo o nella lista.</div>`
      return
    }
    const m = M[scelto]
    $('#dett', u).innerHTML = `<div class="pc-ey">MUSCOLO</div><div class="pc-tit" style="font-size:20px">${scelto}</div>
      <div class="pc-big num" style="${m.serie < m.media * 0.7 ? 'color:#e0a030' : ''}">${m.serie}<small> serie</small></div><div class="pc-mut">media 8 settimane: ${m.media} · ${m.ore == null ? 'non allenato nelle ultime 9 settimane' : m.ore < 96 ? `ultima volta ${m.ore} h fa` : `ultima volta ${Math.round(m.ore / 24)} giorni fa`}</div>
      <div class="pc-ey" style="margin-top:18px">ESERCIZI DEI 7 GIORNI</div>` + (m.es.length ? m.es.map((e) => `<div class="pc-riga"><span>${esc(e.nome)}<br><small class="pc-mut">${e.serie} serie · top ${esc(e.top)}</small></span><span>${e.verso}</span></div>`).join('') : '<div class="pc-mut" style="margin-top:6px">nessuno</div>')
      + `<button class="pc-x" id="chiudi">Chiudi</button>`
    $('#chiudi', u).addEventListener('click', () => { scelto = null; disegna() })
  }
  s.onPick = (h) => {
    const g = !h ? null : h.object.userData.zona !== undefined ? (h.object.userData.zona as string | null) : h.face ? REG[B.reg[h.face.a]] : null
    scelto = g && g !== 'Base' && M[g] ? g : null; disegna()
  }
  u.querySelectorAll<HTMLElement>('[data-m]').forEach((b) => b.addEventListener('click', () => {
    modo = b.dataset.m as 'serie' | 'ore'; u.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x === b)); disegna()
  }))
  s.ticks.push((t) => {
    fronte.tick(t); retro.tick(t)
    if (veri && conVeri) for (const v of veri) for (const [z, ms] of Object.entries(v.zone)) for (const m of ms) {
      if (z === scelto) m.material.emissive.copy(m.material.color).multiplyScalar(0.45 + 0.3 * Math.sin(t * 5)); else m.material.emissive.setRGB(0, 0, 0)
    }
  })
  disegna()
  return s
}
