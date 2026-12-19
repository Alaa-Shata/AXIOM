import { Canvas, extend, useFrame, useThree, type ThreeElement } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Process } from '../lib/plant'
import { supplyOf } from '../lib/plant'

extend({ OrbitControls })

export type ViewId = 'overview' | 'reservoir' | 'pumps' | 'valve' | 'sensors' | 'station' | 'homes'
export type Tone = 'normal' | 'blocked' | 'breach' | 'lockdown'
export interface Sim { angle: number; process: Process; pump: boolean }
/** One command on its way: where it stopped and what became of it. */
export interface Signal { id: number; hostile: boolean; stop: 'station' | 'valve'; outcome: 'ok' | 'blocked' | 'breach' }
type SimRef = RefObject<Sim>
type V3 = [number, number, number]

const VIEWS: Record<ViewId, { from: V3; to: V3 }> = {
  overview: { from: [7, 12.5, 37], to: [2.6, 3.1, -1] },
  reservoir: { from: [-13, 7, 14], to: [-17, 3.6, 0] },
  pumps: { from: [-4.6, 5, 8.6], to: [-7.8, 1.6, 0] },
  valve: { from: [5, 5.2, 8], to: [2, 2.7, 0] },
  sensors: { from: [8.6, 4.4, 7.5], to: [6.8, 2.4, 0] },
  station: { from: [8, 6, 1.5], to: [1.6, 2.2, -10] },
  homes: { from: [11.5, 9, 15], to: [20.5, 1, -0.5] },
}
const LABELS: { id: ViewId; name: string; at: V3; value: (s: Sim) => string }[] = [
  { id: 'reservoir', name: 'Reservoir', at: [-17, 8.6, 0], value: (s) => `${Math.round(s.process.level)} %` },
  { id: 'pumps', name: 'Pumps', at: [-7.8, 4.5, 0], value: (s) => (!s.pump ? 'stopped' : s.process.flow < 2 ? 'minimum flow' : 'running') },
  { id: 'valve', name: 'Main valve', at: [2, 5.9, 0], value: (s) => `${Math.round(s.angle)}°` },
  { id: 'sensors', name: 'Virtual sensors', at: [8.2, 4.2, 0], value: (s) => `${Math.round(s.process.flow)} m³/h` },
  { id: 'station', name: 'Control station', at: [1, 7.4, -10], value: () => '' },
  { id: 'homes', name: 'Homes', at: [20.5, 6.4, -2], value: (s) => `${s.process.network.toFixed(1)} bar` },
]

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const rad = THREE.MathUtils.degToRad

// ---- drawn textures: nothing is downloaded, so the scene works offline ----
function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat) }
  return t
}
/** The same "random" numbers every time. */
const noise = (i: number) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x) }

const groundTexture = canvasTexture(512, 512, (c) => {
  c.fillStyle = '#40342b'
  c.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 5200; i++) {
    const v = 48 + Math.floor(noise(i) * 46)
    c.fillStyle = `rgba(${v + 12},${v + 3},${v - 5},0.35)`
    c.fillRect(noise(i + 0.3) * 512, noise(i + 0.6) * 512, 1 + noise(i + 0.9) * 3, 1 + noise(i + 0.2) * 3)
  }
  c.strokeStyle = 'rgba(20,16,14,0.85)'
  c.lineWidth = 3
  c.strokeRect(0, 0, 512, 512)
}, [14, 10])
const platesTexture = canvasTexture(512, 256, (c) => {
  c.fillStyle = '#7d6250'
  c.fillRect(0, 0, 512, 256)
  for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
    const v = 150 + Math.floor(noise(x * 7 + y * 31) * 34)
    c.fillStyle = `rgb(${v - 22},${v - 56},${v - 78})`
    c.fillRect(x * 64 + (y % 2) * 32 + 1, y * 64 + 1, 62, 62)
  }
  for (let i = 0; i < 70; i++) { c.fillStyle = `rgba(52,26,16,${noise(i) * 0.4})`; c.fillRect(noise(i + 5) * 512, noise(i + 9) * 256, 2, 14 + noise(i + 3) * 60) }
}, [3, 1])
const flowTexture = canvasTexture(512, 512, (c) => {
  c.fillStyle = '#2f6f7c'
  c.fillRect(0, 0, 512, 512)
  c.lineCap = 'round'
  for (let i = 0; i < 420; i++) {
    const [x, y, l, w] = [noise(i) * 512, noise(i + 40) * 512, 40 + noise(i + 80) * 150, 2 + noise(i + 2) * 5]
    const color = noise(i + 7) > 0.45 ? '206,232,232' : '12,48,58'
    for (const dy of [0, -512]) { // drawn twice, so it repeats without a seam
      const g = c.createLinearGradient(0, y + dy, 0, y + dy + l)
      g.addColorStop(0, `rgba(${color},0)`); g.addColorStop(0.5, `rgba(${color},0.42)`); g.addColorStop(1, `rgba(${color},0)`)
      c.strokeStyle = g
      c.lineWidth = w
      c.beginPath()
      c.moveTo(x, y + dy)
      c.bezierCurveTo(x + 7, y + dy + l / 3, x - 7, y + dy + (l * 2) / 3, x, y + dy + l)
      c.stroke()
    }
  }
}, [1, 1])
const hazardTexture = canvasTexture(128, 32, (c) => {
  c.fillStyle = '#c49a4a'
  c.fillRect(0, 0, 128, 32)
  c.fillStyle = '#14100e'
  for (let x = -32; x < 160; x += 32) { c.beginPath(); c.moveTo(x, 32); c.lineTo(x + 16, 32); c.lineTo(x + 48, 0); c.lineTo(x + 32, 0); c.fill() }
}, [8, 1])
const screensTexture = canvasTexture(1024, 256, (c) => {
  c.fillStyle = '#14100e'
  c.fillRect(0, 0, 1024, 256)
  for (let s = 0; s < 5; s++) {
    const x = 16 + s * 202
    c.fillStyle = '#2a1e18'
    c.fillRect(x, 26, 186, 200)
    c.strokeStyle = s % 2 ? '#e8d9bf' : '#e0b868'
    c.lineWidth = 4
    c.beginPath()
    for (let i = 0; i <= 20; i++) c.lineTo(x + 12 + i * 8, 130 + Math.sin(i * 0.8 + s * 2) * 24 - noise(i + s * 30) * 22)
    c.stroke()
    c.fillStyle = '#c49a4a'
    for (let i = 0; i < 5; i++) c.fillRect(x + 12, 176 + i * 9, 40 + noise(s * 9 + i) * 110, 4)
  }
})
const flatsTexture = canvasTexture(256, 256, (c) => {
  c.fillStyle = '#54443a'
  c.fillRect(0, 0, 256, 256)
  for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) {
    c.fillStyle = noise(x * 13 + y * 7) > 0.42 ? '#ffcf82' : '#1f1713'
    c.fillRect(12 + x * 41, 14 + y * 49, 25, 28)
  }
})
const skyTexture = canvasTexture(16, 512, (c) => {
  const g = c.createLinearGradient(0, 0, 0, 512)
  for (const [stop, color] of [[0, '#0b0807'], [0.28, '#1b1210'], [0.4, '#43231a'], [0.462, '#8a3f26'], [0.492, '#dc8a48'], [0.503, '#7a3a24'], [0.52, '#1d1411'], [1, '#100c0a']] as [number, string][]) g.addColorStop(stop, color)
  c.fillStyle = g
  c.fillRect(0, 0, 16, 512)
})
const glowTexture = canvasTexture(64, 64, (c) => {
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.4)'); g.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = g
  c.fillRect(0, 0, 64, 64)
})

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
const M = {
  steel: std({ color: '#a58d78', metalness: 0.92, roughness: 0.32 }),
  shell: std({ color: '#8d6a54', metalness: 0.8, roughness: 0.36, side: THREE.DoubleSide }),
  galvanised: std({ color: '#6f6055', metalness: 0.65, roughness: 0.5 }),
  plates: std({ map: platesTexture, metalness: 0.55, roughness: 0.46, side: THREE.DoubleSide }),
  blue: std({ color: '#8a2f22', metalness: 0.4, roughness: 0.36 }),
  dark: std({ color: '#2a201b', metalness: 0.6, roughness: 0.5 }),
  yellow: std({ color: '#c49a4a', metalness: 0.85, roughness: 0.32 }),
  hazard: std({ map: hazardTexture, roughness: 0.6 }),
  concrete: std({ color: '#7b6c5f', roughness: 0.92 }),
  ground: std({ map: groundTexture, roughness: 0.9, metalness: 0.05 }),
  road: std({ color: '#221b17', roughness: 0.95 }),
  grass: std({ color: '#2d2c1e', roughness: 1 }),
  trunk: std({ color: '#3d3027', roughness: 1 }),
  skyline: std({ color: '#1a1210', roughness: 1 }),
  leaves: std({ color: '#4a4a2a', roughness: 1, flatShading: true }),
  wall: std({ color: '#a08c76', roughness: 0.9 }),
  wall2: std({ color: '#77604f', roughness: 0.9 }),
  roof: std({ color: '#6d3c31', roughness: 0.85 }),
  roof2: std({ color: '#352822', roughness: 0.8 }),
  flats: std({ map: flatsTexture, roughness: 0.85, emissive: '#ffffff', emissiveMap: flatsTexture, emissiveIntensity: 0.35 }),
  window: std({ color: '#ffd58c', emissive: '#ffb84d', emissiveIntensity: 1.1 }),
  lamp: std({ color: '#fff3d6', emissive: '#ffdf9e', emissiveIntensity: 3 }),
  screens: std({ map: screensTexture, emissive: '#ffffff', emissiveMap: screensTexture, emissiveIntensity: 1.5 }),
  glass: new THREE.MeshStandardMaterial({ color: '#f0e2c8', transparent: true, opacity: 0.11, roughness: 0.05, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide }),
  tankWater: std({ color: '#3f828e', emissive: '#1d4d57', emissiveIntensity: 0.55, transparent: true, opacity: 0.82, roughness: 0.15 }),
  surface: std({ color: '#9cc9cc', emissive: '#2f6c76', emissiveIntensity: 0.5, roughness: 0.08, metalness: 0.2, flatShading: true }),
}
// Upstream water is always there; downstream water disappears when the line runs empty.
const flowing = () => std({ map: flowTexture, emissive: '#79b6bd', emissiveMap: flowTexture, emissiveIntensity: 0.75, roughness: 0.2, transparent: true, opacity: 0.95 })
const upstream = flowing()
const downstream = flowing()

