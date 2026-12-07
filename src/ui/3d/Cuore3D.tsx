import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { montaScena } from './base'

/** Gli stessi colori delle zone della barra sotto il cuore (CardioRunner). */
const ZONE_COLORI = [0x3b82f6, 0x06b6d4, 0x22c55e, 0xf59e0b, 0xef4444]
const ROSSO = 0xe06060

/** Cuore classico a forma di simbolo, estruso e smussato (scena 6 del mockup). */
function geomCuore() {
  const s = new THREE.Shape()
  s.moveTo(0, -0.9)
  s.bezierCurveTo(-0.15, -0.7, -1.0, -0.3, -1.0, 0.25)
  s.bezierCurveTo(-1.0, 0.75, -0.55, 1.0, -0.25, 0.95)
  s.bezierCurveTo(-0.08, 0.92, 0, 0.78, 0, 0.65)
  s.bezierCurveTo(0, 0.78, 0.08, 0.92, 0.25, 0.95)
  s.bezierCurveTo(0.55, 1.0, 1.0, 0.75, 1.0, 0.25)
  s.bezierCurveTo(1.0, -0.3, 0.15, -0.7, 0, -0.9)
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.45, bevelEnabled: true, bevelThickness: 0.28, bevelSize: 0.22, bevelSegments: 10, curveSegments: 40 })
  geo.center()
  return geo
}

/**
 * Il cuore 3D del Live BPM: batte al battito vero della fascia, l'anello
 * attorno accende la zona in cui sei e a ogni battito parte un'onda del
 * colore della zona. In pausa (o senza battito) resta fermo.
 *
 * Se il telefono non sa fare 3D si vede `riserva` (il cuoricino di prima).
 */
export default function Cuore3D({ bpm, zone, attivo, size, riserva }: {
  bpm: number | null | undefined; zone?: number; attivo: boolean; size: number; riserva?: ReactNode
}) {
  const el = useRef<HTMLDivElement>(null)
  const stato = useRef({ bpm, zone, attivo })
  stato.current = { bpm, zone, attivo }
  const [rotto, setRotto] = useState(false)

  useEffect(() => {
    const box = el.current
    if (!box) return
    let s: ReturnType<typeof montaScena>
    try { s = montaScena(box, { cam: [0, 0, 3.6], target: [0, 0, 0], fov: 36 }) } catch { setRotto(true); return }
    const scena = s.scene

    const mCuore = new THREE.MeshPhysicalMaterial({ color: 0xb3202a, roughness: 0.25, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.15, emissive: 0x400008 })
    const cuore = new THREE.Mesh(geomCuore(), mCuore)
    const SCALA_C = 0.55
    cuore.scale.setScalar(SCALA_C)
    scena.add(cuore)

    // L'anello delle 5 zone: un arco per zona, si accende quella in cui sei.
    const arco = Math.PI * 2 / 5 - 0.06
    const segm = ZONE_COLORI.map((c, i) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.045, 10, 60, arco), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.15, roughness: 0.4 }))
      m.rotation.z = Math.PI / 2 + 0.03 - i * Math.PI * 2 / 5 - arco
      scena.add(m)
      return m
    })

    const gOnda = new THREE.RingGeometry(0.6, 0.68, 64)
    const onde: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = []
    let fase = 0, tBatt = -9

    s.ticks.push((t, dt) => {
      const { bpm: b, zone: zz, attivo: a } = stato.current
      const z = zz ? zz - 1 : -1
      const colore = z >= 0 ? ZONE_COLORI[z] : ROSSO
      if (a && b) {
        fase += dt * b / 60
        if (fase >= 1) {
          fase -= 1; tBatt = t
          const o = new THREE.Mesh(gOnda, new THREE.MeshBasicMaterial({ color: colore, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }))
          o.userData.t = t
          scena.add(o); onde.push(o)
        }
      }
      // Il colpo: un battito forte e uno piu' piccolo subito dopo, come nel mockup.
      const tb = t - tBatt
      const k = 1 + 0.11 * Math.exp(-tb * 14) * (tb >= 0 ? 1 : 0) + (tb > 0.16 ? 0.06 * Math.exp(-(tb - 0.16) * 14) : 0)
      cuore.scale.setScalar(SCALA_C * k)
      cuore.rotation.y = Math.sin(t * 0.5) * 0.35
      mCuore.emissiveIntensity = 0.6 + 1.4 * Math.exp(-tb * 8)
      segm.forEach((m, i) => {
        m.material.emissiveIntensity = i === z ? 1.4 + 0.6 * Math.exp(-tb * 6) : 0.12
        m.scale.setScalar(i === z ? 1.03 : 1)
      })
      for (let i = onde.length - 1; i >= 0; i--) {
        const o = onde[i], kk = (t - o.userData.t) / 1.3
        o.scale.setScalar(1 + kk * 1.1)
        o.material.opacity = 0.45 * (1 - kk)
        o.material.color.setHex(colore)
        if (kk >= 1) { scena.remove(o); o.material.dispose(); onde.splice(i, 1) }
      }
    })

    return () => { s.smonta(); gOnda.dispose() }
  }, [])

  if (rotto) return <>{riserva ?? null}</>
  return <div ref={el} aria-hidden style={{ width: size, height: size, flex: 'none' }} />
}
