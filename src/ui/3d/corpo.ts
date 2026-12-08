import * as THREE from 'three'
import { urlFile } from './base'

/**
 * Il corpo 3D delle scene 1 e 2 (lo stesso del mockup).
 *
 * Corpo maschile da MakeHuman (esportazioni CC0), posato in Blender con le
 * braccia lungo il corpo: public/mockup-3d-corpo.bin contiene posizioni,
 * triangoli, la zona muscolare di ogni punto e come si sposta quando cambiano
 * torace, vita, braccio, coscia e polpaccio.
 *
 * I muscoli veri (public/mockup-3d-muscoli.bin) vengono da Z-Anatomy, dati
 * BodyParts3D: BodyParts3D © The Database Center for Life Science, CC BY-SA 2.1 JP;
 * Z-Anatomy, CC BY-SA 4.0. Il file derivato resta CC BY-SA. Si scarica solo
 * quando si tocca «Muscoli veri».
 */

/** Le zone nell'ordine dei file (0 = Base, il resto del corpo). */
export const REG = ['Base', 'Petto', 'Deltoidi', 'Deltoide posteriore', 'Dorso alto', 'Dorsali', 'Lombari', 'Bicipiti', 'Tricipiti', 'Addome', 'Glutei', 'Quadricipiti', 'Femorali', 'Polpacci']
export const BLU = 0x3fa8ff
const C = (x: THREE.ColorRepresentation) => new THREE.Color(x)

export function rnd(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647 }

const binario = (f: string) => urlFile(f).then(fetch).then((r) => {
  if (!r.ok) throw new Error(`${f}: ${r.status}`)
  return r.arrayBuffer()
})

let promCorpo: Promise<ArrayBuffer> | null = null
/** Il corpo ologramma (una volta sola per tutta l'app). */
export function caricaCorpo() {
  promCorpo ??= binario('mockup-3d-corpo.bin').catch((e) => { promCorpo = null; throw e })
  return promCorpo
}

interface ParteZ { n: string; v: number; i: number; geo: THREE.BufferGeometry }
export interface FileZ { head: { min: number[]; sc: number; parti: { n: string; v: number; i: number }[] }; parti: ParteZ[] }

/** File 'ETPZ': lunghezza intestazione, intestazione JSON, poi per ogni parte posizioni i16 e triangoli u16. */
export function leggiZ(bin: ArrayBuffer): FileZ {
  const dv = new DataView(bin), hl = dv.getUint32(4, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 8, hl)))
  let o = 8 + ((hl + 3) & ~3)
  const parti = head.parti.map((p: { n: string; v: number; i: number }) => {
    const q = new Int16Array(bin, o, p.v * 3); o += (p.v * 6 + 3) & ~3
    const ind = new Uint16Array(bin, o, p.i); o += (p.i * 2 + 3) & ~3
    const pos = new Float32Array(p.v * 3)
    for (let i = 0; i < pos.length; i++) pos[i] = head.min[i % 3] + (q[i] + 32500) * head.sc
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(ind, 1))
    g.computeVertexNormals(); g.computeBoundingBox()
    return { ...p, geo: g }
  })
  return { head, parti }
}

let promMuscoli: Promise<FileZ> | null = null
/** I muscoli veri: si scaricano solo quando servono. */
export function caricaMuscoli() {
  promMuscoli ??= binario('mockup-3d-muscoli.bin').then(leggiZ).catch((e) => { promMuscoli = null; throw e })
  return promMuscoli
}

let promOrgani: Promise<FileZ> | null = null
/** Organi e vasi veri (scena degli esami). */
export function caricaOrgani() {
  promOrgani ??= binario('mockup-3d-organi.bin').then(leggiZ).catch((e) => { promOrgani = null; throw e })
  return promOrgani
}

/** Corpo scuoiato: un pezzo per zona muscolare (stessi nomi della mappa) + ossa di testa, mani e piedi. */
export function creaScuoiato(Z: FileZ) {
  const g = new THREE.Group(), zone: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[]> = {}
  for (const p of Z.parti) {
    const osso = p.n === 'Ossa'
    const m = new THREE.Mesh(p.geo.clone(), new THREE.MeshStandardMaterial({ color: osso ? 0x9c9384 : 0x6e3833, roughness: osso ? 0.8 : 0.55, metalness: 0.04, emissive: 0x000000 }))
    m.userData.zona = osso ? null : p.n; g.add(m)
    if (!osso) (zone[p.n] ??= []).push(m)
  }
  return { g, zone }
}

