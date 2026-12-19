import { useReducedMotion, useSpring, useTransform, type MotionValue } from 'framer-motion'
import { useEffect, useRef } from 'react'

// One camera move through the waterworks hall, rendered for AXIOM (frontend/art/hall.py) and stored with the interface.
export const FRAMES = 49
export const frame = (i: number) => `/hall/${String(i).padStart(2, '0')}.webp`

/** Coarse to fine, so that scrolling works long before everything has arrived. */
const ORDER = [48, 24, 12, 36, 6, 18, 30, 42, ...Array.from({ length: FRAMES }, (_, i) => i)].filter((v, i, all) => all.indexOf(v) === i)
const STILLS = [0, 12, 24, 36, 48]

/** The hall behind the entry page. It draws only when the scroll position or the window changes. */
export function Hall({ progress }: { progress: MotionValue<number> }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  // Always comes to rest on one whole picture; between two of them it is only on the way.
  const target = useTransform(progress, (p) => Math.round(Math.min(1, Math.max(0, p)) * (FRAMES - 1)))
  const smooth = useSpring(target, { stiffness: 90, damping: 26, mass: 0.5 })

  useEffect(() => {
    const el = canvas.current!
    const c = el.getContext('2d')!
    const images: (HTMLImageElement | undefined)[] = []
    let gone = false
    let queued = 0
    const nearest = (at: number) => {
      for (let d = 0; d < FRAMES; d++) for (const i of [at - d, at + d]) if (images[i]) return images[i]
    }
    const paint = (image: HTMLImageElement, alpha: number) => {
      const scale = Math.max(el.width / image.width, el.height / image.height)
      // The wheel stands left of the middle in the picture; keep it in view on tall screens.
      const focus = el.width < el.height ? 0.41 : 0.5
      c.globalAlpha = alpha
      c.drawImage(image, (el.width - image.width * scale) * focus, (el.height - image.height * scale) / 2, image.width * scale, image.height * scale)
    }
    const draw = () => {
      queued = 0
      const at = Math.min(FRAMES - 1, Math.max(0, (reduced ? target : smooth).get()))
      const low = reduced ? STILLS.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a)) : Math.floor(at)
      const base = nearest(low)
      if (!base) return
      paint(base, 1)
      const next = images[low + 1]
      if (!reduced && images[low] && next && at - low > 0.02) paint(next, at - low) // blend neighbours: no visible steps
    }
    const request = () => { queued ||= requestAnimationFrame(draw) }
    const fit = () => {
      const ratio = Math.min(devicePixelRatio, 1.5)
      el.width = innerWidth * ratio
      el.height = innerHeight * ratio
      request()
    }
    const load = (i: number) => new Promise<void>((done) => {
      const image = new Image()
      image.onload = () => { images[i] = image; request(); done() }
      image.onerror = () => done()
      image.src = frame(i)
    })
    const loadAll = async () => {
      await load(0)
      const rest = reduced ? STILLS : ORDER
      for (let i = 0; i < rest.length && !gone; i += 4) await Promise.all(rest.slice(i, i + 4).filter((n) => !images[n]).map(load))
    }
    fit()
    void loadAll()
    addEventListener('resize', fit)
    const stop = (reduced ? target : smooth).on('change', request)
    return () => { gone = true; cancelAnimationFrame(queued); removeEventListener('resize', fit); stop() }
  }, [target, smooth, reduced])

  return <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full" />
}