// ---- geometry helpers ----
/** A line through points with rounded corners. */
function route(points: V3[], bend = 0.5) {
  const p = points.map((v) => new THREE.Vector3(...v))
  const path = new THREE.CurvePath<THREE.Vector3>()
  let from = p[0]
  for (let i = 1; i < p.length - 1; i++) {
    const r = Math.min(bend, p[i].distanceTo(p[i - 1]) / 2, p[i].distanceTo(p[i + 1]) / 2)
    const a = p[i].clone().lerp(p[i - 1], r / p[i].distanceTo(p[i - 1]))
    const b = p[i].clone().lerp(p[i + 1], r / p[i].distanceTo(p[i + 1]))
    if (from.distanceTo(a) > 1e-4) path.add(new THREE.LineCurve3(from, a))
    path.add(new THREE.QuadraticBezierCurve3(a, p[i], b))
    from = b
  }
  path.add(new THREE.LineCurve3(from, p[p.length - 1]))
  return path
}

/** Solid pipe, or with `flow` the moving water inside: its texture runs along the line. */
function Tube({ points, r, flow, bend }: { points: V3[]; r: number; flow?: 'up' | 'down'; bend?: number }) {
  const geometry = useMemo(() => {
    const path = route(points, bend ?? r * 2.2)
    const g = new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, Math.max(12, Math.ceil(path.getLength() * 5)), r, flow ? 10 : 18)
    if (flow) {
      const uv = g.attributes.uv
      const length = path.getLength() / 3
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * length)
    }
    return g
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // the layout never changes
  return <mesh geometry={geometry} material={flow ? (flow === 'up' ? upstream : downstream) : M.steel} castShadow={!flow} receiveShadow={!flow} />
}

const flangeGeometry = (() => {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(1.36, 1.36, 0.22, 32).toNonIndexed()]
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5
    parts.push(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 6).toNonIndexed().translate(Math.cos(a) * 1.18, 0, Math.sin(a) * 1.18))
  }
  return mergeGeometries(parts).rotateZ(Math.PI / 2)
})()
const Flange = ({ x, r = 0.62, y = 2 }: { x: number; r?: number; y?: number }) => <mesh geometry={flangeGeometry} material={M.blue} position={[x, y, 0]} scale={r} castShadow />

/** Main line section along x, cut open towards the visitor so that the water is visible. */
function CutPipe({ from, to, flow, r = 0.62 }: { from: number; to: number; flow: 'up' | 'down'; r?: number }) {
  const length = to - from
  return (
    <>
      <group position={[(from + to) / 2, 2, 0]} rotation-z={-Math.PI / 2}>
        <mesh material={M.shell} castShadow receiveShadow><cylinderGeometry args={[r, r, length, 40, 1, true, rad(42), rad(212)]} /></mesh>
        <mesh material={M.glass}><cylinderGeometry args={[r, r, length, 40, 1, true]} /></mesh>
      </group>
      <Tube points={[[from, 2, 0], [to, 2, 0]]} r={r * 0.9} flow={flow} />
      <Flange x={from} /><Flange x={to} />
    </>
  )
}

