import { Canvas, extend, useFrame, useThree, type ThreeElement } from '@react-three/fiber'
import { RotateCcw } from 'lucide-react'
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Button, Note, Panel } from '../components/ui'
import { PositionReadout, ValveControls } from '../components/valve'
import { rampStep, useIndicators, useRampedAngle } from '../lib/indicators'
import { opening } from '../lib/plant'
import { useStore } from '../lib/store'

extend({ OrbitControls })
declare module '@react-three/fiber' {
  interface ThreeElements { orbitControls: ThreeElement<typeof OrbitControls> }
}

const RADIUS = 0.82 // inside of the pipe
const LENGTH = 5.2 // visible pipe on each side of the valve
const DROPS = 420
const HOME: [number, number, number] = [4.1, 2.5, 7.6]

// ---- materials: shared, so that the whole scene compiles a handful of shaders ----
const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
const M = {
  iron: std({ color: '#3a2a21', metalness: 0.85, roughness: 0.42 }),
  wax: std({ color: '#6b4632', metalness: 0.5, roughness: 0.42 }),
  ember: std({ color: '#8a2f22', metalness: 0.35, roughness: 0.38 }),
  brass: std({ color: '#c49a4a', metalness: 1, roughness: 0.24 }),
  stone: std({ color: '#3d2c22', roughness: 0.95 }),
  floor: std({ color: '#241a15', metalness: 0.35, roughness: 0.42 }),
  lamp: new THREE.MeshBasicMaterial({ color: '#ffdfa3', toneMapped: false }),
}

/** A turned part. Profile: radius, height. */
const turned = (profile: [number, number][], segments = 56) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments)
const flange = mergeGeometries([
  turned([[0.86, -0.17], [1.24, -0.17], [1.28, -0.13], [1.28, -0.02], [1.25, 0], [1.28, 0.02], [1.28, 0.13], [1.24, 0.17], [0.86, 0.17]]).toNonIndexed(),
]).rotateZ(Math.PI / 2)
const bolts = mergeGeometries(Array.from({ length: 12 }, (_, i) => new THREE.CylinderGeometry(0.058, 0.058, 0.48, 6).translate(Math.cos((i * Math.PI) / 6) * 1.08, 0, Math.sin((i * Math.PI) / 6) * 1.08))).rotateZ(Math.PI / 2)
/** The handwheel: the rose-window figure of the platform. */
const handwheel = (() => {
  const parts: THREE.BufferGeometry[] = [new THREE.TorusGeometry(0.82, 0.055, 12, 64), new THREE.TorusGeometry(0.7, 0.022, 8, 64)]
  for (let i = 0; i < 8; i++) {
    const petal = new THREE.CatmullRomCurve3([[0, 0.14], [0.1, 0.3], [0.17, 0.5], [0, 0.72], [-0.17, 0.5], [-0.1, 0.3], [0, 0.14]].map(([x, y]) => new THREE.Vector3(x, y, 0)))
    parts.push(new THREE.TubeGeometry(petal, 30, 0.02, 6).rotateZ((i * Math.PI) / 4))
    parts.push(new THREE.CylinderGeometry(0.02, 0.02, 0.74, 6).translate(0, 0.45, 0).rotateZ((i * Math.PI) / 4 + Math.PI / 8))
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))
})()
/** One pointed bay of the hall behind the pipeline. */
const bay = (() => {
  const [w, spring] = [2.3, 1.6]
  const pointed = (path: THREE.Path, half: number) => {
    path.moveTo(-half, -3)
    path.lineTo(-half, spring)
    path.absarc(half, spring, 2 * half, Math.PI, (2 * Math.PI) / 3, true)
    path.absarc(-half, spring, 2 * half, Math.PI / 3, 0, true)
    path.lineTo(half, -3)
    return path
  }
  const wall = new THREE.Shape([new THREE.Vector2(-2.9, -3), new THREE.Vector2(2.9, -3), new THREE.Vector2(2.9, 8), new THREE.Vector2(-2.9, 8)])
  wall.holes.push(pointed(new THREE.Path(), w))
  return new THREE.ExtrudeGeometry(wall, { depth: 0.7, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 2, curveSegments: 18 })
})()

