import { useCallback, useEffect, useRef, useState } from 'react'
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { OneEuroFilter } from './oneEuro'
import './App.css'

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm'
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

const COLORS = ['#c6ff4a', '#4ae3ff', '#ff5ca8', '#ffb13d', '#a78bfa', '#ffffff']
const SIZES = [4, 8, 16]

type Point = { x: number; y: number }
type Mode = 'idle' | 'hover' | 'draw' | 'erase'
type Phase = 'welcome' | 'loading' | 'live'

const MODE_LABEL: Record<Mode, string> = {
  idle: 'Show your hand',
  hover: 'Point one finger to draw',
  draw: 'Drawing',
  erase: 'Erasing',
}

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const inkRef = useRef<HTMLCanvasElement>(null)
  const cursorRef = useRef<HTMLCanvasElement>(null)
  const history = useRef<ImageData[]>([])

  const [phase, setPhase] = useState<Phase>('welcome')
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Mode>('idle')
  const [color, setColor] = useState(COLORS[0])
  const [size, setSize] = useState(SIZES[1])
  const [showCamera, setShowCamera] = useState(true)

  // Refs let the animation loop read the latest brush without restarting the camera
  const brush = useRef({ color, size })
  useEffect(() => {
    brush.current = { color, size }
  }, [color, size])

  const saveSnapshot = useCallback(() => {
    const ink = inkRef.current
    const ctx = ink?.getContext('2d')
    if (!ink || !ctx || !ink.width) return
    history.current.push(ctx.getImageData(0, 0, ink.width, ink.height))
    if (history.current.length > 20) history.current.shift()
  }, [])

  const undo = useCallback(() => {
    const previous = history.current.pop()
    if (previous) inkRef.current?.getContext('2d')?.putImageData(previous, 0, 0)
  }, [])

  function clearAll() {
    const ink = inkRef.current
    if (!ink) return
    saveSnapshot()
    ink.getContext('2d')?.clearRect(0, 0, ink.width, ink.height)
  }

  function download() {
    const ink = inkRef.current
    if (!ink) return
    const out = document.createElement('canvas')
    out.width = ink.width
    out.height = ink.height
    const ctx = out.getContext('2d')!
    ctx.fillStyle = '#0b0c10'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.translate(out.width, 0)
    ctx.scale(-1, 1) // match the mirrored view
    ctx.drawImage(ink, 0, 0)
    const link = document.createElement('a')
    link.download = 'aircanvas.png'
    link.href = out.toDataURL('image/png')
    link.click()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo])

  const started = phase !== 'welcome'

  useEffect(() => {
    if (!started) return
    let stream: MediaStream | undefined
    let landmarker: HandLandmarker | undefined
    let frameId = 0
    let lastTime = -1
    let cancelled = false
    let pointedAt = -Infinity
    let wasErasing = false
    let openSince = 0
    let last: Point | null = null
    const smoothX = new OneEuroFilter()
    const smoothY = new OneEuroFilter()

    function detect() {
      frameId = requestAnimationFrame(detect)
      const video = videoRef.current
      const cursor = cursorRef.current
      const ink = inkRef.current
      const ctx = cursor?.getContext('2d')
      const inkCtx = ink?.getContext('2d', { willReadFrequently: true })
      if (!video || !cursor || !ink || !ctx || !inkCtx || !landmarker) return
      if (video.readyState < 2 || video.currentTime === lastTime) return
      lastTime = video.currentTime

      const w = video.videoWidth
      const h = video.videoHeight
      for (const c of [cursor, ink]) {
        if (c.width !== w) c.width = w
        if (c.height !== h) c.height = h
      }

      const now = performance.now()
      const hand = landmarker.detectForVideo(video, now).landmarks[0]
      ctx.clearRect(0, 0, w, h)

      if (!hand) {
        pointedAt = -Infinity
        wasErasing = false
        openSince = 0
        last = null
        smoothX.reset()
        smoothY.reset()
        setMode('idle')
        return
      }

      const point = (i: number): Point => ({ x: hand[i].x * w, y: hand[i].y * h })
      const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
      // A finger is straight if its tip is farther from the wrist than its middle joint
      const straight = (tip: number) =>
        distance(point(tip), point(0)) > distance(point(tip - 2), point(0)) * 1.15
      const [indexUp, middleUp, ringUp, pinkyUp] = [8, 12, 16, 20].map(straight)

      // One finger draws. A short grace period stops a missed frame breaking the line
      const pointing = indexUp && !middleUp && !ringUp && !pinkyUp
      if (pointing) pointedAt = now
      const drawing = pointing || (!middleUp && now - pointedAt < 120)

      const tip = point(8)
      const pen = { x: smoothX.filter(tip.x, now), y: smoothY.filter(tip.y, now) }

      const openPalm = indexUp && middleUp && ringUp && pinkyUp
      if (!openPalm) openSince = 0
      else if (!openSince) openSince = now
      const erasing = openPalm && now - openSince > 500
      const { color, size } = brush.current

      if (erasing) {
        if (!wasErasing) saveSnapshot()
        const palm = point(9)
        const radius = distance(point(0), palm) * 0.7
        inkCtx.save()
        inkCtx.globalCompositeOperation = 'destination-out'
        inkCtx.beginPath()
        inkCtx.arc(palm.x, palm.y, radius, 0, Math.PI * 2)
        inkCtx.fill()
        inkCtx.restore()
        last = null

        ctx.beginPath()
        ctx.arc(palm.x, palm.y, radius, 0, Math.PI * 2)
        ctx.setLineDash([10, 8])
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.setLineDash([])
      } else {
        if (drawing) {
          if (!last) saveSnapshot()
          const from = last ?? pen
          inkCtx.beginPath()
          inkCtx.moveTo(from.x, from.y)
          inkCtx.lineTo(pen.x, pen.y)
          inkCtx.strokeStyle = color
          inkCtx.lineWidth = size
          inkCtx.lineCap = 'round'
          inkCtx.shadowColor = color
          inkCtx.shadowBlur = size
          inkCtx.stroke()
        }
        last = drawing ? pen : null

        ctx.beginPath()
        ctx.arc(pen.x, pen.y, drawing ? size / 2 + 2 : size / 2 + 8, 0, Math.PI * 2)
        ctx.strokeStyle = color
        ctx.lineWidth = 3
        ctx.stroke()
        if (drawing) {
          ctx.fillStyle = color
          ctx.fill()
        }
      }
      wasErasing = erasing
      setMode(erasing ? 'erase' : drawing ? 'draw' : 'hover')
    }

    async function start() {
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          video: { width: 1280, height: 720 },
        })
        if (cancelled) {
          media.getTracks().forEach((t) => t.stop())
          return
        }
        stream = media
        if (videoRef.current) videoRef.current.srcObject = media

        const vision = await FilesetResolver.forVisionTasks(WASM_URL)
        const model = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 1,
        })
        if (cancelled) {
          model.close()
          return
        }
        landmarker = model
        setPhase('live')
        detect()
      } catch (err) {
        console.error(err)
        stream?.getTracks().forEach((t) => t.stop())
        setError('Could not start. Allow camera access, check your internet and try again.')
        setPhase('welcome')
      }
    }

    start()

    return () => {
      cancelled = true
      cancelAnimationFrame(frameId)
      landmarker?.close()
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [started, saveSnapshot])

  return (
    <main className="app">
      <header className="topbar">
        <div className="logo">
          <span className="logo-dot" />
          AirCanvas
        </div>
        {phase === 'live' && (
          <div className={`status status-${mode}`} role="status">
            {MODE_LABEL[mode]}
          </div>
        )}
      </header>

      <div className="stage">
        <div className="mirror">
          <video ref={videoRef} className={showCamera ? '' : 'dim'} autoPlay playsInline muted />
          <canvas ref={inkRef} />
          <canvas ref={cursorRef} />
        </div>

        {phase !== 'live' && (
          <div className="overlay">
            <h1>
              Draw in <em>thin air.</em>
            </h1>
            <p>Your hand is the brush. Your video stays on your device.</p>
            <button
              className="primary"
              disabled={phase === 'loading'}
              onClick={() => {
                setError('')
                setPhase('loading')
              }}
            >
              {phase === 'loading' ? 'Warming up…' : 'Start drawing'}
            </button>
            {error && <p className="error">{error}</p>}
            <ul className="guide">
              <li><b>☝️ One finger</b>to draw</li>
              <li><b>✌️ Two fingers</b>to move</li>
              <li><b>🖐️ Hold open</b>to erase</li>
            </ul>
          </div>
        )}
      </div>

      {phase === 'live' && (
        <nav className="toolbar" aria-label="Drawing tools">
          <div className="group">
            {COLORS.map((c) => (
              <button
                key={c}
                className="swatch"
                style={{ background: c }}
                aria-label={`Colour ${c}`}
                aria-pressed={c === color}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
          <div className="group">
            {SIZES.map((s) => (
              <button
                key={s}
                className="size"
                aria-label={`Brush size ${s}`}
                aria-pressed={s === size}
                onClick={() => setSize(s)}
              >
                <span style={{ width: s, height: s }} />
              </button>
            ))}
          </div>
          <div className="group">
            <button onClick={undo}>Undo</button>
            <button onClick={clearAll}>Clear</button>
            <button onClick={() => setShowCamera((v) => !v)}>
              {showCamera ? 'Hide camera' : 'Show camera'}
            </button>
            <button onClick={download}>Save</button>
          </div>
        </nav>
      )}
    </main>
  )
}