function Sign({ text, at, size = [1.5, 0.45], turn = 0, color = '#14100e' }: { text: string; at: V3; size?: [number, number]; turn?: number; color?: string }) {
  const texture = useMemo(() => canvasTexture(512, Math.round((512 * size[1]) / size[0]), (c) => {
    const { width, height } = c.canvas
    c.fillStyle = color
    c.fillRect(0, 0, width, height)
    c.strokeStyle = '#c49a4a'
    c.lineWidth = 8
    c.strokeRect(8, 8, width - 16, height - 16)
    c.fillStyle = '#e8d9bf'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = `600 ${height * 0.56}px "Barlow Condensed", sans-serif`
    c.fillText(text, width / 2, height / 2 + 4, width - 40)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])
  return <mesh position={at} rotation-y={turn}><planeGeometry args={size} /><meshStandardMaterial map={texture} emissive="#ffffff" emissiveMap={texture} emissiveIntensity={0.35} roughness={0.6} /></mesh>
}

function Repeated({ at, scale, children, material, shadow }: { at: V3[]; scale?: (i: number) => V3; children: ReactNode; material: THREE.Material; shadow?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const o = new THREE.Object3D()
    at.forEach((p, i) => { o.position.set(...p); o.scale.set(...(scale?.(i) ?? [1, 1, 1])); o.updateMatrix(); ref.current!.setMatrixAt(i, o.matrix) })
    ref.current!.instanceMatrix.needsUpdate = true
    ref.current!.computeBoundingSphere()
  })
  return <instancedMesh ref={ref} args={[undefined, undefined, at.length]} material={material} castShadow={shadow} receiveShadow>{children}</instancedMesh>
}

const Glow = ({ at, size, color, opacity = 0.7 }: { at: V3; size: number; color: string; opacity?: number }) => (
  <sprite position={at} scale={size}><spriteMaterial map={glowTexture} color={color} transparent opacity={opacity} depthWrite={false} blending={THREE.AdditiveBlending} /></sprite>
)

// ---- equipment ----
function Reservoir({ sim }: { sim: SimRef }) {
  const water = useRef<THREE.Mesh>(null)
  const surface = useRef<THREE.Mesh>(null)
  const ripples = useMemo(() => new THREE.RingGeometry(0.01, 4.82, 40, 9), [])
  const shown = useRef(sim.current.process.level)
  useFrame(({ clock }, delta) => {
    shown.current = THREE.MathUtils.damp(shown.current, sim.current.process.level, 3, delta)
    const h = Math.max(0.05, (shown.current / 100) * 6.5)
    water.current!.scale.y = h
    water.current!.position.y = 0.45 + h / 2
    surface.current!.position.y = 0.46 + h
    const p = ripples.attributes.position
    const strength = 0.025 + sim.current.process.flow / 2600
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 2.1 + clock.elapsedTime * 1.9) * strength + Math.cos(p.getY(i) * 2.7 - clock.elapsedTime * 1.4) * strength)
    p.needsUpdate = true
  })
  const posts = useMemo(() => Array.from({ length: 28 }, (_, i): V3 => [Math.sin((i * Math.PI) / 14) * 5.85, 7.65, Math.cos((i * Math.PI) / 14) * 5.85]), [])
  return (
    <group position={[-17, 0, 0]}>
      <mesh material={M.concrete} position-y={0.22} receiveShadow castShadow><cylinderGeometry args={[5.9, 6.1, 0.45, 56]} /></mesh>
      <mesh material={M.plates} position-y={3.8} castShadow receiveShadow><cylinderGeometry args={[5, 5, 6.8, 64, 1, true, rad(68), rad(264)]} /></mesh>
      <mesh material={M.glass} position-y={3.8}><cylinderGeometry args={[4.97, 4.97, 6.8, 30, 1, true, rad(-28), rad(96)]} /></mesh>
      {[0.6, 2.7, 4.9, 7.1].map((y) => <mesh key={y} material={M.galvanised} position-y={y} rotation-x={Math.PI / 2} castShadow><torusGeometry args={[5.04, 0.085, 8, 72]} /></mesh>)}
      {[-28, 68].map((d) => <mesh key={d} material={M.blue} position={[Math.sin(rad(d)) * 5, 3.8, Math.cos(rad(d)) * 5]} rotation-y={rad(d)} castShadow><boxGeometry args={[0.3, 6.9, 0.3]} /></mesh>)}
      <mesh ref={water} material={M.tankWater}><cylinderGeometry args={[4.84, 4.84, 1, 56]} /></mesh>
      <mesh ref={surface} geometry={ripples} material={M.surface} rotation-x={-Math.PI / 2} />
      {[1, 2, 3].map((i) => <mesh key={i} material={M.yellow} position={[Math.sin(rad(-24)) * 5.03, 0.45 + i * 1.625, Math.cos(rad(-24)) * 5.03]} rotation-y={rad(-24)}><boxGeometry args={[0.55, 0.06, 0.05]} /></mesh>)}
      {/* walkway */}
      <mesh material={M.galvanised} position-y={7.2} rotation-x={-Math.PI / 2} receiveShadow castShadow><ringGeometry args={[4.95, 5.95, 56]} /></mesh>
      <Repeated at={posts} material={M.yellow}><cylinderGeometry args={[0.035, 0.035, 0.95, 6]} /></Repeated>
      {[7.65, 8.1].map((y) => <mesh key={y} material={M.yellow} position-y={y} rotation-x={Math.PI / 2}><torusGeometry args={[5.85, 0.035, 6, 72]} /></mesh>)}
      {/* ladder */}
      <group rotation-y={rad(84)} position={[0, 0, 0]}>
        {[-0.28, 0.28].map((x) => <mesh key={x} material={M.yellow} position={[x, 3.9, 5.25]}><boxGeometry args={[0.06, 7.6, 0.06]} /></mesh>)}
        <Repeated at={Array.from({ length: 18 }, (_, i): V3 => [0, 0.6 + i * 0.4, 5.25])} material={M.yellow}><boxGeometry args={[0.56, 0.04, 0.04]} /></Repeated>
      </group>
      {/* inlet */}
      <Tube points={[[-3, 0.3, -9], [-3, 0.6, -6.6], [-3, 8.4, -6.6], [-2.2, 8.4, -2.2], [-2.2, 7.6, -2.2]]} r={0.3} />
      <Tube points={[[-2.2, 7.6, -2.2], [-2.2, 2.4, -2.2]]} r={0.2} flow="up" />
      <Sign text="T-100" at={[0.2, 5.9, 5.12]} size={[1.9, 0.6]} turn={0.04} />
    </group>
  )
}

const finGeometry = mergeGeometries(Array.from({ length: 20 }, (_, i) => new THREE.BoxGeometry(1.5, 0.05, 1.24).rotateX((i * Math.PI) / 20)))

