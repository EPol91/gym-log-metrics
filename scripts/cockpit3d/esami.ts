import * as THREE from 'three'
import { luceStudio } from '../../src/ui/3d/base'
import { baseOlo, caricaCorpo, caricaOrgani, type FileZ } from '../../src/ui/3d/corpo'
import { $, C, esc, guasto, lerp, montaPC } from './motore'

/**
 * 3) Gli esami sul corpo (mockup approvato), nella pagina EMATIC del Cockpit:
 * corpo di vetro con gli organi veri di Z-Anatomy (cuore, fegato, tiroide) e
 * i reni disegnati qui (quelli di Z-Anatomy hanno licenza non commerciale).
 * Rosso = almeno un valore fuori dal riferimento dell'ultimo esame. Clic su un
 * organo: i suoi valori con gli ultimi 3 esami. Solo da guardare.
 */
export interface ValoreEsame {
  nome: string
  val: string
  unita: string
  ref: string
  stato: 'ok' | 'su' | 'giu'
  storia: number[]
  /** gg.mm.aaaa se l'ultimo valore viene da un esame piu' vecchio dell'ultimo */
  data?: string
}
export interface DatiEsami { data: string; organi: Record<string, ValoreEsame[]> }

const CREDITO = 'Organi: Z-Anatomy / BodyParts3D © DBCLS, CC BY-SA'
type Pt = [number, number, number]
const v3 = (a: Pt | THREE.Vector3) => (a instanceof THREE.Vector3 ? a.clone() : new THREE.Vector3(...a))
// giunture del corpo MakeHuman (lato sinistro; x si specchia): spalla, gomito, polso, anca, ginocchio, caviglia
const GIU: Record<string, Pt> = { S: [0.214, 1.45, 0.022], E: [0.284, 1.192, 0.022], W: [0.315, 0.929, 0.061], H: [0.111, 0.981, -0.003], K: [0.149, 0.521, 0.031], A: [0.198, 0.075, 0.015] }
// arco dell'aorta: in Z-Anatomy manca, passa dalle radici dei tre rami (aorta ascendente → toracica)
const ARCO: Pt[] = [[0.0106, 1.4348, 0.0325], [0.0164, 1.4454, 0.0229], [0.0221, 1.4415, 0.0142], [0.0241, 1.4319, 0.0007]]

function spark(vals: number[], fuori: boolean) {
  if (vals.length < 2) return '<span></span>'
  const mn = Math.min(...vals), mx = Math.max(...vals), w = 64, h = 18
  const pp = vals.map((v, i) => [(i / (vals.length - 1)) * (w - 6) + 3, h - 3 - ((v - mn) / (mx - mn || 1)) * (h - 6)])
  const ul = pp[pp.length - 1]
  return `<svg width="${w}" height="${h}"><polyline points="${pp.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${fuori ? '#e06060' : '#8f8a80'}" stroke-width="1.6"/><circle cx="${ul[0]}" cy="${ul[1]}" r="2.4" fill="${fuori ? '#e06060' : '#d4af37'}"/></svg>`
}

/** Ombra morbida e anello d'oro sotto il corpo (come nel mockup). */
function pedana(scene: THREE.Scene, r = 0.62) {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 4, 64, 64, 64)
  gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }))
  m.rotation.x = -Math.PI / 2; m.position.y = 0.002; scene.add(m)
  const a = new THREE.Mesh(new THREE.RingGeometry(r * 0.96, r, 96), new THREE.MeshBasicMaterial({ color: 0xd4af37, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }))
  a.rotation.x = -Math.PI / 2; a.position.y = 0.003; scene.add(a)
}