/** Soft warm glow of a window far behind, drawn once. */
const glow = (() => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const c = canvas.getContext('2d')!
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(232,140,66,0.75)'); g.addColorStop(0.4, 'rgba(160,66,34,0.32)'); g.addColorStop(1, 'rgba(60,25,18,0)')
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  return t
})()

/** The displayed angle, advanced every frame at a typical servo speed. */
function useLiveAngle(target: number | null) {
  const angle = useRef(target ?? 0)
  useFrame((_, delta) => { if (target !== null) angle.current = rampStep(angle.current, target, Math.min(delta, 0.1) * 1000) })
  return angle
}
type AngleRef = ReturnType<typeof useLiveAngle>

function Controls({ view }: { view: number }) {
  const { camera, gl, size } = useThree()
  const ref = useRef<OrbitControls>(null)
  const travel = useRef<{ from: THREE.Vector3; t: number } | null>(null)
  const first = useRef(true)
  const back = Math.max(1, 1.45 / (size.width / size.height)) // step back on narrow screens
  useEffect(() => {
    const c = ref.current!
    c.target.set(0, 0.45, 0)
    // The first view glides in from the side; with reduced motion the camera is simply there.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    travel.current = { from: first.current ? new THREE.Vector3(9.5, 3.6, 9) : camera.position.clone(), t: still ? 1 : 0 }
    first.current = false
    const grab = () => { travel.current = null }
    c.addEventListener('start', grab)
    return () => c.removeEventListener('start', grab)
  }, [camera, view, back])
  useFrame((_, delta) => {
    const m = travel.current
    if (m) {
      m.t = Math.min(1, m.t + Math.min(delta, 0.05) / 1.8)
      camera.position.lerpVectors(m.from, new THREE.Vector3(...HOME).multiplyScalar(back), 1 - (1 - m.t) ** 3)
      if (m.t === 1) travel.current = null
    }
    ref.current?.update()
  })
  return <orbitControls ref={ref} args={[camera, gl.domElement]} enablePan={false} enableDamping minDistance={4} maxDistance={16} maxPolarAngle={1.62} />
}

function Water({ angle, known }: { angle: AngleRef; known: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const fill = useRef<THREE.MeshStandardMaterial>(null)
  const drops = useMemo(() => Array.from({ length: DROPS }, (_, i) => {
    const turn = i * 2.39996 // golden angle: an even spread without randomness
    const r = Math.sqrt((i + 0.5) / DROPS) * RADIUS * 0.9
    return { x: -LENGTH + ((i * 0.6180339) % 1) * 2 * LENGTH, y: Math.sin(turn) * r, z: Math.cos(turn) * r, speed: 0.8 + (i % 7) * 0.07 }
  }), [])
  const place = useMemo(() => new THREE.Object3D(), [])
  useFrame(({ clock }, delta) => {
    if (!mesh.current || !known) return
    const open = opening(angle.current)
    const step = Math.min(delta, 0.1) * 3.4 * open
    drops.forEach((d, i) => {
      d.x += step * d.speed
      if (d.x > LENGTH) d.x -= 2 * LENGTH
      const squeeze = 1 - (1 - open) * 0.5 * Math.exp(-d.x * d.x * 3) // narrows past the disc
      place.position.set(d.x, d.y * squeeze + Math.sin(clock.elapsedTime * 2 + i) * 0.012, d.z * squeeze)
      // Behind a closed valve the pipe is empty.
      const size = d.x > 0 ? Math.min(1, open * 5) : 1
      place.scale.set(size * (1 + open * 2.2), size, size) // drawn out by the flow
      place.updateMatrix()
      mesh.current!.setMatrixAt(i, place.matrix)
    })
    mesh.current.instanceMatrix.needsUpdate = true
    if (fill.current) fill.current.opacity = 0.34 * Math.min(1, open * 3)
  })
  if (!known) return null
  return (
    <>
      <instancedMesh ref={mesh} args={[undefined, undefined, DROPS]} frustumCulled={false}>
        <sphereGeometry args={[0.036, 8, 6]} /><meshStandardMaterial color="#cfe6e6" emissive="#6fa9b0" emissiveIntensity={0.75} roughness={0.2} />
      </instancedMesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[(side * LENGTH) / 2, 0, 0]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[RADIUS * 0.97, RADIUS * 0.97, LENGTH, 40]} />
          <meshStandardMaterial ref={side === 1 ? fill : undefined} color="#3d7f8a" emissive="#1c4a52" emissiveIntensity={0.5} transparent opacity={0.34} depthWrite={false} roughness={0.15} />
        </mesh>
      ))}
    </>
  )
}

