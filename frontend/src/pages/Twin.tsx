import { Canvas, extend, useFrame, useThree, type ThreeElement } from '@react-three/fiber'
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Button, Note, Panel } from '../components/ui'
import { PositionReadout, ValveControls } from '../components/valve'
import { rampStep, useIndicators } from '../lib/indicators'
import { useStore } from '../lib/store'

extend({ OrbitControls })
declare module '@react-three/fiber' {
  interface ThreeElements { orbitControls: ThreeElement<typeof OrbitControls> }
}

const RADIUS = 0.82 // inside of the pipe
const LENGTH = 5.2 // visible pipe on each side of the valve
const DROPS = 420
const steel = { color: '#8296a8', metalness: 0.75, roughness: 0.35 }
const dark = { color: '#263a4f', metalness: 0.6, roughness: 0.45 }

/** Share of the pipe that a quarter-turn disc leaves open. An illustration, not hydraulics. */
export const opening = (angle: number) => 1 - Math.cos((angle * Math.PI) / 180)

/** The displayed angle, advanced every frame at the speed of the firmware ramp. */
function useLiveAngle(target: number | null) {
  const angle = useRef(target ?? 0)
  useFrame((_, delta) => { if (target !== null) angle.current = rampStep(angle.current, target, Math.min(delta, 0.1) * 1000) })
  return angle
}
type AngleRef = ReturnType<typeof useLiveAngle>

function Controls({ view }: { view: number }) {
  const { camera, gl } = useThree()
  const ref = useRef<OrbitControls>(null)
  useEffect(() => { camera.position.set(3.4, 2.5, 7.2); ref.current?.target.set(0, 0.35, 0); ref.current?.update() }, [camera, view])
  useFrame(() => ref.current?.update())
  return <orbitControls ref={ref} args={[camera, gl.domElement]} enablePan={false} enableDamping minDistance={4} maxDistance={14} maxPolarAngle={1.65} />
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
      place.scale.setScalar(d.x > 0 ? Math.min(1, open * 5) : 1)
      place.updateMatrix()
      mesh.current!.setMatrixAt(i, place.matrix)
    })
    mesh.current.instanceMatrix.needsUpdate = true
    if (fill.current) fill.current.opacity = 0.3 * Math.min(1, open * 3)
  })
  if (!known) return null
  return (
    <>
      <instancedMesh ref={mesh} args={[undefined, undefined, DROPS]} frustumCulled={false}>
        <sphereGeometry args={[0.042, 8, 6]} /><meshStandardMaterial color="#9ad4ff" emissive="#2f8fe0" emissiveIntensity={0.7} />
      </instancedMesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[(side * LENGTH) / 2, 0, 0]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[RADIUS * 0.97, RADIUS * 0.97, LENGTH, 40]} />
          <meshStandardMaterial ref={side === 1 ? fill : undefined} color="#2273c9" transparent opacity={0.3} depthWrite={false} />
        </mesh>
      ))}
    </>
  )
}