function Pump({ z, name, duty, sim }: { z: number; name: string; duty: boolean; sim: SimRef }) {
  const shaft = useRef<THREE.Group>(null)
  const lamp = useRef<THREE.MeshBasicMaterial>(null)
  const speed = useRef(0)
  useFrame((_, delta) => {
    const run = duty && sim.current.pump
    speed.current = THREE.MathUtils.damp(speed.current, run ? 5 + sim.current.process.flow / 9 : 0, 1.6, delta)
    shaft.current!.rotation.x += speed.current * delta
    lamp.current!.color.set(run ? '#4fc795' : duty ? '#ff6a4c' : '#f0a94a')
  })
  return (
    <group position={[0, 0, z]}>
      <mesh material={M.concrete} position={[-7.7, 0.2, 0]} castShadow receiveShadow><boxGeometry args={[4.3, 0.4, 2]} /></mesh>
      <mesh material={M.dark} position={[-7.7, 0.48, 0]} castShadow><boxGeometry args={[3.8, 0.16, 1.3]} /></mesh>
      {/* casing with its upward outlet */}
      <mesh material={M.blue} position={[-9, 1.2, 0]} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[0.82, 0.82, 0.55, 36]} /></mesh>
      <mesh material={M.blue} position={[-9, 1.2, 0]} rotation-y={Math.PI / 2} castShadow><torusGeometry args={[0.7, 0.26, 14, 36]} /></mesh>
      <mesh material={M.blue} position={[-8.55, 1.2, 0]} rotation-z={-Math.PI / 2} castShadow><cylinderGeometry args={[0.28, 0.6, 0.45, 24]} /></mesh>
      {/* shaft and coupling */}
      <group ref={shaft} position={[-8.05, 1.2, 0]}>
        <mesh material={M.steel} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.11, 0.11, 0.9, 16]} /></mesh>
        <mesh material={M.steel} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.25, 0.25, 0.2, 20]} /></mesh>
        {[0, 1, 2].map((i) => <mesh key={i} material={M.yellow} rotation-x={(i * Math.PI) / 3}><boxGeometry args={[0.24, 0.56, 0.07]} /></mesh>)}
      </group>
      {/* motor */}
      <mesh material={M.galvanised} position={[-6.8, 1.2, 0]} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[0.54, 0.54, 1.7, 32]} /></mesh>
      <mesh geometry={finGeometry} material={M.galvanised} position={[-6.8, 1.2, 0]} castShadow />
      <mesh material={M.dark} position={[-5.85, 1.2, 0]} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[0.6, 0.66, 0.3, 32]} /></mesh>
      <mesh material={M.dark} position={[-6.8, 1.95, 0]} castShadow><boxGeometry args={[0.6, 0.35, 0.5]} /></mesh>
      <mesh position={[-6.8, 2.2, 0]}><sphereGeometry args={[0.1, 14, 10]} /><meshBasicMaterial ref={lamp} toneMapped={false} /></mesh>
      {[-7.4, -6.2].map((x) => <mesh key={x} material={M.dark} position={[x, 0.65, 0]}><boxGeometry args={[0.25, 0.3, 1]} /></mesh>)}
      <Tube points={[[-12.4, 1.2, -z], [-11, 1.2, -z], [-11, 1.2, 0], [-9.2, 1.2, 0]]} r={0.34} bend={0.6} />
      <Tube points={[[-9, 1.7, 0], [-9, 3.1, 0], [-4.4, 3.1, 0], [-4.4, 3.1, -z]]} r={0.3} bend={0.6} />
      <Sign text={name} at={[-7.7, 0.22, 1.02]} size={[1.1, 0.3]} />
    </group>
  )
}

function MainValve({ sim, known, green, red }: { sim: SimRef; known: boolean; green: boolean; red: boolean }) {
  const stem = useRef<THREE.Group>(null)
  const wheel = useRef<THREE.Group>(null)
  const angle = useRef(sim.current.angle)
  useFrame((_, delta) => {
    angle.current = THREE.MathUtils.damp(angle.current, sim.current.angle, 9, delta)
    stem.current!.rotation.y = rad(angle.current)
    wheel.current!.rotation.z = rad(angle.current * 6) // geared down
  })
  return (
    <group position={[2, 2, 0]}>
      <group rotation-z={-Math.PI / 2}>
        <mesh material={M.shell} castShadow><cylinderGeometry args={[0.98, 0.98, 1.5, 48, 1, true, rad(48), rad(200)]} /></mesh>
        <mesh material={M.glass}><cylinderGeometry args={[0.98, 0.98, 1.5, 48, 1, true]} /></mesh>
      </group>
      <Tube points={[[-1.1, 0, 0], [-0.05, 0, 0]]} r={0.56} flow="up" />
      <Tube points={[[0.05, 0, 0], [1.1, 0, 0]]} r={0.56} flow="down" />
      <Flange x={-0.85} y={0} r={0.84} /><Flange x={0.85} y={0} r={0.84} />
      <mesh material={M.blue} position-y={1.2} castShadow><cylinderGeometry args={[0.34, 0.46, 0.8, 28]} /></mesh>
      <mesh material={M.blue} position-y={1.62} castShadow><cylinderGeometry args={[0.58, 0.58, 0.14, 28]} /></mesh>
      {/* actuator */}
      <mesh material={M.blue} position-y={2.15} castShadow><boxGeometry args={[1.5, 0.9, 1.15]} /></mesh>
      <mesh material={M.hazard} position={[0, 1.78, 0.585]}><planeGeometry args={[1.5, 0.14]} /></mesh>
      <mesh material={M.dark} position={[-1.05, 2.15, 0]} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[0.36, 0.36, 0.7, 24]} /></mesh>
      <Sign text="CV-101" at={[-0.1, 2.3, 0.585]} size={[0.8, 0.26]} />
      <mesh position={[0.45, 2.42, 0.6]}><sphereGeometry args={[0.075, 14, 10]} /><meshBasicMaterial color={green ? '#2bff9f' : '#123c2c'} toneMapped={false} /></mesh>
      <mesh position={[0.45, 2.18, 0.6]}><sphereGeometry args={[0.075, 14, 10]} /><meshBasicMaterial color={red ? '#ff2a30' : '#421517'} toneMapped={false} /></mesh>
      <group ref={wheel} position={[0.1, 2.1, -0.75]}>
        <mesh material={M.yellow} castShadow><torusGeometry args={[0.5, 0.045, 10, 32]} /></mesh>
        {[0, 1, 2].map((i) => <mesh key={i} material={M.yellow} rotation-z={(i * Math.PI) / 3}><boxGeometry args={[1, 0.05, 0.04]} /></mesh>)}
      </group>
      {/* dial: 0 degrees across the pipe, 90 along it */}
      <mesh material={M.dark} position-y={2.63}><cylinderGeometry args={[0.56, 0.6, 0.08, 36]} /></mesh>
      {Array.from({ length: 10 }, (_, i) => {
        const a = rad(i * 10 + 90)
        return <mesh key={i} material={M.lamp} position={[Math.cos(a) * 0.48, 2.69, -Math.sin(a) * -0.48]} rotation-y={-a}><boxGeometry args={[i % 9 ? 0.07 : 0.14, 0.02, 0.025]} /></mesh>
      })}
      <group ref={stem}>
        <mesh material={M.steel} position-y={1.2}><cylinderGeometry args={[0.08, 0.08, 3.1, 16]} /></mesh>
        <mesh rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[0.575, 0.575, 0.09, 40]} /><meshStandardMaterial color={known ? '#d9aa55' : '#5a4a3e'} metalness={0.6} roughness={0.3} /></mesh>
        <mesh position={[0, 2.78, 0.16]}><boxGeometry args={[0.1, 0.07, 0.62]} /><meshStandardMaterial color="#ffce4a" emissive="#f0a92e" emissiveIntensity={0.8} /></mesh>
      </group>
    </group>
  )
}