function Valve({ angle, known }: { angle: AngleRef; known: boolean }) {
  const stem = useRef<THREE.Group>(null)
  const wheel = useRef<THREE.Mesh>(null)
  const parts = useMemo(() => ({
    bonnet: turned([[0.5, 0.92], [0.5, 1.08], [0.62, 1.1], [0.62, 1.24], [0.36, 1.28], [0.27, 1.46], [0.27, 1.72], [0.46, 1.76], [0.46, 1.86], [0, 1.86]]),
    ring: turned([[0.88, -0.3], [1.14, -0.24], [1.18, 0], [1.14, 0.24], [0.88, 0.3]]),
    dial: turned([[0, 2.46], [0.46, 2.46], [0.5, 2.5], [0.5, 2.56], [0, 2.56]]),
  }), [])
  useFrame(() => {
    if (stem.current) stem.current.rotation.y = THREE.MathUtils.degToRad(angle.current)
    if (wheel.current) wheel.current.rotation.z = THREE.MathUtils.degToRad(angle.current * 4) // geared down
  })
  return (
    <>
      {/* body ring, cut away towards the visitor so that the disc stays visible */}
      <mesh rotation-z={Math.PI / 2}><cylinderGeometry args={[1.02, 1.02, 0.5, 56, 1, true]} /><meshStandardMaterial color="#e8d9bf" transparent opacity={0.12} roughness={0.08} side={THREE.DoubleSide} depthWrite={false} /></mesh>
      <mesh material={M.ember} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[1.14, 1.14, 0.46, 40, 1, true, Math.PI * 0.82, Math.PI * 0.94]} /></mesh>
      <mesh geometry={parts.bonnet} material={M.ember} castShadow />
      {/* gearbox and handwheel */}
      <mesh material={M.ember} position-y={2.12} castShadow><boxGeometry args={[1.02, 0.56, 0.78]} /></mesh>
      <mesh material={M.brass} position={[0, 2.12, 0.395]}><boxGeometry args={[0.84, 0.4, 0.02]} /></mesh>
      <mesh material={M.iron} position={[0.16, 2.12, 0.56]} rotation-x={Math.PI / 2}><cylinderGeometry args={[0.09, 0.12, 0.34, 20]} /></mesh>
      <group position={[0.16, 2.12, 0.78]}><mesh ref={wheel} geometry={handwheel} material={M.brass} castShadow /><mesh material={M.iron} rotation-x={Math.PI / 2}><cylinderGeometry args={[0.15, 0.15, 0.12, 24]} /></mesh></group>
      {/* dial on top: 0 degrees across the pipe, 90 along it */}
      <mesh geometry={parts.dial} material={M.iron} />
      {Array.from({ length: 10 }, (_, i) => {
        const a = THREE.MathUtils.degToRad(i * 10)
        return <mesh key={i} material={M.lamp} position={[Math.cos(a - Math.PI / 2) * -0.41, 2.57, Math.sin(a - Math.PI / 2) * 0.41]} rotation-y={Math.PI / 2 - a}><boxGeometry args={[i % 9 ? 0.06 : 0.12, 0.012, 0.018]} /></mesh>
      })}
      <group ref={stem}>
        <mesh material={M.brass} position-y={0.7}><cylinderGeometry args={[0.065, 0.065, 3.72, 18]} /></mesh>
        {/* at 0 degrees the disc faces the flow (x axis) and blocks it */}
        <mesh rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[RADIUS * 0.97, RADIUS * 0.97, 0.09, 56]} /><meshStandardMaterial color={known ? '#d9aa55' : '#5a4a3e'} metalness={0.9} roughness={0.28} /></mesh>
        <mesh rotation-z={Math.PI / 2}><cylinderGeometry args={[0.2, 0.2, 0.2, 24]} /><meshStandardMaterial color="#7c5c28" metalness={0.9} roughness={0.4} /></mesh>
        <mesh material={M.lamp} position={[0, 2.6, 0.2]}><boxGeometry args={[0.045, 0.03, 0.42]} /></mesh>
      </group>
    </>
  )
}