function Valve({ angle, known }: { angle: AngleRef; known: boolean }) {
  const stem = useRef<THREE.Group>(null)
  useFrame(() => { if (stem.current) stem.current.rotation.y = THREE.MathUtils.degToRad(angle.current) })
  return (
    <>
      <mesh rotation-z={Math.PI / 2}><cylinderGeometry args={[1.06, 1.06, 0.5, 48, 1, true]} /><meshStandardMaterial {...dark} transparent opacity={0.4} side={THREE.DoubleSide} depthWrite={false} /></mesh>
      <mesh position-y={1.4}><cylinderGeometry args={[0.2, 0.26, 0.75, 24]} /><meshStandardMaterial {...steel} /></mesh>
      <mesh position-y={2}><boxGeometry args={[1.15, 0.6, 0.8]} /><meshStandardMaterial color="#3d6285" metalness={0.35} roughness={0.5} /></mesh>
      <group ref={stem}>
        <mesh position-y={0.7}><cylinderGeometry args={[0.065, 0.065, 3.3, 16]} /><meshStandardMaterial {...steel} /></mesh>
        {/* at 0 degrees the disc faces the flow (x axis) and blocks it */}
        <mesh rotation-z={Math.PI / 2}><cylinderGeometry args={[RADIUS * 0.97, RADIUS * 0.97, 0.09, 48]} /><meshStandardMaterial color={known ? '#f0b429' : '#4d6982'} metalness={0.5} roughness={0.35} /></mesh>
        <mesh position={[0.28, 2.42, 0]}><boxGeometry args={[0.75, 0.09, 0.15]} /><meshStandardMaterial color="#f1f4f6" /></mesh>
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
          <mesh position-x={LENGTH / 2 + 0.2} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.92, 0.92, LENGTH - 0.4, 48, 1, true]} /><meshPhysicalMaterial color="#b9dcf2" transparent opacity={0.16} roughness={0.08} side={THREE.DoubleSide} depthWrite={false} /></mesh>
          {[0.34, LENGTH].map((x) => (
            <group key={x} position-x={x}>
              <mesh rotation-y={Math.PI / 2}><torusGeometry args={[1.08, 0.17, 12, 48]} /><meshStandardMaterial {...steel} /></mesh>
              {Array.from({ length: 8 }, (_, i) => <mesh key={i} position={[0, Math.sin((i * Math.PI) / 4) * 1.1, Math.cos((i * Math.PI) / 4) * 1.1]} rotation-z={Math.PI / 2}><cylinderGeometry args={[0.065, 0.065, 0.44, 6]} /><meshStandardMaterial {...dark} /></mesh>)}
            </group>
          ))}
          <mesh position={[3, -1.45, 0]}><boxGeometry args={[0.35, 0.9, 1.1]} /><meshStandardMaterial {...dark} /></mesh>
          <mesh position={[3, -0.99, 0]}><boxGeometry args={[0.45, 0.13, 1.5]} /><meshStandardMaterial {...steel} /></mesh>
        </group>
      ))}
      <mesh position={[-0.28, 2.43, 0.2]}><sphereGeometry args={[0.12, 20, 16]} /><meshStandardMaterial color={alarm ? '#ff4b50' : ok ? '#36c596' : '#33424f'} emissive={alarm ? '#ff2b31' : ok ? '#1fae7e' : '#000'} emissiveIntensity={2} /></mesh>
      {alarm && <pointLight position={[-0.28, 2.9, 0.6]} color="#ff3b40" intensity={9} distance={6} />}
      <gridHelper args={[24, 24, '#24405c', '#14273a']} position-y={-1.9} />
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
  return (
    <div className="grid gap-4 xl:grid-cols-[1.9fr_1fr]">
      <Panel title="Pipeline" aside={<Button onClick={() => setView(view + 1)}>Reset view</Button>}>
        <div className="-m-4 mb-0 h-[min(62vh,38rem)] min-h-80 touch-none bg-[#091522]" role="img"
          aria-label={target === null ? '3D pipeline, valve position unknown' : `3D pipeline, valve at ${target} degrees, ${target ? 'water flowing' : 'water stopped'}`}>
          <Guard>
            <Canvas camera={{ fov: 42, position: [3.4, 2.5, 7.2] }} dpr={[1, 1.75]}>
              <ambientLight intensity={0.9} /><hemisphereLight args={['#cfe6ff', '#13273b', 1.4]} /><directionalLight position={[4, 7, 5]} intensity={2.4} /><directionalLight position={[-6, 2, -4]} intensity={1.1} color="#59b8ff" />
              <Plant target={target} alarm={lockdown.active || light.red} ok={light.green} />
              <Controls view={view} />
            </Canvas>
          </Guard>
        </div>
        <p className="mt-3 text-[0.92rem] text-dim">
          Drag to turn, scroll to zoom. The disc follows the {device.mode === 'live' ? 'angle acknowledged by the real device' : 'angle acknowledged by the virtual device'}. The water is an animation based on that angle: the prototype has no water and no flow sensor.
        </p>
      </Panel>
      <div className="space-y-4">
        <Panel title="Where the angle comes from"><PositionReadout /></Panel>
        <Panel title="Control"><ValveControls /></Panel>
      </div>
    </div>
  )
}