/** Field transmitter. Its values come from the model: the prototype has no such sensors. */
const Transmitter = ({ x, name }: { x: number; name: string }) => (
  <group position={[x, 2, 0]}>
    <mesh material={M.steel} position-y={0.95}><cylinderGeometry args={[0.07, 0.07, 0.8, 12]} /></mesh>
    <mesh material={M.blue} position-y={1.5} rotation-x={Math.PI / 2} castShadow><cylinderGeometry args={[0.34, 0.34, 0.42, 28]} /></mesh>
    <mesh position={[0, 1.5, 0.22]}><circleGeometry args={[0.26, 28]} /><meshStandardMaterial color="#3a2a18" emissive="#f0c476" emissiveIntensity={0.8} /></mesh>
    <Sign text={name} at={[0, 2.06, 0.1]} size={[0.8, 0.24]} />
  </group>
)

function Station({ alarm }: { alarm: boolean }) {
  return (
    <group position={[1, 0, -10.5]}>
      <mesh material={M.concrete} position-y={0.15} receiveShadow><boxGeometry args={[9.4, 0.3, 5.6]} /></mesh>
      <mesh material={M.wall2} position-y={1.95} castShadow receiveShadow><boxGeometry args={[8.4, 3.3, 4.6]} /></mesh>
      <mesh material={M.dark} position-y={3.75} castShadow><boxGeometry args={[9, 0.28, 5.2]} /></mesh>
      <mesh material={M.hazard} position={[0, 0.42, 2.31]}><planeGeometry args={[8.4, 0.18]} /></mesh>
      {/* operators' window with the screens behind it */}
      <mesh material={M.screens} position={[-0.9, 2.2, 2.315]}><planeGeometry args={[5.6, 1.4]} /></mesh>
      {[-3.75, -2.33, -0.9, 0.53, 1.95].map((x) => <mesh key={x} material={M.dark} position={[x, 2.2, 2.35]}><boxGeometry args={[0.08, 1.5, 0.08]} /></mesh>)}
      {[1.46, 2.94].map((y) => <mesh key={y} material={M.dark} position={[-0.9, y, 2.35]}><boxGeometry args={[5.8, 0.09, 0.1]} /></mesh>)}
      <mesh material={M.dark} position={[3.1, 1.5, 2.33]}><boxGeometry args={[1.1, 2.3, 0.08]} /></mesh>
      <mesh material={M.lamp} position={[3.1, 2.82, 2.4]}><boxGeometry args={[0.7, 0.08, 0.14]} /></mesh>
      <Sign text="CONTROL STATION" at={[-0.9, 3.32, 2.33]} size={[3, 0.42]} />
      {/* roof */}
      <mesh material={M.galvanised} position={[-2.6, 4.25, -0.6]} castShadow><boxGeometry args={[1.6, 0.8, 1.3]} /></mesh>
      <mesh material={M.steel} position={[2.6, 5.6, -1]}><cylinderGeometry args={[0.04, 0.07, 3.5, 8]} /></mesh>
      <mesh material={M.shell} position={[2.6, 5.1, -0.7]} rotation-x={0.9}><sphereGeometry args={[0.6, 24, 10, 0, Math.PI * 2, 0, 1]} /></mesh>
      <pointLight position={[-0.9, 2.2, 4.2]} color="#ffb964" intensity={22} distance={9} />
      <Beacon at={[0.4, 4.0, 1.6]} on={alarm} />
    </group>
  )
}

function Beacon({ at, on }: { at: V3; on: boolean }) {
  const turn = useRef<THREE.Group>(null)
  useFrame((_, delta) => { if (on && !still()) turn.current!.rotation.y += delta * 5 })
  return (
    <group position={at}>
      <mesh material={M.dark}><cylinderGeometry args={[0.2, 0.24, 0.16, 18]} /></mesh>
      <mesh position-y={0.24}><cylinderGeometry args={[0.15, 0.17, 0.34, 18]} /><meshBasicMaterial color={on ? '#ff2a30' : '#4a1a1c'} toneMapped={false} /></mesh>
      <group ref={turn} visible={on} position-y={0.26}>
        {[1, -1].map((s) => (
          <mesh key={s} position-x={s * 1.7} rotation-z={(s * Math.PI) / 2}><coneGeometry args={[0.75, 3.4, 20, 1, true]} /><meshBasicMaterial color="#ff2b31" transparent opacity={0.16} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} /></mesh>
        ))}
      </group>
      {on && <Glow at={[0, 0.26, 0]} size={2.6} color="#ff3036" />}
    </group>
  )
}

const TREES: V3[] = [[14.2, 1.7, 8.2], [18.2, 1.8, 8.4], [22.3, 1.6, 8.3], [26.8, 1.8, 7.4], [14.2, 1.7, -8], [18.3, 1.8, -8.2], [22, 1.6, -8], [27, 1.9, -1.5]]
const crownGeometry = mergeGeometries(Array.from({ length: 7 }, (_, i) => new THREE.IcosahedronGeometry(0.42 + noise(i) * 0.26, 1)
  .translate(Math.cos(i * 2.4) * 0.42 * (i ? 1 : 0), (noise(i + 3) - 0.35) * 0.95, Math.sin(i * 2.4) * 0.42 * (i ? 1 : 0))))
// A dark skyline, so that the site does not end at the fence.
const SKYLINE: V3[] = Array.from({ length: 64 }, (_, i): V3 => [Math.cos(i * 0.0982) * (58 + noise(i) * 16), 0, Math.sin(i * 0.0982) * (58 + noise(i) * 16)])
const HOUSES: [number, number, number, boolean][] = [ // x, z, turn, style
  [16.2, 5.4, Math.PI, false], [20.2, 5.6, Math.PI, true], [24.2, 5.4, Math.PI, false],
  [16.2, -5.4, 0, true], [20.2, -5.6, 0, false],
]
const roofGeometry = (() => {
  const s = new THREE.Shape([new THREE.Vector2(-1.65, 0), new THREE.Vector2(1.65, 0), new THREE.Vector2(0, 1.15)])
  return new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false }).translate(0, 0, -1.5).rotateY(Math.PI / 2)
})()
const windowsGeometry = mergeGeometries([-0.85, 0.85].flatMap((x) => [1.15].map((y) => new THREE.PlaneGeometry(0.55, 0.6).translate(x, y, 1.31)))
  .concat([-0.5, 0.5].map((x) => new THREE.PlaneGeometry(0.5, 0.6).rotateY(Math.PI / 2).translate(1.41, 1.15, x))))

