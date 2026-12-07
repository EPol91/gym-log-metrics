import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { montaScena } from './base'
import { BLU, REG, baseOlo, caricaCorpo, caricaMuscoli, creaOlo, creaScuoiato, pedanaOlo } from './corpo'

export interface ZonaMappa { serie: number; media: number; ore: number | null }
export type ModoMappa = 'serie' | 'ore'

const C = (x: THREE.ColorRepresentation) => new THREE.Color(x)
const ROSSO_RECUPERO = 0xe06060, AMBRA = 0xe0a030, ORO = 0xd4af37, VERDE = 0x5bc27a

/** Serie della settimana: dal bronzo scuro all'oro (16+ serie); ambra se sotto il 70 % della tua media. */
export function coloreSerie(m: ZonaMappa) {
  if (m.serie < m.media * 0.7) return C(AMBRA)
  return C(0x3d382c).lerp(C(0xead27a), Math.min(1, Math.max(0, m.serie / 16)))
}
/** Ore dall'ultima volta: rosso < 24, ambra < 48, oro < 72, verde oltre (o mai). */
export function coloreOre(o: number | null) { return C(o == null ? VERDE : o < 24 ? ROSSO_RECUPERO : o < 48 ? AMBRA : o < 72 ? ORO : VERDE) }

const VUOTO: ZonaMappa = { serie: 0, media: 0, ore: null }

/**
 * La mappa dei muscoli (scena 2 del mockup): corpo ologramma con le zone
 * colorate dai dati della settimana. Il dito in orizzontale gira il corpo
 * (in verticale la pagina scorre), il tocco sceglie un muscolo.
 * Con `vero` al posto dell'ologramma il corpo scuoiato (Z-Anatomy), stessi colori.
 */
