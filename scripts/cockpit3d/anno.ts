import * as THREE from 'three'
import { luceStudio, ombre, scritta } from '../../src/ui/3d/base'
import { $, C, clamp, easeIO, esc, guasto, it, lerp, montaPC } from './motore'

/**
 * 8) Il nastro dell'anno (mockup approvato), nel Cruscotto del Cockpit:
 * l'anno su una spirale, una barra per giorno; clic su un giorno = i suoi
 * numeri; «Percorri» vola sopra il nastro fino a oggi, mese per mese.
 * Metriche: Sonno (WHOOP), Allenamento (serie), Passi. La dieta no: non c'e'
 * un dato giornaliero vero (le spunte non dicono se l'hai seguita).
 */
export interface GiornoAnno { data: string; sonno: number | null; serie: number; seduta: string; passi: number | null }
export interface DatiAnno { anno: number; giorni: GiornoAnno[] }

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
const MESI_L = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
const GSETT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab']
const VUOTO = 0x34322c
const leg = (v: [string, string][], dx: string) => v.map(([c, t]) => `<span class="pc-mut" style="font-size:11.5px"><b style="color:${c}">■</b> ${t}</span>`).join('') + `<span class="pc-mut" style="font-size:11.5px;margin-left:auto">${dx}</span>`
const VAL: Record<string, { n: string; v: (g: GiornoAnno) => number; c: (g: GiornoAnno) => number; leg: string }> = {
  sonno: {
    n: 'Sonno', v: (g) => (g.sonno == null ? 0 : clamp((g.sonno - 4.5) / 4.7, 0, 1)),
    c: (g) => (g.sonno == null ? VUOTO : g.sonno >= 7 ? 0x8e9be0 : g.sonno >= 6 ? 0x5b6496 : 0xe0a030),
    leg: leg([['#8e9be0', '7 h+'], ['#5b6496', '6–7 h'], ['#e0a030', 'sotto 6 h'], ['#4a4740', 'senza dato']], 'altezza = ore · WHOOP'),
  },
  allena: {
    n: 'Allenamento', v: (g) => (g.serie ? 0.3 + Math.min(1, g.serie / 26) * 0.7 : 0.02),
    c: (g) => (g.serie ? 0x5bc27a : VUOTO),
    leg: leg([['#5bc27a', 'seduta'], ['#4a4740', 'riposo']], 'altezza = serie'),
  },
  passi: {
    n: 'Passi', v: (g) => (g.passi == null ? 0 : clamp(g.passi / 20000, 0, 1)),
    c: (g) => (g.passi == null ? VUOTO : g.passi >= 11500 ? 0x5bc27a : 0xe0a030),
    leg: leg([['#5bc27a', '11.500+ (minimo RS)'], ['#e0a030', 'sotto'], ['#4a4740', 'senza dato']], 'altezza = passi · senza il cardio'),
  },
}
const dataIt = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const oreTxt = (h: number) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); return `${hh}<small> h </small>${String(mm).padStart(2, '0')}` }
const migliaia = (n: number) => Math.round(n).toLocaleString('it-IT')

function cardGiorno(g: GiornoAnno) {
  return `<div class="riga spazia"><b style="font-size:15px">${GSETT[new Date(g.data + 'T12:00:00').getDay()]} ${dataIt(g.data)}</b><button class="chip" id="chiudi">✕</button></div>
    <div class="cifre" style="grid-template-columns:repeat(3,1fr);margin-top:8px">
    <div><div class="d">Sonno</div><div class="v ${g.sonno != null && g.sonno < 6 ? 'attenz' : ''}">${g.sonno == null ? '<small>—</small>' : oreTxt(g.sonno)}</div></div>
    <div><div class="d">Allenamento</div><div class="v">${g.serie ? g.serie + '<small> serie</small>' : '<small>riposo</small>'}</div><div class="d">${esc(g.seduta)}</div></div>
    <div><div class="d">Passi</div><div class="v">${g.passi == null ? '<small>—</small>' : migliaia(g.passi)}</div></div></div>`
}
function cardMedia(gg: GiornoAnno[], tit: string) {
  const media = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)
  const so = media(gg.flatMap((g) => (g.sonno == null ? [] : [g.sonno]))), pa = media(gg.flatMap((g) => (g.passi == null ? [] : [g.passi])))
  return `<div class="pc-ey">${tit}</div><div class="cifre" style="grid-template-columns:repeat(3,1fr);margin-top:8px">
    <div><div class="d">Sonno medio</div><div class="v">${so == null ? '—' : it(so)}<small> h</small></div></div>
    <div><div class="d">Sedute</div><div class="v">${gg.filter((g) => g.serie).length}</div></div>
    <div><div class="d">Passi medi</div><div class="v">${pa == null ? '—' : migliaia(pa)}</div></div></div>`
}