function Homes({ sim }: { sim: SimRef }) {
  // One lamp per building: blue with water, amber at low pressure, red without.
  const supply = useMemo(() => new THREE.MeshBasicMaterial({ toneMapped: false }), [])
  const spray = useRef<THREE.InstancedMesh>(null)
  const pool = useRef<THREE.Mesh>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  useFrame(({ clock }) => {
    const { network } = sim.current.process
    supply.color.set({ supplied: '#6fd0ea', low: '#f0a94a', interrupted: '#ff4a30' }[supplyOf(network)])
    // The fountain in the square shows the pressure that is left for the homes.
    const height = Math.min(1, network / 4.2) * 3.4
    for (let i = 0; i < 160; i++) {
      const t = (clock.elapsedTime * 0.75 + i * 0.618) % 1
      const a = i * 2.39996
      const spread = 0.95 * t * (0.5 + noise(i) * 0.5)
      dummy.position.set(Math.cos(a) * spread, 0.5 + 4 * t * (1 - t) * height * (0.75 + noise(i + 9) * 0.25), Math.sin(a) * spread)
      dummy.scale.setScalar(height > 0.1 ? 1 : 0)
      dummy.updateMatrix()
      spray.current!.setMatrixAt(i, dummy.matrix)
    }
    spray.current!.instanceMatrix.needsUpdate = true
    pool.current!.position.y = 0.2 + Math.min(1, network / 2) * 0.18
  })
  return (
    <>
      <mesh material={M.grass} position={[20.5, 0.015, 0]} rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[14.5, 19]} /></mesh>
      <mesh material={M.road} position={[20.5, 0.03, 2.1]} rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[14.5, 1.7]} /></mesh>
      {HOUSES.map(([x, z, turn, alt], i) => (
        <group key={i} position={[x, 0, z]} rotation-y={turn}>
          <mesh material={alt ? M.wall2 : M.wall} position-y={0.95} castShadow receiveShadow><boxGeometry args={[2.8, 1.9, 2.6]} /></mesh>
          <mesh geometry={roofGeometry} material={alt ? M.roof2 : M.roof} position-y={1.88} castShadow />
          <mesh geometry={windowsGeometry} material={M.window} />
          <mesh material={M.dark} position={[0, 0.65, 1.32]}><boxGeometry args={[0.6, 1.3, 0.05]} /></mesh>
          <mesh material={M.steel} position={[1.75, 0.5, 1.5]}><cylinderGeometry args={[0.05, 0.05, 1, 8]} /></mesh>
          <mesh material={supply} position={[1.75, 1.08, 1.5]}><sphereGeometry args={[0.14, 14, 10]} /></mesh>
        </group>
      ))}
      <group position={[24.6, 0, -5.4]}>
        <mesh material={M.flats} position-y={2.9} castShadow receiveShadow><boxGeometry args={[4, 5.8, 3.4]} /></mesh>
        <mesh material={M.dark} position-y={5.9}><boxGeometry args={[4.3, 0.2, 3.7]} /></mesh>
        <mesh material={M.galvanised} position={[-0.8, 6.5, 0]} castShadow><cylinderGeometry args={[0.65, 0.65, 1.1, 20]} /></mesh>
        <mesh material={supply} position={[0.9, 6.15, 1.2]}><sphereGeometry args={[0.17, 14, 10]} /></mesh>
      </group>
      <group position={[20.5, 0, -0.9]}>
        <mesh material={M.concrete} position-y={0.17} castShadow receiveShadow><cylinderGeometry args={[1.55, 1.65, 0.4, 36, 1]} /></mesh>
        <mesh ref={pool} material={M.surface} rotation-x={-Math.PI / 2}><circleGeometry args={[1.4, 36]} /></mesh>
        <instancedMesh ref={spray} args={[undefined, undefined, 160]} frustumCulled={false}><sphereGeometry args={[0.045, 6, 5]} /><meshStandardMaterial color="#e2f0ee" emissive="#8cc3c8" emissiveIntensity={0.9} /></instancedMesh>
      </group>
      <Repeated at={TREES} scale={(i) => [0.85 + noise(i) * 0.4, 1 + noise(i + 4) * 0.5, 0.85 + noise(i) * 0.4]} material={M.leaves} shadow><primitive object={crownGeometry} attach="geometry" /></Repeated>
      <Repeated at={TREES.map(([x, , z]): V3 => [x, 0.5, z])} material={M.trunk}><cylinderGeometry args={[0.09, 0.13, 1, 7]} /></Repeated>
      {/* distribution network, drawn on the surface to keep it visible */}
      <Tube points={[[12.8, 0.22, 0], [17, 0.22, 0.75], [26, 0.22, 0.75]]} r={0.17} flow="down" />
      {HOUSES.map(([x, z], i) => <Tube key={i} points={[[x - 1.2, 0.2, 0.75], [x - 1.2, 0.2, Math.sign(z) * (Math.abs(z) - 1.4)]]} r={0.1} flow="down" />)}
      <Tube points={[[23, 0.2, 0.75], [23, 0.2, -3.6]]} r={0.1} flow="down" />
      <Tube points={[[20.5, 0.2, 0.75], [20.5, 0.2, 0.5]]} r={0.1} flow="down" />
    </>
  )
}

const LAMPS: V3[] = [[-10.5, 0, 8.6], [-1, 0, 8.6], [9, 0, -7.5], [8.5, 0, 8.6], [-9, 0, -7.5], [27.5, 0, 2.1]]

