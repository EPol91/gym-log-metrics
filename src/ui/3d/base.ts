import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

/**
 * La base di tutte le scene 3D dell'app (le stesse del mockup 3D).
 *
 * Questo file e le scene stanno in un pezzo a parte che si scarica solo
 * quando una scena 3D si apre: il resto dell'app non si porta dietro three.js.
 *
 * Il disegno si ferma da solo quando la scena esce dallo schermo o l'app
 * va in sottofondo, cosi' non consuma batteria per niente.
 */
export interface Scena3D {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  pmrem: THREE.PMREMGenerator
  /** La luce principale (quella che fa le ombre). */
  key: THREE.DirectionalLight
  /** Chiamate a ogni fotogramma: t = secondi di scena (passano solo quando si vede), dt = passo. */
  ticks: ((t: number, dt: number) => void)[]
  /** Pulizie in piu' da fare quando la scena si smonta. */
  extra: (() => void)[]
  /** I secondi di scena passati finora. */
  ora: () => number
  /** Il bagliore (solo con l'opzione bloom): si puo' cambiare la forza. */
  bagliore: UnrealBloomPass | null
  vivo: boolean
  smonta: () => void
}

export interface OpzioniScena {
  cam?: [number, number, number]
  target?: [number, number, number]
  fov?: number
  esposizione?: number
  /** La camera gira da sola attorno al bersaglio (radianti al secondo). Niente dita: la pagina sotto scorre. */
  giro?: number
  /** Ologramma: fondo blu notte e bagliore (come la scena 2 del mockup). */
  bloom?: { forza?: number; soglia?: number }
}

/** Monta una scena nel contenitore (renderer, camera, luci come nel mockup). Lancia un errore se il telefono non ha WebGL. */
export function montaScena(el: HTMLElement, o: OpzioniScena = {}): Scena3D {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = o.esposizione ?? 1
  const tela = renderer.domElement
  tela.style.display = 'block'; tela.style.width = '100%'; tela.style.height = '100%'
  el.appendChild(tela)

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = env

  const camera = new THREE.PerspectiveCamera(o.fov ?? 32, 1, 0.05, 200)
  const target = new THREE.Vector3(...(o.target ?? [0, 0.92, 0]))
  camera.position.set(...(o.cam ?? [0, 1.25, 4.3]))
  camera.lookAt(target)

  // Le luci del mockup: cielo caldo, luce principale bianca, controluce d'oro.
  scene.add(new THREE.HemisphereLight(0xfff2dd, 0x1a1712, 0.55))
  const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(2.5, 4, 3); scene.add(key)
  const rim = new THREE.DirectionalLight(0xd4af37, 2.4); rim.position.set(-3, 2.5, -3); scene.add(rim)

  // Ologramma: fondo blu notte sfumato e bagliore sulle parti accese.
  let comp: EffectComposer | null = null, bagliore: UnrealBloomPass | null = null, fondo: THREE.CanvasTexture | null = null
  if (o.bloom) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 512
    const g = c.getContext('2d')!, gr = g.createRadialGradient(128, 230, 10, 128, 260, 330)
    gr.addColorStop(0, '#0d2747'); gr.addColorStop(0.45, '#071426'); gr.addColorStop(1, '#02060c')
    g.fillStyle = gr; g.fillRect(0, 0, 256, 512)
    fondo = new THREE.CanvasTexture(c); fondo.colorSpace = THREE.SRGBColorSpace; scene.background = fondo
    comp = new EffectComposer(renderer)
    comp.addPass(new RenderPass(scene, camera))
    bagliore = new UnrealBloomPass(new THREE.Vector2(256, 256), o.bloom.forza ?? 0.85, 0.5, o.bloom.soglia ?? 0.16)
    comp.addPass(bagliore)
    comp.addPass(new OutputPass())
  }

  const misura = () => {
    const w = el.clientWidth, h = el.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    comp?.setSize(w, h)
    camera.aspect = w / h; camera.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(misura); ro.observe(el); misura()
  let visibile = true
  const io = new IntersectionObserver(([e]) => { visibile = e.isIntersecting }); io.observe(el)

  // Il giro da solo: stessa distanza e stessa altezza, cambia solo l'angolo.
  const rel = camera.position.clone().sub(target)
  const raggio = Math.hypot(rel.x, rel.z), alt = rel.y, ang0 = Math.atan2(rel.x, rel.z)

  const ticks: Scena3D['ticks'] = []
  let t = 0, ultimo = performance.now(), raf = 0
  const passo = (dt: number) => {
    t += dt
    if (o.giro) {
      const a = ang0 + t * o.giro
      camera.position.set(target.x + Math.sin(a) * raggio, target.y + alt, target.z + Math.cos(a) * raggio)
      camera.lookAt(target)
    }
    for (const f of ticks) f(t, dt)
    if (comp) comp.render(dt); else renderer.render(scene, camera)
  }
  const ciclo = (adesso: number) => {
    raf = requestAnimationFrame(ciclo)
    const dt = Math.min(Math.max(0, (adesso - ultimo) / 1000), 0.05); ultimo = adesso
    if (visibile && document.visibilityState === 'visible') passo(dt)
  }
  raf = requestAnimationFrame(ciclo)

  // Solo in sviluppo: per le prove nel pannello (che rallenta i fotogrammi) si fa avanzare il tempo a mano.
  if (import.meta.env.DEV) (window as unknown as { __scena3d?: unknown }).__scena3d = { passo: (s: number) => { for (let i = 0; i < s * 30; i++) passo(1 / 30) } }

  const s: Scena3D = {
    renderer, scene, camera, pmrem, key, ticks, extra: [], ora: () => t, bagliore, vivo: true,
    smonta: () => {
      s.vivo = false
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect()
      for (const f of s.extra) f()
      scene.traverse((ob) => {
        const m = ob as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => {
          for (const v of Object.values(x)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose()
          x.dispose()
        })
      })
      fondo?.dispose(); bagliore?.dispose(); comp?.dispose()
      env.dispose(); pmrem.dispose()
      renderer.dispose(); renderer.forceContextLoss()
      tela.remove()
    },
  }
  if (import.meta.env.DEV) Object.assign((window as unknown as { __scena3d: object }).__scena3d, { s })
  return s
}