/** Corpo MakeHuman di vetro (effetto raggi X): trasparente al centro, acceso sui bordi. */
function creaVetro(bin: ArrayBuffer, col = 0xc9c4b9, forza = 1) {
  const B = baseOlo(bin), geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(B.pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(B.nor, 3))
  geo.setIndex(new THREE.BufferAttribute(B.ind, 1))
  return new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { uCol: { value: C(col) }, uF: { value: forza } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform vec3 uCol; uniform float uF; varying vec3 vN; varying vec3 vV;
      void main() { float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(uCol * (0.35 + 0.9 * f), (0.035 + 0.42 * f) * uF); }`,
    transparent: true, depthWrite: false,
  }))
}

/** Rene a fagiolo (quello di Z-Anatomy ha una licenza non commerciale: questo e' disegnato qui). */
function geomRene() {
  const g = new THREE.SphereGeometry(1, 32, 22), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i); const y = p.getY(i), z = p.getZ(i)
    x += Math.max(0, -x) * Math.exp(-y * y * 3) * 0.55 // incavo verso il centro del corpo
    p.setXYZ(i, x * 0.026, y * 0.05, z * 0.019)
  }
  g.computeVertexNormals(); return g
}

export async function esami(u: HTMLElement, D: DatiEsami) {
  const ORG = D.organi
  const fuoriOrg = (n: string) => ORG[n].some((v) => v.stato !== 'ok')
  const tutti = Object.values(ORG).flat(), nFuori = tutti.filter((v) => v.stato !== 'ok').length
  u.innerHTML = `
    <div class="pc-testa"><div><div class="pc-ey">Esami · ultimi del ${esc(D.data)} · da EMATIC</div><div class="pc-tit">Esami sul corpo</div></div>
      <span class="chip" style="${nFuori ? 'color:#e06060;border-color:#5a2a2a' : 'color:#5bc27a;border-color:#244a30'}">${nFuori ? `${nFuori} fuori range` : 'tutto nel range'}</span></div>
    <div class="pc-corpo" style="grid-template-columns:1fr 330px">
      <div class="pc-vista"><span class="pc-lab" style="left:auto;right:14px;top:auto;bottom:12px;transform:none;letter-spacing:.05em;color:#8a857d">${CREDITO}</span></div>
      <div class="pc-card" style="display:flex;flex-direction:column;gap:10px">
        <div class="riga" id="org" style="flex-wrap:wrap"></div>
        <div id="info"></div>
        <div class="pc-mut" style="font-size:11.5px;margin-top:auto">Solo da guardare: i valori li valuta il medico. Clicca un organo sul corpo o qui sopra.</div>
      </div>
    </div>`
  const vista = $('.pc-vista', u)
  let s: ReturnType<typeof montaPC>
  try { s = montaPC(vista, { cam: [0, 1.0, 2.95], target: [0, 0.93, 0], gira: true, giraVel: 0.7, polare: [0.6, 1.75], minD: 1.2, maxD: 5 }) } catch { guasto(vista, 'Questo PC non mostra il 3D.'); return null }
  let bin: ArrayBuffer, Z: FileZ
  try { [bin, Z] = await Promise.all([caricaCorpo(), caricaOrgani()]) } catch { guasto(vista, 'Mancano i file del corpo 3D (cartella 3d).'); return s }
  if (!s.vivo) return s
  const vasi = (Z.head as unknown as { vasi: Record<string, number[][]> }).vasi
  const organo = (n: string) => Z.parti.find((p) => p.n === n)!.geo.clone()
  const vaso = (n: string) => vasi[n].map((l) => { const o: THREE.Vector3[] = []; for (let i = 0; i < l.length; i += 3) o.push(new THREE.Vector3(l[i], l[i + 1], l[i + 2])); return o })

  pedana(s.scene)
  s.scene.add(creaVetro(bin))
  luceStudio(s); s.scene.environmentIntensity = 1

  const mOrgDi: Record<string, THREE.MeshPhysicalMaterial> = {}
  const mOrg = (n: string) => (mOrgDi[n] ??= new THREE.MeshPhysicalMaterial({ color: fuoriOrg(n) ? 0xd9524f : 0x4fb070, emissive: fuoriOrg(n) ? 0x601010 : 0x0d3018, roughness: 0.42, metalness: 0.02, clearcoat: 0.7, clearcoatRoughness: 0.25 }))
  const org: Record<string, THREE.Object3D[]> = {}
  const aggiungi = (n: string, obj: THREE.Object3D) => {
    s.scene.add(obj); (org[n] ??= []).push(obj)
    obj.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.userData.organo = n; s.pick.push(m) } })
  }

  // cuore vero con i grandi vasi tagliati corti
  const mC = mOrg('Cuore'), cuore = new THREE.Group(), dentro = new THREE.Group(); cuore.add(dentro)
  const cuoreM = new THREE.Mesh(organo('cuore'), mC); dentro.add(cuoreM)
  dentro.add(new THREE.Mesh(organo('tronco polmonare'), mC))
  const ctr = cuoreM.geometry.boundingBox!.getCenter(new THREE.Vector3())
  const tuboC = (pts: THREE.Vector3[], r: number, max = 0.085) => {
    const p = pts.filter((v) => v.distanceTo(ctr) < max); if (p.length < 2) return
    dentro.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), Math.max(8, p.length * 2), r, 14, false), mC))
  }
  tuboC([...vaso('Ascending aorta')[0], ...ARCO.map((a) => v3(a)), ...vaso('Thoracic aorta')[0]], 0.0125, 0.1)
  tuboC(vaso('Brachiocephalic trunk')[0], 0.006, 0.11)
  for (const n of ['Left common carotid artery', 'Right common carotid artery']) tuboC(vaso(n)[0], 0.0036, 0.115)
  for (const n of ['Left subclavian artery', 'Right subclavian artery']) tuboC(vaso(n)[0], 0.0045, 0.105)
  tuboC(vaso('Superior vena cava')[0], 0.0095, 0.1)
  tuboC(vaso('Inferior vena cava (thoracic part)')[0], 0.0105, 0.075)
  for (const l of vaso('Bifurcation of pulmonary trunk')) tuboC(l, 0.0075, 0.09)
  for (const n of ['Left superior pulmonary vein', 'Left inferior pulmonary vein', 'Right superior pulmonary vein', 'Right inferior pulmonary vein']) for (const l of vaso(n)) tuboC(l, 0.0045, 0.09)
  dentro.position.copy(ctr).negate(); cuore.position.copy(ctr)
  if (ORG.Cuore) aggiungi('Cuore', cuore)

  const fegato = new THREE.Mesh(organo('fegato'), ORG.Fegato ? mOrg('Fegato') : undefined)
  if (ORG.Fegato) aggiungi('Fegato', fegato)

  // reni con arteria e vena renale (dall'aorta e dalla cava vere) e uretere che scende
  if (ORG.Reni) {
    const mR = mOrg('Reni')
    const aortaA = vaso('Abdominal aorta')[0], cavaA = vaso('Inferior vena cava (abdominal part)')[0]
    const vicino = (pp: THREE.Vector3[], y: number) => pp.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a))
    const tubo = (pp: (Pt | THREE.Vector3)[], rr: number) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pp.map(v3)), 24, rr, 10, false), mR)
    for (const [l, x, y] of [[1, 0.06, 1.155], [-1, -0.057, 1.138]]) {
      const g = new THREE.Group(), r = new THREE.Mesh(geomRene(), mR)
      r.position.set(x, y, 0.003); r.rotation.z = 0.2 * l; r.scale.x = l; g.add(r)
      const ilo: Pt = [x - 0.014 * l, y - 0.002, 0.006]
      const a = vicino(aortaA, y + 0.012), v = vicino(cavaA, y + 0.004)
      g.add(tubo([a, [(a.x + ilo[0]) / 2, y + 0.008, 0.01], ilo], 0.0028))
      g.add(tubo([v, [(v.x + ilo[0]) / 2, y + 0.001, 0.014], [ilo[0], ilo[1] - 0.006, ilo[2] + 0.004]], 0.0034))
      g.add(tubo([[ilo[0], ilo[1] - 0.01, ilo[2]], [x - 0.012 * l, y - 0.07, 0.01], [0.045 * l, 1.0, 0.02], [0.03 * l, 0.93, 0.045]], 0.0018))
      aggiungi('Reni', g)
    }
  }

  // tiroide: forma vera, ingrandita di una volta e mezza; nel file c'e' solo il lobo destro, lo specchio lo rifacciamo qui
  const tirG = organo('tiroide'), cT = tirG.boundingBox!.getCenter(new THREE.Vector3()); tirG.translate(-cT.x, -cT.y, -cT.z)
  if (ORG.Tiroide) {
    const mTir = mOrg('Tiroide'), tir = new THREE.Group()
    for (const k of [1, -1]) { const t = new THREE.Mesh(tirG, mTir); t.position.set(cT.x * k, cT.y, cT.z); t.scale.set(1.4 * k, 1.4, 1.4); tir.add(t) }
    aggiungi('Tiroide', tir)
  }
  cT.x = 0

  // il sangue: puntini che scorrono dal cuore lungo l'aorta vera, poi a testa, mani e piedi
  const H0 = ctr.toArray() as Pt, G = (k: string, l: number, dz = 0): Pt => [GIU[k][0] * l, GIU[k][1], GIU[k][2] + dz]
  const pt = (pp: THREE.Vector3[], passo = 4) => pp.filter((_, i) => i % passo === 0).map((v) => v.toArray() as Pt)
  const giu = [...pt(vaso('Thoracic aorta')[0]), ...pt(vaso('Abdominal aorta')[0], 8)]
  const vie = [1, -1].flatMap((l) => [
    [H0, ...ARCO.slice(0, 2), [0.03 * l, 1.534, 0.02], [0.038 * l, 1.59, 0.02], [0.045 * l, 1.635, 0.0], [0.05 * l, 1.675, -0.03]],
    [H0, ...ARCO.slice(0, 2), [0.077 * l, 1.463, 0.017], [0.19 * l, 1.42, 0.02], G('E', l, 0.015), G('W', l)],
    [H0, ...ARCO, ...giu, [0.06 * l, 1.02, 0.05], G('H', l, 0.035), G('K', l, -0.02), G('A', l, 0.01)],
  ] as Pt[][]).map((pp) => new THREE.CatmullRomCurve3(pp.map((p) => v3(p))))
  const mVia = new THREE.MeshBasicMaterial({ color: 0xe06060, transparent: true, opacity: 0.18, depthWrite: false })
  for (const c of vie) { const tb = new THREE.Mesh(new THREE.TubeGeometry(c, 40, 0.004, 6), mVia); s.scene.add(tb) }
  const N = 260, pos = new Float32Array(N * 3), info0: { c: number; o: number; v: number }[] = []
  for (let i = 0; i < N; i++) info0.push({ c: i % vie.length, o: Math.random(), v: 0.18 + Math.random() * 0.12 })
  const gp = new THREE.BufferGeometry(); gp.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const punti = new THREE.Points(gp, new THREE.PointsMaterial({ color: 0xff6a6a, size: 0.016, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }))
  s.scene.add(punti)
  if (ORG.Sangue) {
    const sf = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ visible: false }))
    sf.position.set(0.25, 1.15, 0); sf.scale.set(1.5, 6, 1.5); sf.userData.organo = 'Sangue'; s.scene.add(sf); s.pick.push(sf)
  }

  let scelto: string | null = null, focus: { t: THREE.Vector3; d: number } | null = null
  const centro = (m: THREE.Mesh) => m.geometry.boundingBox!.getCenter(new THREE.Vector3()).toArray() as Pt
  const DOVE: Record<string, Pt> = { Sangue: [0, 1.1, 0], Cuore: H0, Fegato: centro(fegato), Reni: [0, 1.145, 0.0], Tiroide: cT.toArray() as Pt }
  const freccia = (v: ValoreEsame) => (v.stato === 'su' ? '↑' : v.stato === 'giu' ? '↓' : '')
  const scegli = (n: string | null) => {
    scelto = n; focus = n ? { t: v3(DOVE[n]), d: n === 'Sangue' ? 3.4 : 1.5 } : { t: v3([0, 0.93, 0]), d: 2.95 }
    if (n) s.controls.autoRotate = false
    $('#org', u).innerHTML = Object.keys(ORG).map((o) => `<button class="chip ${o === n ? 'on' : ''}" data-o="${o}">${fuoriOrg(o) ? '<b style="color:#e06060">●</b> ' : ''}${o}</button>`).join('') + (n ? '<button class="chip" data-o="">Tutto</button>' : '')
    $('#org', u).querySelectorAll<HTMLElement>('[data-o]').forEach((b) => b.addEventListener('click', () => scegli(b.dataset.o || null)))
    if (!n) {
      $('#info', u).innerHTML = `<div class="pc-ey">${tutti.length} valori · ${nFuori} fuori range</div>`
        + (nFuori ? '' : '<div class="pc-mut" style="margin-top:8px">Tutti nel riferimento.</div>')
        + Object.entries(ORG).flatMap(([o, x]) => x.filter((v) => v.stato !== 'ok').map((v) => `<div class="pc-riga"><span>${esc(v.nome)} <small style="color:#a3a3a3">· ${o}${v.data ? ` · del ${v.data}` : ""}</small></span><span class="num fuori" style="font-size:15px">${v.val} ${freccia(v)}</span></div>`)).join('')
      return
    }
    $('#info', u).innerHTML = `<div class="pc-ey">${n}</div><div class="valori">` + ORG[n].map((v) => `<div class="r"><span>${esc(v.nome)}<br><small>riferimento ${esc(v.ref)} ${esc(v.unita)}${v.data ? ` · del ${v.data}` : ''}</small></span><span class="num ${v.stato === 'ok' ? '' : 'fuori'}">${v.val} ${freccia(v)}</span>${spark(v.storia, v.stato !== 'ok')}</div>`).join('') + '</div><div class="pc-mut" style="font-size:11px;margin-top:8px">la riga: gli ultimi 3 esami</div>'
  }
  s.onPick = (h) => scegli(h ? (h.object.userData.organo as string) : null)
  s.ticks.push((t, dt) => {
    for (let i = 0; i < N; i++) {
      const q = info0[i], p = vie[q.c].getPointAt((q.o + t * q.v) % 1)
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z
    }
    gp.attributes.position.needsUpdate = true
    cuore.scale.setScalar(1 + 0.08 * Math.max(0, Math.sin(t * 7.2)) ** 8)
    for (const n of Object.keys(org)) {
      const on = n === scelto, f = fuoriOrg(n)
      mOrgDi[n].emissiveIntensity = on ? 1.6 + Math.sin(t * 6) * 0.6 : f ? 0.8 + Math.sin(t * 3) * 0.5 : 0.5
    }
    punti.material.size = scelto === 'Sangue' ? 0.022 : 0.016
    if (focus) {
      s.controls.target.lerp(focus.t, Math.min(1, dt * 4))
      const dir = s.camera.position.clone().sub(s.controls.target), d = dir.length()
      s.camera.position.copy(s.controls.target).add(dir.multiplyScalar(lerp(d, focus.d, Math.min(1, dt * 4)) / d))
      if (s.controls.target.distanceTo(focus.t) < 0.002 && Math.abs(d - focus.d) < 0.01) focus = null
    }
  })
  scegli(null)
  return s
}