function Site() {
  const fence = useMemo(() => {
    const at: V3[] = []
    for (let x = -25; x <= 13; x += 2) at.push([x, 0.9, -15], [x, 0.9, 10.5])
    for (let z = -13; z <= 9; z += 2) at.push([-25, 0.9, z])
    return at
  }, [])
  return (
    <>
      <mesh material={M.ground} rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[130, 90]} /></mesh>
      <mesh material={M.road} position={[-6, 0.02, 5.8]} rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[38, 2.6]} /></mesh>
      {Array.from({ length: 12 }, (_, i) => <mesh key={i} position={[-23.5 + i * 3.2, 0.035, 5.8]} rotation-x={-Math.PI / 2}><planeGeometry args={[1.4, 0.1]} /><meshStandardMaterial color="#b3a189" roughness={0.9} /></mesh>)}
      <Repeated at={fence} material={M.galvanised}><cylinderGeometry args={[0.045, 0.045, 1.8, 6]} /></Repeated>
      {[0.5, 1.1, 1.7].map((y) => (
        <group key={y}>
          {[-15, 10.5].map((z) => <mesh key={z} material={M.galvanised} position={[-6, y, z]}><boxGeometry args={[38, 0.03, 0.03]} /></mesh>)}
          <mesh material={M.galvanised} position={[-25, y, -2.25]}><boxGeometry args={[0.03, 0.03, 25.5]} /></mesh>
        </group>
      ))}
      {LAMPS.map((p, i) => (
        <group key={i} position={p}>
          <mesh material={M.galvanised} position-y={2.9} castShadow><cylinderGeometry args={[0.06, 0.1, 5.8, 10]} /></mesh>
          <mesh material={M.galvanised} position={[0, 5.8, p[2] > 4 ? -0.5 : 0.5]}><boxGeometry args={[0.12, 0.08, 1.1]} /></mesh>
          <mesh material={M.lamp} position={[0, 5.72, p[2] > 4 ? -0.9 : 0.9]}><boxGeometry args={[0.3, 0.07, 0.55]} /></mesh>
          <Glow at={[0, 5.6, p[2] > 4 ? -0.9 : 0.9]} size={3.2} color="#ffbf70" opacity={0.6} />
        </group>
      ))}
      {([[-12, 5, 5.5], [1, 5.6, 5], [20.5, 5.5, 2]] as V3[]).map((p, i) => <pointLight key={i} position={p} color="#ffbf78" intensity={105} distance={19} />)}
      <Repeated at={SKYLINE} scale={(i) => [3 + noise(i + 2) * 6, 5 + noise(i + 5) ** 2 * 22, 3 + noise(i + 8) * 5]} material={M.skyline}><boxGeometry /></Repeated>
      {/* pipe supports */}
      {[-2.2, 4.4, 8, 11.2].map((x) => <mesh key={x} material={M.concrete} position={[x, 0.65, 0]} castShadow receiveShadow><boxGeometry args={[0.5, 1.5, 1.5]} /></mesh>)}
      <mesh material={M.concrete} position={[2, 0.5, 0]} castShadow receiveShadow><boxGeometry args={[2.2, 1, 2.4]} /></mesh>
      {/* cable from the station to the actuator */}
      <Tube points={CABLE} r={0.07} bend={0.3} />
    </>
  )
}

// ---- commands travelling from the station to the valve ----
const CABLE: V3[] = [[3.4, 0.35, -8], [3.4, 0.35, -2], [3.4, 4.15, -2], [3.4, 4.15, -0.9], [2.5, 4.15, -0.4]]
const OUTSIDE: V3[] = [[-13, 9, -20], [-5, 7.5, -15], [1, 4.6, -10.5]] // an attacker from outside the fence
const ORDER: V3[] = [[1, 2.4, -8], [3.4, 1.2, -7.9], ...CABLE.slice(0)]

function SignalTrail({ signal }: { signal: Signal | null }) {
  const dot = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const started = useRef(0)
  const paths = useMemo(() => ({ order: route(ORDER, 0.4), entry: route(OUTSIDE, 2), full: route([...OUTSIDE, ...ORDER], 0.6) }), [])
  useEffect(() => { started.current = performance.now() }, [signal?.id])
  const color = signal?.hostile ? '#ff5a3c' : '#ffe0a0'
  const end = !signal ? color : { ok: '#4fc795', blocked: '#ffc45e', breach: '#ff3a22' }[signal.outcome]
  useFrame(({ camera }) => {
    const age = signal ? (performance.now() - started.current) / 1000 : Infinity
    const travel = 0.9
    const path = !signal?.hostile ? paths.order : signal.stop === 'station' ? paths.entry : paths.full
    dot.current!.visible = age < travel && !(signal?.stop === 'station' && !signal.hostile)
    if (dot.current!.visible) dot.current!.position.copy(path.getPointAt(Math.min(1, age / travel)))
    const after = signal?.stop === 'station' && !signal.hostile ? age : age - travel
    ring.current!.visible = !!signal && after > 0 && after < 1.5
    if (ring.current!.visible) {
      ring.current!.position.set(...(signal!.stop === 'station' ? [1, 3, -7.4] : [2, 2.9, 0]) as V3)
      ring.current!.quaternion.copy(camera.quaternion)
      ring.current!.scale.setScalar(0.8 + after * 1.7);
      (ring.current!.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - after / 1.5)
    }
  })
  return (
    <>
      <group ref={dot} visible={false}><mesh><sphereGeometry args={[0.16, 16, 12]} /><meshBasicMaterial color={color} /></mesh><Glow at={[0, 0, 0]} size={2} color={color} opacity={1} /></group>
      <mesh ref={ring} visible={false} renderOrder={5}><ringGeometry args={[0.86, 1, 6]} /><meshBasicMaterial color={end} transparent depthTest={false} side={THREE.DoubleSide} /></mesh>
    </>
  )
}

// ---- camera, light and per-frame work ----
function CameraRig({ view, round, drift }: { view: ViewId; round: number; drift: boolean }) {
  const { camera, gl, size } = useThree()
  const controls = useRef<OrbitControls>(null)
  const move = useRef<{ from: THREE.Vector3; to: THREE.Vector3; lookFrom: THREE.Vector3; lookTo: THREE.Vector3; t: number } | null>(null)
  const ready = useRef(false)
  const aspect = size.width / size.height
  const narrow = view === 'overview' && aspect > 1.75 ? Math.max(0.8, 1.75 / aspect) : Math.max(1, 1.55 / aspect) // step back on tall screens, closer on wide ones
  useEffect(() => {
    const lookTo = new THREE.Vector3(...VIEWS[view].to)
    const to = new THREE.Vector3(...VIEWS[view].from).sub(lookTo).multiplyScalar(narrow).add(lookTo)
    const c = controls.current!
    const jump = still() || !ready.current
    ready.current = true
    move.current = { from: camera.position.clone(), to, lookFrom: c.target.clone(), lookTo, t: jump ? 1 : 0 }
  }, [view, round, narrow, camera])
  useFrame((_, delta) => {
    const c = controls.current!
    const m = move.current
    if (m) {
      m.t = Math.min(1, m.t + Math.min(delta, 0.05) / 2.4)
      const k = m.t * m.t * (3 - 2 * m.t)
      camera.position.lerpVectors(m.from, m.to, k)
      camera.position.y += Math.sin(Math.PI * k) * 1.6 // a slight crane movement
      c.target.lerpVectors(m.lookFrom, m.lookTo, k)
      if (m.t === 1) move.current = null
    }
    c.autoRotate = drift && !move.current && !still()
    c.update(delta)
  })
  useEffect(() => {
    const c = controls.current!
    const grab = () => { move.current = null } // the visitor takes over
    c.addEventListener('start', grab)
    return () => c.removeEventListener('start', grab)
  }, [])
  return <orbitControls ref={controls} args={[camera, gl.domElement]} enableDamping enablePan={false} autoRotateSpeed={0.5} minDistance={3} maxDistance={70} maxPolarAngle={1.5} />
}
declare module '@react-three/fiber' {
  interface ThreeElements { orbitControls: ThreeElement<typeof OrbitControls> }
}

