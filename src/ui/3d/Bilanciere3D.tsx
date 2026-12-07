import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { montaScena, luceStudio, ombre } from './base'

/** Dischi da gara: colore, raggio, spessore (scena 5 del mockup). */
const DISCHI: Record<number, [number, number, number]> = {
  25: [0xc0392b, 0.225, 0.03], 20: [0x2f5fb3, 0.225, 0.026], 15: [0xe2b928, 0.2, 0.024], 10: [0x2f8f4e, 0.165, 0.02],
  5: [0xe8e6e0, 0.115, 0.018], 2.5: [0xc0392b, 0.095, 0.016], 1.25: [0xb8b8b8, 0.08, 0.013],
}
const FINE_MANICOTTO = 1.09

/** Faccia del disco: colore pieno, filo chiaro sul bordo, «25 KG» in alto e «ETP» in basso. */
function facciaDisco(d: number) {
  const [col] = DISCHI[d], c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')!
  const chiaro = d === 5 || d === 15
  g.fillStyle = '#' + col.toString(16).padStart(6, '0'); g.fillRect(0, 0, 512, 512)
  g.strokeStyle = chiaro ? '#0003' : '#fff5'; g.lineWidth = 6; g.beginPath(); g.arc(256, 256, 236, 0, Math.PI * 2); g.stroke()
  g.lineWidth = 3; g.beginPath(); g.arc(256, 256, 120, 0, Math.PI * 2); g.stroke()
  g.fillStyle = chiaro ? '#1b1a17' : '#f3f1ec'; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.font = `700 ${d < 5 ? 70 : 84}px 'Barlow Condensed', Figtree, sans-serif`
  g.fillText(String(d).replace('.', ',') + ' KG', 256, 76 + (d < 5 ? 0 : 6))
  g.font = `600 46px 'Barlow Condensed', Figtree, sans-serif`; g.globalAlpha = 0.75; g.fillText('ETP', 256, 436)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}

/** Sfumatura radiale su tela (per il pavimento che sfuma nel buio e l'ombra sotto il bilanciere). */
function sfumatura(stop: [number, string][]) {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 6, 64, 64, 64)
  for (const [k, col] of stop) gr.addColorStop(k, col)
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
}

/**
 * Il bilanciere carico col tuo massimale stimato (scena 5 del mockup).
 *
 * `dischi` sono quelli per lato. Se c'e' `prima` (i dischi del record vecchio)
 * e' un record: i dischi nuovi entrano dai lati illuminati d'oro, partono le
 * scintille e compare la scritta RECORD. Si rivede toccando la scena.
 */