export interface BaseOlo { n: number; pos: Float32Array; nor: Float32Array; ind: Uint16Array; reg: Float32Array; mor: Float32Array; punti: Uint32Array; linee: Uint32Array }
let BASE: BaseOlo | null = null
let BASE_DI: ArrayBuffer | null = null
/** Legge il corpo e prepara la rete di punti e linee dell'ologramma (una volta sola). */
export function baseOlo(bin: ArrayBuffer): BaseOlo {
  if (BASE && BASE_DI === bin) return BASE
  const dv = new DataView(bin)
  const n = dv.getUint32(4, true), ni = dv.getUint32(8, true), q = dv.getUint32(12, true)
  let o = 16
  const pos = new Float32Array(bin.slice(o, o + n * 12)); o += n * 12
  const mq = new Int16Array(bin.slice(o, o + n * 30)); o += n * 30
  const ind = new Uint16Array(bin.slice(o, o + ni * 2)); o += (ni * 2 + 3) & ~3
  const reg = Float32Array.from(new Uint8Array(bin, o, n))
  const mor = new Float32Array(n * 15); for (let i = 0; i < mor.length; i++) mor[i] = mq[i] / q
  const tmp = new THREE.BufferGeometry()
  tmp.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tmp.setIndex(new THREE.BufferAttribute(ind, 1))
  tmp.computeVertexNormals()
  const nor = tmp.attributes.normal.array as Float32Array; tmp.dispose()
  // rete di punti e linee sulla superficie (stile ologramma)
  const r = rnd(7), ord = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ord[i], ord[j]] = [ord[j], ord[i]] }
  const MIN = 0.034, cella = new Map<number, number[]>(), punti: number[] = []
  const chiave = (ix: number, iy: number, iz: number) => ix + 1000 * iy + 1e6 * iz
  for (const v of ord) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]
    const ix = Math.floor(x / MIN) + 500, iy = Math.floor(y / MIN) + 10, iz = Math.floor(z / MIN) + 500
    let ok = true
    for (let a = -1; a <= 1 && ok; a++) for (let b = -1; b <= 1 && ok; b++) for (let c = -1; c <= 1 && ok; c++) {
      const l = cella.get(chiave(ix + a, iy + b, iz + c)); if (!l) continue
      for (const u of l) if (Math.hypot(pos[u * 3] - x, pos[u * 3 + 1] - y, pos[u * 3 + 2] - z) < MIN) { ok = false; break }
    }
    if (!ok) continue
    punti.push(v); const kk = chiave(ix, iy, iz); (cella.get(kk) ?? cella.set(kk, []).get(kk)!).push(v)
  }
  const RL = 0.066, c2 = new Map<number, number[]>(), linee: number[] = [], fatte = new Set<number>()
  for (const v of punti) { const kk = chiave(Math.floor(pos[v * 3] / RL) + 500, Math.floor(pos[v * 3 + 1] / RL) + 10, Math.floor(pos[v * 3 + 2] / RL) + 500); (c2.get(kk) ?? c2.set(kk, []).get(kk)!).push(v) }
  for (const v of punti) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]
    const ix = Math.floor(x / RL) + 500, iy = Math.floor(y / RL) + 10, iz = Math.floor(z / RL) + 500, vic: [number, number][] = []
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      for (const u of c2.get(chiave(ix + a, iy + b, iz + c)) ?? []) {
        if (u === v) continue
        const d = Math.hypot(pos[u * 3] - x, pos[u * 3 + 1] - y, pos[u * 3 + 2] - z)
        // solo vicini sulla stessa parte (niente linee tra braccio e fianco)
        if (d < RL && nor[u * 3] * nor[v * 3] + nor[u * 3 + 1] * nor[v * 3 + 1] + nor[u * 3 + 2] * nor[v * 3 + 2] > 0.35) vic.push([d, u])
      }
    }
    vic.sort((p, q2) => p[0] - q2[0])
    for (const [, u] of vic.slice(0, 3)) { const k = v < u ? v * 1e6 + u : u * 1e6 + v; if (fatte.has(k)) continue; fatte.add(k); linee.push(v, u) }
  }
  BASE = { n, pos, nor, ind, reg, mor, punti: new Uint32Array(punti), linee: new Uint32Array(linee) }
  BASE_DI = bin
  return BASE
}