function Atmosphere({ tone }: { tone: Tone }) {
  const { gl, scene } = useThree()
  const alarm = useRef<THREE.PointLight>(null)
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = pmrem.fromScene(new RoomEnvironment(), 0.04)
    scene.environment = room.texture
    scene.environmentIntensity = 0.36
    return () => { scene.environment = null; room.dispose(); pmrem.dispose() }
  }, [gl, scene])
  useFrame(({ clock }) => {
    const on = tone === 'lockdown' || tone === 'breach'
    const pulse = still() ? 0.6 : 0.5 + 0.5 * Math.sin(clock.elapsedTime * 5)
    alarm.current!.intensity = on ? 90 + 260 * pulse : tone === 'blocked' ? 60 : 0
    alarm.current!.color.set(tone === 'blocked' ? '#ffb84e' : '#ff3a22')
  })
  return (
    <>
      <fog attach="fog" args={['#33201a', 38, 100]} />
      <mesh><sphereGeometry args={[90, 24, 24]} /><meshBasicMaterial map={skyTexture} side={THREE.BackSide} fog={false} toneMapped={false} /></mesh>
      <hemisphereLight args={['#d9b690', '#231813', 0.72]} />
      <directionalLight position={[-14, 22, 16]} intensity={1.75} color="#f3dcc0" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.04}>
        <orthographicCamera attach="shadow-camera" args={[-30, 30, 22, -22, 1, 70]} />
      </directionalLight>
      <directionalLight position={[26, 7, -22]} intensity={2.6} color="#ff8a45" />
      <pointLight ref={alarm} position={[2, 8, 2.5]} distance={42} intensity={0} />
    </>
  )
}

function Runner({ sim, labels }: { sim: SimRef; labels: RefObject<(HTMLButtonElement | null)[]> }) {
  const { camera, size, gl, setDpr } = useThree()
  const frames = useRef({ count: 0, time: 0 })
  const point = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, delta) => {
    const { flow, network } = sim.current.process
    flowTexture.offset.y = (flowTexture.offset.y - (flow / 120) * Math.min(delta, 0.1) * 1.5) % 1
    downstream.opacity = 0.95 * Math.min(1, network / 0.5)
    downstream.visible = network > 0.02
    LABELS.forEach((l, i) => {
      const el = labels.current[i]
      if (!el) return
      point.set(...l.at).project(camera)
      const inside = point.z < 1 && Math.abs(point.x) < 0.93 && Math.abs(point.y) < 0.9
      el.style.visibility = inside ? 'visible' : 'hidden'
      el.style.transform = `translate(-50%,-100%) translate(${((point.x + 1) / 2) * size.width}px,${((1 - point.y) / 2) * size.height}px)`
      const value = l.value(sim.current)
      const out = el.lastElementChild!
      if (out.textContent !== value) out.textContent = value
    })
    // Nothing that casts a visible shadow moves far, so the shadows are drawn only at the start.
    const f = frames.current
    f.count++
    f.time += delta
    if (f.count === 40) gl.shadowMap.autoUpdate = false
    // Slow graphics: fewer pixels instead of a stuttering picture.
    if (f.count % 60 === 0) { if (f.time / 60 > 1 / 26) setDpr(0.75); f.time = 0 }
  })
  return null
}

export default function Facility({ sim, view, round, drift, tone, known, green, red, signal, onView }: {
  sim: SimRef; view: ViewId; round: number; drift: boolean; tone: Tone; known: boolean; green: boolean; red: boolean; signal: Signal | null; onView: (v: ViewId) => void
}) {
  const labels = useRef<(HTMLButtonElement | null)[]>([])
  const alarm = tone === 'lockdown' || tone === 'breach'
  const pick = (id: ViewId) => ({ onClick: (e: { delta: number; stopPropagation: () => void }) => { if (e.delta < 4) { e.stopPropagation(); onView(id) } } })
  return (
    <>
      <Canvas shadows="percentage" camera={{ fov: 40, position: VIEWS.overview.from, near: 0.3, far: 200 }} dpr={[1, 1.5]}>
        <Atmosphere tone={tone} />
        <Site />
        <group {...pick('reservoir')}><Reservoir sim={sim} /></group>
        <group {...pick('pumps')}>
          <Pump z={2.2} name="P-101" duty sim={sim} />
          <Pump z={-2.2} name="P-102" duty={false} sim={sim} />
          <Tube points={[[-4.4, 3.1, 0], [-3.4, 3.1, 0], [-3.4, 2, 0], [-2.8, 2, 0]]} r={0.45} bend={0.5} />
          <mesh material={M.steel} position={[-4.4, 3.1, 0]}><sphereGeometry args={[0.47, 20, 14]} /></mesh>
          <mesh material={M.steel} position={[-12.2, 1.2, 0]} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.5, 0.5, 1, 24]} /></mesh>
          <Beacon at={[-4.4, 3.65, 0]} on={alarm} />
        </group>
        <CutPipe from={-2.8} to={1.1} flow="up" />
        <CutPipe from={2.9} to={6.2} flow="down" />
        <CutPipe from={6.2} to={12} flow="down" />
        <group {...pick('valve')}><MainValve sim={sim} known={known} green={green} red={red} /><Beacon at={[2.9, 4.65, -0.3]} on={alarm} /></group>
        <group {...pick('sensors')}>
          <Transmitter x={-0.9} name="PT-101" /><Transmitter x={6.2} name="FT-101" /><Transmitter x={9.4} name="PT-102" />
          <mesh material={M.blue} position={[6.2, 2, 0]} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[0.92, 0.92, 0.7, 36]} /></mesh>
        </group>
        <Tube points={[[12, 2, 0], [12.8, 2, 0], [12.8, 0.1, 0]]} r={0.45} bend={0.6} />
        <group {...pick('station')}><Station alarm={alarm} /></group>
        <group {...pick('homes')}><Homes sim={sim} /></group>
        <SignalTrail signal={signal} />
        <CameraRig view={view} round={round} drift={drift} />
        <Runner sim={sim} labels={labels} />
      </Canvas>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {LABELS.map((l, i) => (
          <button key={l.id} ref={(el) => { labels.current[i] = el }} onClick={() => onView(l.id)} tabIndex={-1} aria-hidden
            className="pointer-events-auto absolute left-0 top-0 flex items-baseline gap-2 whitespace-nowrap border-b-2 border-gold bg-smoke/85 px-2.5 py-1 text-[0.93rem] transition-colors hover:bg-raised max-sm:hidden">
            <span className="font-medium">{l.name}</span><span className="num text-gilt" />
          </button>
        ))}
      </div>
    </>
  )
}