export default function Muscoli3D({ dati, modo, scelto, onScelto, lato, vero, onVero, altezza }: {
  dati: Record<string, ZonaMappa> | undefined
  modo: ModoMappa
  scelto: string | null
  onScelto: (zona: string | null) => void
  /** Fronte (0) o retro (π): cambia `lato.n` per rigirarlo anche sullo stesso lato. */
  lato: { a: number; n: number }
  vero: boolean
  onVero?: (stato: 'carico' | 'ok' | 'errore') => void
  altezza: number
}) {
  const el = useRef<HTMLDivElement>(null)
  const stato = useRef({ dati, modo, scelto, onScelto, vero, onVero })
  stato.current = { dati, modo, scelto, onScelto, vero, onVero }
  const ponte = useRef<{ ricolora: () => void; gira: (a: number) => void; mostraVero: () => void } | null>(null)
  const [guasto, setGuasto] = useState<string | null>(null)

  useEffect(() => {
    const box = el.current
    if (!box) return
    let s: ReturnType<typeof montaScena>
    try { s = montaScena(box, { cam: [0, 1.0, 3.8], target: [0, 0.9, 0], bloom: { forza: 0.5, soglia: 0.28 } }) } catch { setGuasto('Il telefono non mostra il 3D.'); return }
    const tela = s.renderer.domElement
    tela.style.touchAction = 'pan-y'
    // three 0.187: la stanza di base illumina piu' che nel mockup (three 0.160) e i muscoli veri
    // venivano gialli e piatti; a 0.45 tornano come nel mockup (provato fianco a fianco in Chrome).
    s.scene.environmentIntensity = 0.45

    s.ticks.push(pedanaOlo(s.scene))
    const giro = new THREE.Group(); s.scene.add(giro)
    let corpo: ReturnType<typeof creaOlo> | null = null
    let scuoiato: ReturnType<typeof creaScuoiato> | null = null
    let reg: Float32Array | null = null
    let verso: number | null = null // angolo verso cui girare (Fronte / Retro)
    // Gira la camera attorno al corpo, non il corpo: le luci restano dove sono (come nel mockup),
    // se no sul retro il controluce d'oro brucia i muscoli.
    const CENTRO = new THREE.Vector3(0, 0.9, 0)
    let az = 0
    const piazza = () => { s.camera.position.set(Math.sin(az) * 3.8, 1.0, Math.cos(az) * 3.8); s.camera.lookAt(CENTRO) }

    const coloreDi = (z: string) => {
      const { dati: d, modo: m } = stato.current
      if (z === 'Base') return C(BLU).multiplyScalar(0.32)
      const x = d?.[z] ?? VUOTO
      return m === 'serie' ? coloreSerie(x) : coloreOre(x.ore)
    }
    const ricolora = () => {
      corpo?.colora(coloreDi)
      if (scuoiato) for (const [z, ms] of Object.entries(scuoiato.zone)) for (const m of ms) m.material.color.copy(z === 'Base' ? C(0x6e3833) : coloreDi(z).multiplyScalar(0.6))
      if (corpo) corpo.mat.uniforms.uSel.value = stato.current.scelto ? REG.indexOf(stato.current.scelto) : -1
    }
    const mostraVero = () => {
      const v = stato.current.vero
      if (v && !scuoiato) {
        stato.current.onVero?.('carico')
        caricaMuscoli().then((Z) => {
          if (!s.vivo) return
          scuoiato ??= creaScuoiato(Z)
          giro.add(scuoiato.g)
          ricolora(); mostraVero()
          stato.current.onVero?.('ok')
        }).catch(() => { if (s.vivo) stato.current.onVero?.('errore') })
        return
      }
      if (scuoiato) scuoiato.g.visible = v
      if (corpo) corpo.g.visible = !(v && scuoiato)
      // superfici vere: poco bagliore, se no si bruciano
      if (s.bagliore) s.bagliore.strength = v && scuoiato ? 0.16 : 0.5
    }
    ponte.current = { ricolora, gira: (a) => { verso = a }, mostraVero }

    caricaCorpo().then((bin) => {
      if (!s.vivo) return
      const B = baseOlo(bin)
      reg = B.reg
      corpo = creaOlo(B, { mappa: true })
      giro.add(corpo.g)
      ricolora(); mostraVero()
    }).catch(() => { if (s.vivo) setGuasto('Corpo 3D non scaricato: serve la rete la prima volta.') })

    s.ticks.push((t, dt) => {
      corpo?.tick(t)
      if (verso != null) {
        let d = verso - az
        while (d > Math.PI) d -= 2 * Math.PI
        while (d < -Math.PI) d += 2 * Math.PI
        az += d * Math.min(1, dt * 6)
        if (Math.abs(d) < 0.003) { az = verso; verso = null }
        piazza()
      }
      // muscolo scelto sul corpo scuoiato: si accende e pulsa
      if (scuoiato?.g.visible) {
        const sc = stato.current.scelto
        for (const [z, ms] of Object.entries(scuoiato.zone)) for (const m of ms) {
          if (z === sc) m.material.emissive.copy(m.material.color).multiplyScalar(0.45 + 0.3 * Math.sin(t * 5))
          else m.material.emissive.setRGB(0, 0, 0)
        }
      }
    })

    // Dito: in orizzontale gira attorno al corpo, in verticale lascia scorrere la pagina; il tocco breve sceglie.
    let giu: { x: number; y: number; t: number; rot: number; gira: boolean } | null = null
    const ray = new THREE.Raycaster()
    const scegli = (e: PointerEvent) => {
      const r = tela.getBoundingClientRect()
      const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(v, s.camera)
      const conVero = !!(scuoiato?.g.visible)
      const bersagli = conVero ? scuoiato!.g.children.filter((m) => m.userData.zona) : corpo ? [corpo.mesh] : []
      const h = ray.intersectObjects(bersagli, false)[0]
      const z = !h ? null : conVero ? (h.object.userData.zona as string) : reg && h.face ? REG[reg[h.face.a]] : null
      stato.current.onScelto(z && z !== 'Base' ? z : null)
    }
    const giuF = (e: PointerEvent) => { giu = { x: e.clientX, y: e.clientY, t: performance.now(), rot: az, gira: false } }
    const muovi = (e: PointerEvent) => {
      if (!giu) return
      const dx = e.clientX - giu.x, dy = e.clientY - giu.y
      if (!giu.gira && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) { giu.gira = true; verso = null }
      if (giu.gira) { az = giu.rot - dx * 0.012; piazza() }
    }
    const su = (e: PointerEvent) => {
      if (!giu) return
      const d = Math.hypot(e.clientX - giu.x, e.clientY - giu.y)
      if (!giu.gira && d <= 7 && performance.now() - giu.t <= 600) scegli(e)
      giu = null
    }
    const annulla = () => { giu = null }
    tela.addEventListener('pointerdown', giuF)
    tela.addEventListener('pointermove', muovi)
    tela.addEventListener('pointerup', su)
    tela.addEventListener('pointercancel', annulla)
    s.extra.push(() => {
      tela.removeEventListener('pointerdown', giuF); tela.removeEventListener('pointermove', muovi)
      tela.removeEventListener('pointerup', su); tela.removeEventListener('pointercancel', annulla)
    })

    return () => { ponte.current = null; s.smonta() }
  }, [])

  useEffect(() => { ponte.current?.ricolora() }, [dati, modo, scelto])
  useEffect(() => { ponte.current?.mostraVero() }, [vero])
  useEffect(() => { if (lato.n) ponte.current?.gira(lato.a) }, [lato])

  return (
    <div style={{ position: 'relative', height: altezza, background: '#02060c' }}>
      <div ref={el} style={{ position: 'absolute', inset: 0 }} />
      {guasto && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--muted)', fontSize: 13, padding: 20, textAlign: 'center' }}>{guasto}</div>}
    </div>
  )
}