export async function anno(u: HTMLElement, D: DatiAnno) {
  const GIORNI = D.giorni, N = GIORNI.length
  if (!N) { u.innerHTML = '<div class="pc-msg">Il nastro dell\'anno: nessun giorno nell\'archivio.</div>'; return null }
  u.innerHTML = `
    <div class="pc-testa"><div><div class="pc-ey">01.01 – ${dataIt(GIORNI[N - 1].data)} · il nastro dell'anno · dall'archivio</div><div class="pc-tit">Il tuo ${D.anno}</div></div>
      <div class="pc-sw" id="met"></div></div>
    <div class="pc-corpo" style="grid-template-columns:1fr 320px">
      <div class="pc-vista"><div class="pose" id="extra"></div></div>
      <div class="pc-card" style="display:flex;flex-direction:column;gap:12px">
        <div class="riga" id="leg" style="flex-wrap:wrap;gap:4px 10px"></div>
        <div id="info"></div>
        <div class="pc-mut" style="font-size:11.5px;margin-top:auto">Clicca un giorno sul nastro. Trascina per girare.</div>
      </div>
    </div>`
  const vista = $('.pc-vista', u)
  let s: ReturnType<typeof montaPC>
  try { s = montaPC(vista, { cam: [0, 2.35, 4.2], target: [0, 0.95, 0], fov: 40, minD: 1.4, maxD: 9, gira: true, giraVel: 0.45 }) } catch { guasto(vista, 'Questo PC non mostra il 3D.'); return null }
  const info = $('#info', u)
  let sel: number | null = null
  const scrivi = (html: string) => { info.innerHTML = html; const x = info.querySelector('#chiudi'); if (x) x.addEventListener('click', () => mostra(null)) }
  const mostra = (id: number | null) => { sel = id; scrivi(id == null ? cardMedia(GIORNI, "Media dell'anno · clicca un giorno") : cardGiorno(GIORNI[id])) }

  const sc0 = s.scene, R = 1.12, LARG = 0.15, H = 2.0, GIRI = 3
  const ang = (i: number) => i / 365 * GIRI * Math.PI * 2 + Math.PI / 2
  const P = (i: number, r = R, v = new THREE.Vector3()) => { const a = ang(i); return v.set(Math.cos(a) * r, i / 365 * H, Math.sin(a) * r) }
  const SEG = 730, rp = new Float32Array((SEG + 1) * 6), rc = new Float32Array((SEG + 1) * 6), ri: number[] = [], v = new THREE.Vector3()
  const cPass = C(0x2c2922), cFut = C(0x131210)
  for (let k = 0; k <= SEG; k++) {
    const i = k / 2, c = i <= N - 1 ? cPass : cFut;
    [R - LARG / 2, R + LARG / 2].forEach((r, j) => { P(i, r, v); const o = (k * 2 + j) * 3; rp[o] = v.x; rp[o + 1] = v.y; rp[o + 2] = v.z; rc[o] = c.r; rc[o + 1] = c.g; rc[o + 2] = c.b })
    if (k < SEG) { const a = k * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); rg.setAttribute('color', new THREE.BufferAttribute(rc, 3)); rg.setIndex(ri); rg.computeVertexNormals()
  const nastro = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.1, side: THREE.DoubleSide })); nastro.receiveShadow = true; sc0.add(nastro)
  const bp: THREE.Vector3[] = []; for (let k = 0; k <= (N - 1) * 2; k++) bp.push(P(k / 2, R + LARG / 2 + 0.004))
  sc0.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(bp), new THREE.LineBasicMaterial({ color: 0x8a6f30 })))
  // luce da studio e ombre vere (le barre fanno ombra sul nastro e sui giri di sotto)
  luceStudio(s); s.scene.environmentIntensity = 1; ombre(s, 2, [2.2, 5, 2.4])
  const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0)
  const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.2, envMapIntensity: 0.7 }), N); inst.castShadow = inst.receiveShadow = true; sc0.add(inst)
  // i mesi fuori dal nastro, un filo piu' in basso: non coprono le barre
  GIORNI.forEach((g, i) => { if (g.data.slice(8) !== '01') return; const t = scritta(MESI[Number(g.data.slice(5, 7)) - 1], { colore: '#c9c4b9', alt: 0.1, font: "'Space Grotesk', sans-serif" }); P(i, R + LARG / 2 + 0.32, t.position); t.position.y -= 0.03; sc0.add(t) })
  const oggi = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 8, 32), new THREE.MeshBasicMaterial({ color: 0xead27a })); P(N - 1, R, oggi.position); oggi.rotation.x = Math.PI / 2; sc0.add(oggi)
  const da = new Float32Array(N), a = new Float32Array(N).fill(0.004), verso = new Float32Array(N)
  const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), ps = new THREE.Vector3(), scv = new THREE.Vector3(), col = new THREE.Color(), Y = new THREE.Vector3(0, 1, 0)
  let t0 = 0, meseGiro = -1
  let giro: { t0: number; da: THREE.Vector3; daT: THREE.Vector3; i: number } | null = null
  let ritorno: { t0: number; da: THREE.Vector3; daT: THREE.Vector3 } | null = null
  const cam0 = { pos: s.camera.position.clone(), tgt: s.controls.target.clone(), minD: s.controls.minDistance }
  s.pick = [inst, nastro]
  s.onPick = (h) => {
    if (giro) return
    let id = h && h.object === inst ? (h.instanceId ?? null) : null
    if (h && id == null) { let best = 0.12; for (let i = 0; i < N; i++) { const d = P(i, R, v).distanceTo(h.point); if (d < best) { best = d; id = i } } }
    mostra(id)
  }
  $('#extra', u).innerHTML = '<button id="perc" class="on">▶ Percorri</button>'
  const btn = $('#perc', u)
  const ferma = () => {
    giro = null; ritorno = { t0: s.ora(), da: s.camera.position.clone(), daT: s.controls.target.clone() }
    btn.textContent = '▶ Percorri'; meseGiro = -1; mostra(null)
  }
  btn.addEventListener('click', () => {
    if (giro) return ferma()
    ritorno = null; giro = { t0: s.ora(), da: s.camera.position.clone(), daT: s.controls.target.clone(), i: 0 }
    s.controls.autoRotate = false; s.controls.enabled = false; s.controls.minDistance = 0.05; btn.textContent = '■ Ferma'
  })
  const DUR = 16, pos = new THREE.Vector3(), tgt = new THREE.Vector3(), su = new THREE.Vector3(0, 0.32, 0), su2 = new THREE.Vector3(0, 0.1, 0)
  s.ticks.push((t) => {
    if (giro) {
      const k = (t - giro.t0) / DUR
      if (k >= 1) ferma()
      else {
        const i = k * (N - 1); giro.i = i
        // dal centro della spirale, guardando il nastro che passa
        P(i - 25, 0.3, pos).add(su); P(i + 5, R, tgt).add(su2)
        const e = easeIO(clamp((t - giro.t0) / 1.2, 0, 1))
        s.camera.position.lerpVectors(giro.da, pos, e); s.controls.target.lerpVectors(giro.daT, tgt, e)
        const m = Number(GIORNI[Math.round(i)].data.slice(5, 7)) - 1
        if (m !== meseGiro) { meseGiro = m; sel = null; scrivi(cardMedia(GIORNI.filter((g) => Number(g.data.slice(5, 7)) - 1 === m), `Percorri · ${MESI_L[m]} ${D.anno}`)) }
      }
    }
    if (ritorno) {
      const e = easeIO(clamp((t - ritorno.t0) / 1.4, 0, 1))
      s.camera.position.lerpVectors(ritorno.da, cam0.pos, e); s.controls.target.lerpVectors(ritorno.daT, cam0.tgt, e)
      if (e >= 1) { ritorno = null; s.controls.enabled = true; s.controls.minDistance = cam0.minD }
    }
    for (let i = 0; i < N; i++) {
      a[i] = lerp(da[i], verso[i], easeIO(clamp((t - t0 - i * 0.003) / 0.5, 0, 1)))
      const vicino = giro ? Math.max(0, 1 - Math.abs(i - giro.i) / 5) : 0
      const k = (1 + 0.4 * vicino) * (i === sel ? 1.3 : 1)
      P(i, R, ps); q.setFromAxisAngle(Y, -ang(i) - Math.PI / 2); mx.compose(ps, q, scv.set(0.034, a[i] * k, 0.1)); inst.setMatrixAt(i, mx)
    }
    inst.instanceMatrix.needsUpdate = true; oggi.scale.setScalar(1 + 0.2 * Math.sin(t * 4))
  })
  const metti = (m: string) => {
    $('#met', u).innerHTML = Object.entries(VAL).map(([k, x]) => `<button class="${k === m ? 'on' : ''}" data-k="${k}">${x.n}</button>`).join('')
    $('#met', u).querySelectorAll<HTMLElement>('[data-k]').forEach((x) => x.addEventListener('click', () => metti(x.dataset.k!)))
    $('#leg', u).innerHTML = VAL[m].leg
    for (let i = 0; i < N; i++) { da[i] = a[i]; verso[i] = 0.012 + VAL[m].v(GIORNI[i]) * 0.26; inst.setColorAt(i, col.setHex(VAL[m].c(GIORNI[i]))) }
    inst.instanceColor!.needsUpdate = true; t0 = s.ora()
  }
  metti('sonno'); mostra(null)
  return s
}