export default function Bilanciere3D({ dischi, prima, scritta, altezza }: {
  dischi: number[]; prima?: number[]; scritta?: string[]; altezza: number
}) {
  const el = useRef<HTMLDivElement>(null)
  const ban = useRef<HTMLDivElement>(null)
  const rivedi = useRef<() => void>(() => {})
  const [rotto, setRotto] = useState(false)
  const chiave = dischi.join('|') + '/' + (prima?.join('|') ?? '')

  useEffect(() => {
    const box = el.current
    if (!box) return
    let s: ReturnType<typeof montaScena>
    try { s = montaScena(box, { cam: [1.47, 0.5, 2.08], target: [0, -0.03, 0], fov: 36, giro: 0.063 }) } catch { setRotto(true); return }
    const scena = s.scene
    luceStudio(s) // si riflette nel cromo
    ombre(s, 1.6, [0.7, 3.4, 1.1]).intensity = 2

    const cromo = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, metalness: 1, roughness: 0.22 })
    const bar = new THREE.Group(); scena.add(bar)
    const cil = (r: number, l: number, x: number) => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 40), cromo)
      c.rotation.z = Math.PI / 2; c.position.x = x; c.castShadow = true; bar.add(c)
    }
    cil(0.014, 1.3, 0)
    for (const l of [1, -1]) { cil(0.026, 0.44, l * 0.88); cil(0.04, 0.03, l * 0.655) }
    const gruppo = new THREE.Group(); bar.add(gruppo)

    const FACCE: Record<number, THREE.Texture> = {}
    s.extra.push(() => Object.values(FACCE).forEach((t) => t.dispose()))
    /** Disco da gara: corpo col labbro sul bordo, facce coi kg scritti, mozzo in acciaio. Asse lungo x. */
    const disco = (d: number) => {
      const [col, r, sp] = DISCHI[d], h = sp / 2, f = h * 0.72, rf = r * 0.9, rh = Math.min(0.05, r * 0.5)
      const mCorpo = new THREE.MeshStandardMaterial({ color: col, roughness: 0.5, metalness: 0.05, emissive: 0x000000, side: THREE.DoubleSide })
      const mFaccia = new THREE.MeshStandardMaterial({ map: (FACCE[d] ??= facciaDisco(d)), roughness: 0.55, metalness: 0.05, emissive: 0x000000 })
      const prof = [[rh, -f], [rf, -f], [rf, -h], [r - 0.003, -h], [r, -h + 0.003], [r, h - 0.003], [r - 0.003, h], [rf, h], [rf, f], [rh, f]].map(([a, b]) => new THREE.Vector2(a, b))
      const gCorpo = new THREE.LatheGeometry(prof, 64); gCorpo.rotateZ(-Math.PI / 2)
      const g = new THREE.Group(), corpo = new THREE.Mesh(gCorpo, mCorpo)
      corpo.castShadow = corpo.receiveShadow = true; g.add(corpo)
      for (const sg of [1, -1]) {
        const fg = new THREE.RingGeometry(rh, rf, 64, 1); fg.rotateY(sg * Math.PI / 2)
        const fm = new THREE.Mesh(fg, mFaccia); fm.position.x = sg * (f + 0.0005); g.add(fm)
      }
      const mozzo = new THREE.Mesh(new THREE.CylinderGeometry(rh, rh, sp + 0.008, 40, 1, true), cromo)
      mozzo.rotation.z = Math.PI / 2; g.add(mozzo)
      for (const sg of [1, -1]) {
        const b = new THREE.Mesh(new THREE.TorusGeometry(rh, 0.004, 8, 40), cromo)
        b.rotation.y = Math.PI / 2; b.position.x = sg * (h + 0.004); g.add(b)
      }
      g.userData.mats = [mCorpo, mFaccia]
      return g
    }

    // Pavimento in gomma da palestra (Poly Haven, CC0) che sfuma nel buio, e ombra morbida sotto il bilanciere.
    const tl = new THREE.TextureLoader()
    const tex = (f: string, srgb = false) => {
      const t = tl.load(`${import.meta.env.BASE_URL}${f}`)
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.anisotropy = 4
      if (srgb) t.colorSpace = THREE.SRGBColorSpace
      return t
    }
    const pav = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshStandardMaterial({
      map: tex('mockup-3d-gomma-diff.jpg', true), normalMap: tex('mockup-3d-gomma-nor_gl.jpg'), normalScale: new THREE.Vector2(0.6, 0.6),
      color: 0xffffff, roughness: 0.9, envMapIntensity: 0.7, transparent: true,
      alphaMap: sfumatura([[0, '#fff'], [0.55, '#bbb'], [1, '#000']]),
    }))
    pav.rotation.x = -Math.PI / 2; pav.position.y = -0.226; pav.receiveShadow = true; scena.add(pav)
    const ombraBar = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.75), new THREE.MeshBasicMaterial({
      map: sfumatura([[0, 'rgba(0,0,0,.6)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false,
    }))
    ombraBar.rotation.x = -Math.PI / 2; ombraBar.position.y = -0.224; scena.add(ombraBar)

    // Scintille del record.
    const NP = 160, ppos = new Float32Array(NP * 3), pvel: THREE.Vector3[] = []
    const gpp = new THREE.BufferGeometry(); gpp.setAttribute('position', new THREE.BufferAttribute(ppos, 3))
    const sc = new THREE.Points(gpp, new THREE.PointsMaterial({ color: 0xead27a, size: 0.025, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
    scena.add(sc)

    let nuovi: THREE.Group[] = [], tRec = -99
    const metti = (animaDa: number[] | null) => {
      while (gruppo.children.length) {
        const c = gruppo.children.pop()!
        c.traverse((o) => {
          const m = o as THREE.Mesh
          if (m.isMesh) { m.geometry.dispose(); if (m.material !== cromo) (m.material as THREE.Material).dispose() }
        })
      }
      nuovi = []
      for (const l of [1, -1]) {
        let x = 0.675
        dischi.forEach((d, i) => {
          const sp = DISCHI[d]?.[2]
          if (sp == null || x + sp > FINE_MANICOTTO) return // non ci sta sul manicotto: si ferma qui
          const m = disco(d)
          m.position.x = l * (x + sp / 2); m.userData.x = m.position.x; gruppo.add(m); x += sp + 0.002
          if (animaDa && animaDa[i] !== d) nuovi.push(m)
        })
      }
    }
    const record = () => {
      if (!prima) return
      metti(prima); tRec = s.ora() + 0.35
      pvel.length = 0
      for (let i = 0; i < NP; i++) {
        const l = i % 2 ? 1 : -1
        ppos[i * 3] = l * 0.8; ppos[i * 3 + 1] = 0; ppos[i * 3 + 2] = 0
        pvel.push(new THREE.Vector3(l * (0.3 + Math.random() * 0.9), (Math.random() - 0.3) * 1.4, (Math.random() - 0.5) * 1.4))
      }
    }
    rivedi.current = record
    if (prima) record(); else metti(null)

    s.ticks.push((t, dt) => {
      const k = t - tRec
      for (const m of nuovi) {
        const e = Math.min(1, Math.max(0, k / 0.7)), ee = 1 - Math.pow(1 - e, 3)
        m.position.x = m.userData.x + Math.sign(m.userData.x) * (1 - ee) * 0.7
        for (const mm of m.userData.mats as THREE.MeshStandardMaterial[]) { mm.emissive.setHex(0xd4af37); mm.emissiveIntensity = Math.max(0, 1.2 - Math.max(0, k) * 0.6) }
      }
      if (k >= 0 && k < 2 && pvel.length) {
        for (let i = 0; i < NP; i++) { ppos[i * 3] += pvel[i].x * dt; ppos[i * 3 + 1] += pvel[i].y * dt; ppos[i * 3 + 2] += pvel[i].z * dt; pvel[i].y -= dt * 0.9 }
        gpp.attributes.position.needsUpdate = true; sc.material.opacity = Math.max(0, 1 - k / 1.6)
      } else sc.material.opacity = 0
      const b = ban.current
      if (b) { const on = k >= 0 && k < 2.2; b.style.opacity = on ? '1' : '0'; b.style.transform = `translate(-50%, -50%) scale(${on ? 1 : 0.8})` }
      bar.rotation.x = Math.sin(t * 0.6) * 0.05
    })

    return () => { rivedi.current = () => {}; s.smonta() }
  }, [chiave]) // eslint-disable-line react-hooks/exhaustive-deps

  if (rotto) return null
  return (
    <div ref={el} onClick={() => rivedi.current()} aria-hidden
      style={{ position: 'relative', width: '100%', height: altezza, cursor: prima ? 'pointer' : undefined }}>
      {prima && (
        <div ref={ban} style={{ position: 'absolute', left: '50%', top: '40%', transform: 'translate(-50%, -50%) scale(.8)', opacity: 0, pointerEvents: 'none', textAlign: 'center', transition: 'opacity .35s, transform .35s', zIndex: 1, width: '88%' }}>
          <div style={{ fontSize: 11, letterSpacing: '.2em', color: 'var(--gold)', fontWeight: 700 }}>RECORD</div>
          {scritta?.map((r, i) => (
            <div key={i} style={{ fontFamily: i ? 'var(--f-numeri)' : 'var(--f-tit, inherit)', fontSize: i ? 32 : 18, lineHeight: 1.1, fontWeight: 700, textShadow: '0 2px 20px #000' }}>{r}</div>
          ))}
        </div>
      )}
    </div>
  )
}