function Plant({ target, alarm, ok }: { target: number | null; alarm: boolean; ok: boolean }) {
  const angle = useLiveAngle(target)
  const known = target !== null
  return (
    <>
      <Water angle={angle} known={known} />
      <Valve angle={angle} known={known} />
      {[-1, 1].map((side) => (
        <group key={side} scale-x={side}>
          <mesh position-x={LENGTH / 2 + 0.2} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.92, 0.92, LENGTH - 0.4, 56, 1, true]} /><meshStandardMaterial color="#f2e6cf" transparent opacity={0.13} roughness={0.04} metalness={0.2} side={THREE.DoubleSide} depthWrite={false} /></mesh>
          {/* brass rails keep the glass section together */}
          {[-1, 1].map((z) => <mesh key={z} material={M.brass} position={[LENGTH / 2 + 0.2, -0.78, z * 0.78]} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.035, 0.035, LENGTH - 0.4, 10]} /></mesh>)}
          {[0.4, LENGTH].map((x) => <group key={x} position-x={x}><mesh geometry={flange} material={M.wax} castShadow /><mesh geometry={bolts} material={M.brass} /></group>)}
          {/* the iron main goes on into the dark */}
          <mesh material={M.wax} position-x={LENGTH + 4.2} rotation-z={Math.PI / 2} castShadow><cylinderGeometry args={[1, 1, 8, 48]} /></mesh>
          <mesh geometry={flange} material={M.wax} position-x={LENGTH + 3.4} />
          <mesh material={M.stone} position={[3, -1.5, 0]} castShadow receiveShadow><boxGeometry args={[0.7, 0.95, 1.5]} /></mesh>
          <mesh material={M.iron} position={[3, -0.98, 0]}><boxGeometry args={[0.5, 0.12, 1.6]} /></mesh>
        </group>
      ))}
      <mesh material={M.stone} position={[0, -1.55, 0]} receiveShadow><boxGeometry args={[1.5, 0.85, 1.8]} /></mesh>
      {/* signal lamp */}
      <mesh material={M.brass} position={[-0.36, 2.44, 0.2]}><cylinderGeometry args={[0.1, 0.12, 0.09, 20]} /></mesh>
      <mesh position={[-0.36, 2.56, 0.2]}><sphereGeometry args={[0.1, 20, 16]} /><meshStandardMaterial color={alarm ? '#ff5a3c' : ok ? '#4fc795' : '#3d2b20'} emissive={alarm ? '#ff3a1c' : ok ? '#2aa674' : '#000'} emissiveIntensity={2.4} /></mesh>
      {alarm && <pointLight position={[-0.36, 3, 0.8]} color="#ff4a2c" intensity={26} distance={9} />}
    </>
  )
}