/** Dove stanno i file 3D (modelli, luce): nell'app la cartella del sito. Il Cockpit (da file://) li cambia con impostaFile. */
let risolvi: (nome: string) => string | Promise<string> = (nome) => `${import.meta.env.BASE_URL}${nome}`
export function impostaFile(f: (nome: string) => string | Promise<string>) { risolvi = f }
export const urlFile = async (nome: string) => risolvi(nome)

/** Luce da studio vera (HDRI Poly Haven, CC0, la stessa del mockup): riflessi credibili su cromo e oro. Senza rete resta la stanza di base. */
let promStudio: Promise<THREE.DataTexture> | null = null
export function luceStudio(s: Scena3D) {
  promStudio ??= urlFile('mockup-3d-studio.hdr').then((u) => new HDRLoader().loadAsync(u))
    .then((t) => { t.mapping = THREE.EquirectangularReflectionMapping; return t })
  promStudio.then((t) => {
    if (!s.vivo) return
    const e = s.pmrem.fromEquirectangular(t).texture
    s.scene.environment = e
    s.extra.push(() => e.dispose())
  }).catch(() => { promStudio = null })
}

/** Scritta in 3D, sempre rivolta alla camera. `maxLargo` la rimpicciolisce se e' troppo lunga. */
export function scritta(txt: string, { colore = '#f3f1ec', peso = 600, alt = 0.1, font = 'Figtree', maxLargo }: {
  colore?: string; peso?: number; alt?: number; font?: string; maxLargo?: number
} = {}) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!
  const f = `${peso} 56px ${font}`
  g.font = f
  const w = Math.ceil(g.measureText(txt).width) + 20
  c.width = w; c.height = 76
  g.font = f; g.fillStyle = colore; g.textBaseline = 'middle'; g.fillText(txt, 10, 40)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }))
  s.scale.set(alt * w / 76, alt, 1)
  if (maxLargo && s.scale.x > maxLargo) s.scale.multiplyScalar(maxLargo / s.scale.x)
  return s
}

/** Ombre vere e morbide: la luce principale proietta (chi ha castShadow), il pavimento le riceve (receiveShadow). */
export function ombre(s: Scena3D, lato = 3, pos?: [number, number, number]) {
  const r = s.renderer
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap
  const l = s.key
  if (pos) l.position.set(...pos)
  l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.radius = 4; l.shadow.bias = -0.0004; l.shadow.normalBias = 0.015
  const c = l.shadow.camera
  c.left = c.bottom = -lato; c.right = c.top = lato; c.near = 0.5; c.far = 25; c.updateProjectionMatrix()
  return l
}
