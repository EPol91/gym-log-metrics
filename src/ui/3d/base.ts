import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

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
  /** Chiamate a ogni fotogramma: t = secondi da quando la scena e' montata, dt = passo. */
  ticks: ((t: number, dt: number) => void)[]
  smonta: () => void
}

export interface OpzioniScena {
  cam?: [number, number, number]
  target?: [number, number, number]
  fov?: number
  esposizione?: number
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
  camera.position.set(...(o.cam ?? [0, 1.25, 4.3]))
  camera.lookAt(...(o.target ?? [0, 0.92, 0]))

  // Le luci del mockup: cielo caldo, luce principale bianca, controluce d'oro.
  scene.add(new THREE.HemisphereLight(0xfff2dd, 0x1a1712, 0.55))
  const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(2.5, 4, 3); scene.add(key)
  const rim = new THREE.DirectionalLight(0xd4af37, 2.4); rim.position.set(-3, 2.5, -3); scene.add(rim)

  const misura = () => {
    const w = el.clientWidth, h = el.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h; camera.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(misura); ro.observe(el); misura()
  let visibile = true
  const io = new IntersectionObserver(([e]) => { visibile = e.isIntersecting }); io.observe(el)

  const ticks: Scena3D['ticks'] = []
  let t = 0, ultimo = performance.now(), raf = 0
  const passo = (dt: number) => {
    t += dt
    for (const f of ticks) f(t, dt)
    renderer.render(scene, camera)
  }
  const ciclo = (ora: number) => {
    raf = requestAnimationFrame(ciclo)
    const dt = Math.min(Math.max(0, (ora - ultimo) / 1000), 0.05); ultimo = ora
    if (visibile && document.visibilityState === 'visible') passo(dt)
  }
  raf = requestAnimationFrame(ciclo)

  // Solo in sviluppo: per le prove nel pannello (che rallenta i fotogrammi) si fa avanzare il tempo a mano.
  if (import.meta.env.DEV) (window as unknown as { __scena3d?: unknown }).__scena3d = { passo: (s: number) => { for (let i = 0; i < s * 30; i++) passo(1 / 30) } }

  return {
    renderer, scene, camera, ticks,
    smonta: () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect()
      scene.traverse((ob) => {
        const m = ob as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose())
      })
      env.dispose(); pmrem.dispose()
      renderer.dispose(); renderer.forceContextLoss()
      tela.remove()
    },
  }
}