/** The hall around the pipeline. Nothing in it moves, so it costs one draw call per kind of part. */
function Surroundings() {
  const { gl, scene } = useThree()
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const room = pmrem.fromScene(new RoomEnvironment(), 0.04)
    scene.environment = room.texture
    scene.environmentIntensity = 0.38
    return () => { scene.environment = null; room.dispose(); pmrem.dispose() }
  }, [gl, scene])
  return (
    <>
      <color attach="background" args={['#14100e']} />
      <fog attach="fog" args={['#1d130f', 11, 27]} />
      <hemisphereLight args={['#e8d9bf', '#2a1710', 0.55]} />
      <directionalLight position={[4.5, 7.5, 5]} intensity={2.5} color="#ffe6bd" castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0005} shadow-normalBias={0.03}><orthographicCamera attach="shadow-camera" args={[-8, 8, 6, -4, 1, 24]} /></directionalLight>
      <directionalLight position={[-6, 3, -5]} intensity={2.2} color="#e0703a" />
      <mesh material={M.floor} rotation-x={-Math.PI / 2} position-y={-1.98} receiveShadow><planeGeometry args={[60, 40]} /></mesh>
      <gridHelper args={[60, 40, '#33241b', '#2a1d16']} position-y={-1.97} />
      {[-2, -1, 0, 1, 2].map((i) => (
        <group key={i} position={[i * 5.8, 1, -8]}>
          <mesh geometry={bay} material={M.stone} receiveShadow />
          <sprite position={[0, 1.6, -3]} scale={[9, 11, 1]}><spriteMaterial map={glow} transparent opacity={i ? 0.5 : 0.95} depthWrite={false} fog={false} /></sprite>
        </group>
      ))}
    </>
  )
}

/** WebGL can be missing or fail; the rest of the page has to keep working. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render = () => this.state.failed
    ? <Note tone="warn" className="m-4">This browser cannot show 3D graphics. The readings and controls beside it still work, and the valve page has a flat drawing.</Note>
    : this.props.children
}

export default function Twin() {
  const { device, lockdown } = useStore((s) => s.snapshot!)
  const light = useIndicators()
  const [view, setView] = useState(0)
  const target = device.status === 'connected' ? device.acknowledged : null
  const { angle } = useRampedAngle(target)
  const live = device.mode === 'live'
  return (
    <div className="grid gap-7 xl:grid-cols-[1fr_23rem]">
      <section className="min-w-0">
        <h2 className="sr-only">Pipeline</h2>
        <div className="relative">
          <div className="h-[min(72vh,46rem)] min-h-96 touch-none overflow-hidden rounded-[3px] border border-line bg-smoke" role="img"
            aria-label={target === null ? '3D pipeline, valve position unknown' : `3D pipeline, valve at ${target} degrees, ${target ? 'water flowing' : 'water stopped'}`}>
            <Guard>
              <Canvas shadows="percentage" camera={{ fov: 38, position: [9.5, 3.6, 9] }} dpr={[1, 1.5]}>
                <Surroundings />
                <Plant target={target} alarm={lockdown.active || light.red} ok={light.green} />
                <Controls view={view} />
              </Canvas>
            </Guard>
          </div>
          <div className="pointer-events-none absolute inset-x-5 top-5 flex items-start justify-between gap-4">
            <div className="[text-shadow:0_1px_12px_#14100e]">
              <p className="fig text-[clamp(3.6rem,7vw,6.4rem)]">{target === null ? '–' : `${Math.round(angle)}°`}</p>
              <p className="mt-1 text-[1.05rem]">{target === null ? 'Position unknown' : target === 0 ? 'Closed, water stopped' : target === 90 ? 'Fully open' : 'Partly open'}</p>
              <p className={`max-w-[10rem] leading-snug ${live ? 'text-warn' : 'text-gilt'}`}>{live ? 'Acknowledged by the real device' : 'Acknowledged by the virtual device'}</p>
            </div>
            <Button className="pointer-events-auto shrink-0 whitespace-nowrap bg-smoke/80" onClick={() => setView(view + 1)}><RotateCcw size={16} aria-hidden />Reset view</Button>
          </div>
        </div>
        <p className="mt-3 max-w-[90ch] text-dim">
          Drag to turn, scroll to zoom. The disc follows the {live ? 'angle acknowledged by the real device' : 'angle acknowledged by the virtual device'}. The water is an animation based on that angle: the prototype has no water and no flow sensor.
        </p>
      </section>
      <div className="grid content-start gap-7 md:grid-cols-2 xl:grid-cols-1">
        <Panel title="Control"><ValveControls /></Panel>
        <Panel title="Where the angle comes from" kind="open"><PositionReadout /></Panel>
      </div>
    </div>
  )
}
