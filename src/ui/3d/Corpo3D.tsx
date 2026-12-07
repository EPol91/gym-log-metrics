import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { montaScena } from './base'
import { BLU, baseOlo, caricaCorpo, creaOlo, pedanaOlo } from './corpo'

const ORO = 0xf2c34e, VIOLA = 0xb07cff

/**
 * Il tuo corpo (scena 1 del mockup): ologramma azzurro che prende le
 * proporzioni delle tue misure (torace, vita, braccio, coscia). Oltre oggi
 * diventa oro (tendenza). Il fantasma viola e' il corpo della prima misura:
 * si vede solo dove era piu' grande.
 *
 * Gira piano da solo finche' non lo tocchi; il dito in orizzontale gira
 * attorno al corpo, in verticale la pagina scorre. Fronte / Lato / Retro
 * come le pose delle foto del check.
 */
export default function Corpo3D({ f, oro, fantasma, lato, altezza }: {
  /** torace, vita, braccio, coscia, polpaccio rispetto a oggi (0 = oggi) */
  f: number[]
  oro: boolean
  fantasma: number[] | null
  lato: { a: number; n: number }
  altezza: number
}) {
  const el = useRef<HTMLDivElement>(null)
  const stato = useRef({ f, oro, fantasma })
  stato.current = { f, oro, fantasma }
  const ponte = useRef<{ aggiorna: () => void; gira: (a: number) => void } | null>(null)
  const [guasto, setGuasto] = useState<string | null>(null)

  useEffect(() => {
    const box = el.current
    if (!box) return
    let s: ReturnType<typeof montaScena>
    try { s = montaScena(box, { cam: [0, 1.05, 3.9], target: [0, 0.9, 0], bloom: { forza: 0.85, soglia: 0.16 } }) } catch { setGuasto('Il telefono non mostra il 3D.'); return }
    const tela = s.renderer.domElement
    tela.style.touchAction = 'pan-y'
    s.ticks.push(pedanaOlo(s.scene))

    // Camera che gira attorno al corpo (le luci restano ferme, come nel mockup).
    const CENTRO = new THREE.Vector3(0, 0.9, 0), R = Math.hypot(0.15, 3.9)
    let az = 0, phi = Math.acos(0.15 / R), auto = true
    let verso: number | null = null, phiVerso: number | null = null
    const piazza = () => {
      s.camera.position.set(CENTRO.x + R * Math.sin(phi) * Math.sin(az), CENTRO.y + R * Math.cos(phi), CENTRO.z + R * Math.sin(phi) * Math.cos(az))
      s.camera.lookAt(CENTRO)
    }

    let corpo: ReturnType<typeof creaOlo> | null = null
    let ombra: ReturnType<typeof creaOlo> | null = null
    let eraOro: boolean | null = null
    let ultimoF = '', ultimoG = ''
    const aggiorna = () => {
      const { f: ff, oro: o, fantasma: g } = stato.current
      if (corpo) {
        const k = ff.join(',')
        if (k !== ultimoF) { corpo.aggiorna(ff); ultimoF = k }
        if (o !== eraOro) { corpo.tinta(o ? ORO : BLU); eraOro = o }
      }
      if (ombra) {
        ombra.g.visible = !!g
        const k = g ? g.join(',') : ''
        if (g && k !== ultimoG) { ombra.aggiorna(g); ultimoG = k }
      }
    }
    ponte.current = { aggiorna, gira: (a) => { auto = false; verso = a; phiVerso = 1.4 } }

    caricaCorpo().then((bin) => {
      if (!s.vivo) return
      const B = baseOlo(bin)
      corpo = creaOlo(B)
      ombra = creaOlo(B, { col: VIOLA, plexus: false, fantasma: true })
      s.scene.add(corpo.g, ombra.g)
      aggiorna()
    }).catch(() => { if (s.vivo) setGuasto('Corpo 3D non scaricato: serve la rete la prima volta.') })

    s.ticks.push((t, dt) => {
      corpo?.tick(t); ombra?.tick(t)
      if (auto) az += dt * 0.094
      if (verso != null) {
        let d = verso - az
        while (d > Math.PI) d -= 2 * Math.PI
        while (d < -Math.PI) d += 2 * Math.PI
        az += d * Math.min(1, dt * 6)
        if (Math.abs(d) < 0.003) { az = verso; verso = null }
      }
      if (phiVerso != null) {
        phi += (phiVerso - phi) * Math.min(1, dt * 6)
        if (Math.abs(phiVerso - phi) < 0.002) { phi = phiVerso; phiVerso = null }
      }
      piazza()
    })

    // Dito: in orizzontale gira attorno al corpo, in verticale lascia scorrere la pagina.
    let giu: { x: number; y: number; az: number; gira: boolean } | null = null
    const giuF = (e: PointerEvent) => { giu = { x: e.clientX, y: e.clientY, az, gira: false }; auto = false }
    const muovi = (e: PointerEvent) => {
      if (!giu) return
      const dx = e.clientX - giu.x, dy = e.clientY - giu.y
      if (!giu.gira && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) { giu.gira = true; verso = null }
      if (giu.gira) az = giu.az - dx * 0.012
    }
    const su = () => { giu = null }
    tela.addEventListener('pointerdown', giuF)
    tela.addEventListener('pointermove', muovi)
    tela.addEventListener('pointerup', su)
    tela.addEventListener('pointercancel', su)
    s.extra.push(() => {
      tela.removeEventListener('pointerdown', giuF); tela.removeEventListener('pointermove', muovi)
      tela.removeEventListener('pointerup', su); tela.removeEventListener('pointercancel', su)
    })

    return () => { ponte.current = null; s.smonta() }
  }, [])

  useEffect(() => { ponte.current?.aggiorna() }, [f, oro, fantasma])
  useEffect(() => { if (lato.n) ponte.current?.gira(lato.a) }, [lato])

  return (
    <div style={{ position: 'relative', height: altezza, background: '#02060c' }}>
      <div ref={el} style={{ position: 'absolute', inset: 0 }} />
      {guasto && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--muted)', fontSize: 13, padding: 20, textAlign: 'center' }}>{guasto}</div>}
    </div>
  )
}