export function puntino() {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

function matOlo({ col = BLU, mappa = false, fantasma = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uCol: { value: C(col) }, uMix: { value: mappa ? 1 : 0 }, uSel: { value: -1 }, uOp: { value: fantasma ? 0.9 : 1 }, uScan: { value: fantasma ? 0 : 1 }, uFant: { value: fantasma ? 1 : 0 } },
    vertexShader: `
      attribute float aReg; attribute vec3 aCol; attribute float aDif; uniform float uSel;
      varying vec3 vN; varying vec3 vV; varying float vY; varying float vS; varying vec3 vC; varying float vD;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        vY = position.y; vS = 1.0 - step(0.5, abs(aReg - uSel)); vC = aCol; vD = aDif;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform vec3 uCol; uniform float uT; uniform float uMix; uniform float uOp; uniform float uScan; uniform float uFant;
      varying vec3 vN; varying vec3 vV; varying float vY; varying float vS; varying vec3 vC; varying float vD;
      void main() {
        float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float fr = pow(f, 2.3);
        float riga = 0.86 + 0.14 * sin(vY * 420.0);
        float sy = 0.92 + 0.9 * sin(uT * 0.55);
        float banda = uScan * smoothstep(0.05, 0.0, abs(vY - sy));
        vec3 base = mix(uCol, vC, uMix);
        float vis = mix(1.0, smoothstep(0.004, 0.012, vD), uFant);
        vec3 c = base * (mix(0.07, 0.26, uMix) + uFant * 0.35 + mix(1.3, 0.9, uMix) * fr) * riga * vis;
        c += uCol * banda * 0.5;
        c = mix(c, base * (0.75 + 1.2 * fr) + 0.05, vS * (0.55 + 0.35 * sin(uT * 5.0)));
        gl_FragColor = vec4(c * uOp, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: !fantasma,
  })
}

/**
 * Un corpo ologramma: superficie + rete di punti e linee.
 * `mappa` = ogni zona col suo colore (colora); `aggiorna(f)` lo deforma con 5 fattori
 * (torace, vita, braccio, coscia, polpaccio: 0 = com'e' il file).
 */
export function creaOlo(B: BaseOlo, { mappa = false, col = BLU, plexus = true, fantasma = false } = {}) {
  const g = new THREE.Group()
  const geo = new THREE.BufferGeometry(), pos = new Float32Array(B.pos)
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(B.nor, 3))
  geo.setAttribute('aReg', new THREE.BufferAttribute(B.reg, 1))
  const colA = new THREE.BufferAttribute(new Float32Array(B.n * 3), 3); geo.setAttribute('aCol', colA)
  const difA = new THREE.BufferAttribute(new Float32Array(B.n), 1); geo.setAttribute('aDif', difA)
  geo.setIndex(new THREE.BufferAttribute(B.ind, 1))
  geo.computeBoundingSphere()
  const mat = matOlo({ col, mappa, fantasma })
  const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = fantasma ? 3 : 0; g.add(mesh)
  let pti: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null
  let lin: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial> | null = null
  if (plexus) {
    pti = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 0.017, map: puntino(), color: C(col).lerp(C(0xffffff), 0.5), transparent: true, opacity: mappa ? 0.4 : 0.95, depthWrite: false, blending: THREE.AdditiveBlending }))
    pti.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B.punti.length * 3), 3))
    lin = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: mappa ? 0.14 : 0.34, depthWrite: false, blending: THREE.AdditiveBlending }))
    lin.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B.linee.length * 3), 3))
    pti.renderOrder = lin.renderOrder = 1; pti.frustumCulled = lin.frustumCulled = false
    g.add(pti, lin)
  }
  const rete = () => {
    if (!pti || !lin) return
    const pp = pti.geometry.attributes.position.array as Float32Array, lp = lin.geometry.attributes.position.array as Float32Array, N = B.nor, s = 0.0025
    B.punti.forEach((v, i) => { for (let c = 0; c < 3; c++) pp[i * 3 + c] = pos[v * 3 + c] + N[v * 3 + c] * s })
    B.linee.forEach((v, i) => { for (let c = 0; c < 3; c++) lp[i * 3 + c] = pos[v * 3 + c] + N[v * 3 + c] * s })
    pti.geometry.attributes.position.needsUpdate = true; lin.geometry.attributes.position.needsUpdate = true
  }
  const aggiorna = (f: number[]) => {
    const b = B.pos, M = B.mor
    for (let v = 0; v < B.n; v++) {
      const o = v * 15, j = v * 3
      let x = b[j], y = b[j + 1], z = b[j + 2]
      for (let k = 0; k < 5; k++) { const s = f[k]; if (!s) continue; x += M[o + k * 3] * s; y += M[o + k * 3 + 1] * s; z += M[o + k * 3 + 2] * s }
      pos[j] = x; pos[j + 1] = y; pos[j + 2] = z
      if (fantasma) difA.array[v] = Math.hypot(x - b[j], y - b[j + 1], z - b[j + 2])
    }
    geo.attributes.position.needsUpdate = true; difA.needsUpdate = true; rete()
  }
  const tinta = (c: THREE.ColorRepresentation) => { mat.uniforms.uCol.value.set(c); if (pti && lin) { lin.material.color.set(c); pti.material.color.set(c).lerp(C(0xffffff), 0.5) } }
  const colora = (f: (zona: string) => THREE.Color) => { const a = colA.array as Float32Array; for (let v = 0; v < B.n; v++) { const c = f(REG[B.reg[v]]); a[v * 3] = c.r; a[v * 3 + 1] = c.g; a[v * 3 + 2] = c.b } colA.needsUpdate = true }
  rete()
  return { g, mesh, mat, aggiorna, tinta, colora, tick: (t: number) => { mat.uniforms.uT.value = t } }
}

/** Pedana ologramma: alone, griglia polare, archi che girano, pulviscolo che sale. Torna il tick. */
export function pedanaOlo(scene: THREE.Object3D, { col = BLU, x = 0, s = 1 } = {}) {
  const g = new THREE.Group(); g.position.x = x; g.scale.setScalar(s); scene.add(g)
  const c = document.createElement('canvas'); c.width = c.height = 128; const cx = c.getContext('2d')!
  const gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(90,180,255,.5)'); gr.addColorStop(0.5, 'rgba(40,120,255,.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)')
  cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128)
  const alone = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
  alone.rotation.x = -Math.PI / 2; alone.position.y = 0.001; g.add(alone)
  const grid = new THREE.PolarGridHelper(0.85, 16, 6, 64, col, col)
  const gm = grid.material as THREE.Material
  gm.transparent = true; gm.opacity = 0.16; gm.depthWrite = false; gm.blending = THREE.AdditiveBlending; grid.position.y = 0.002; g.add(grid)
  const archi: THREE.Mesh[] = []
  for (const [r, l, o] of [[0.9, 1.4, 0], [0.9, 0.9, 2.6], [0.62, 2.2, 1.0], [0.62, 1.6, 4.2]]) {
    const a = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.012, 64, 1, o, l), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }))
    a.rotation.x = -Math.PI / 2; a.position.y = 0.004; g.add(a); archi.push(a)
  }
  const n = 240, pp = new Float32Array(n * 3), r = rnd(11)
  for (let i = 0; i < n; i++) { const a = r() * 6.283, d = 0.3 + r() * 0.85; pp[i * 3] = Math.cos(a) * d; pp[i * 3 + 1] = r() * 2.1; pp[i * 3 + 2] = Math.sin(a) * d }
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3))
  g.add(new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.012, map: puntino(), color: C(col).lerp(C(0xffffff), 0.4), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending })))
  return (_t: number, dt: number) => {
    archi.forEach((a, i) => { a.rotation.z += dt * (i % 2 ? -0.25 : 0.35) })
    for (let i = 0; i < n; i++) { pp[i * 3 + 1] += dt * (0.04 + (i % 7) * 0.01); if (pp[i * 3 + 1] > 2.1) pp[i * 3 + 1] = 0 }
    pg.attributes.position.needsUpdate = true
  }
}
