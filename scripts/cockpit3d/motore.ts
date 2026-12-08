import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { montaScena, type OpzioniScena, type Scena3D } from '../../src/ui/3d/base'

/**
 * Le scene del Cockpit (PC, mouse): la base dell'app + i controlli del mockup
 * (trascina per girare) + il clic sugli oggetti. La rotella resta alla pagina.
 */
export interface OpzPC extends OpzioniScena {
  polare?: [number, number]
  azimut?: [number, number]
  minD?: number
  maxD?: number
  gira?: boolean
  giraVel?: number
  zoom?: boolean
  noControlli?: boolean
}
export interface ScenaPC extends Scena3D {
  controls: OrbitControls
  pick: THREE.Object3D[]
  onPick: ((h: THREE.Intersection | null) => void) | null
}

export function montaPC(el: HTMLElement, o: OpzPC = {}): ScenaPC {
  const s = montaScena(el, o) as ScenaPC
  // three 0.187 con la sola stanza di base: piu' chiaro del mockup (0.160). Le scene con luceStudio lo rimettono a 1.
  s.scene.environmentIntensity = 0.45
  const tela = s.renderer.domElement
  const c = new OrbitControls(s.camera, tela)
  c.target.set(...(o.target ?? [0, 0.92, 0]))
  c.enableDamping = true; c.dampingFactor = 0.08; c.enablePan = false; c.enableZoom = !!o.zoom
  c.minDistance = o.minD ?? 1.4; c.maxDistance = o.maxD ?? 9
  c.autoRotate = !!o.gira; c.autoRotateSpeed = o.giraVel ?? 1.1
  if (o.polare) { c.minPolarAngle = o.polare[0]; c.maxPolarAngle = o.polare[1] }
  if (o.azimut) { c.minAzimuthAngle = o.azimut[0]; c.maxAzimuthAngle = o.azimut[1] }
  if (o.noControlli) c.enabled = false
  c.update()
  s.controls = c; s.pick = []; s.onPick = null
  s.ticks.push((_, dt) => c.update(dt))

  let giu: { x: number; y: number; t: number } | null = null
  const down = (e: PointerEvent) => { giu = { x: e.clientX, y: e.clientY, t: performance.now() }; c.autoRotate = false }
  const up = (e: PointerEvent) => {
    if (!giu || !s.onPick) return
    const d = Math.hypot(e.clientX - giu.x, e.clientY - giu.y)
    if (d > 7 || performance.now() - giu.t > 600) return
    const r = tela.getBoundingClientRect()
    const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    const ray = new THREE.Raycaster(); ray.setFromCamera(v, s.camera)
    s.onPick(ray.intersectObjects(s.pick, false)[0] ?? null)
  }
  tela.addEventListener('pointerdown', down); tela.addEventListener('pointerup', up)
  s.extra.push(() => { tela.removeEventListener('pointerdown', down); tela.removeEventListener('pointerup', up); c.dispose() })
  return s
}

/** Gira la camera verso un angolo (e un'altezza) con calma. Vero quando e' arrivata. */
export function giraVerso(s: ScenaPC, az: number, dt: number, phi?: number) {
  const c = s.camera.position.clone().sub(s.controls.target), sph = new THREE.Spherical().setFromVector3(c)
  let d = az - sph.theta
  while (d > Math.PI) d -= 2 * Math.PI
  while (d < -Math.PI) d += 2 * Math.PI
  sph.theta += d * Math.min(1, dt * 6)
  if (phi != null) sph.phi += (phi - sph.phi) * Math.min(1, dt * 6)
  s.camera.position.copy(s.controls.target).add(new THREE.Vector3().setFromSpherical(sph))
  return Math.abs(d) < 0.003
}

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, el: ParentNode) => el.querySelector(sel) as T
export const it = (x: number, d = 1) => Number(x).toFixed(d).replace('.', ',')
export const C = (x: THREE.ColorRepresentation) => new THREE.Color(x)
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k
export const easeIO = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)
export const ggmm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
export const ggmmaa = (iso: string) => `${ggmm(iso)}.${iso.slice(0, 4)}`
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** Messaggio al posto della scena (niente WebGL, file mancante…). */
export function guasto(el: HTMLElement, testo: string) {
  const d = document.createElement('div'); d.className = 'pc-msg'; d.textContent = testo; el.appendChild(d)
}
