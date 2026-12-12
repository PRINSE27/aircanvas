import { useEffect, useRef, useState } from 'react'
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { OneEuroFilter } from './oneEuro'
import { HEIGHT, SYNC_URL, WIDTH, useBoard } from './board'
import SharePanel from './SharePanel'
import './App.css'

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm'
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

const COLORS = ['#c6ff4a', '#4ae3ff', '#ff5ca8', '#ffb13d', '#a78bfa', '#ffffff']
const SIZES = [4, 8, 16]

type Point = { x: number; y: number }
type Mode = 'idle' | 'hover' | 'draw' | 'erase'
type Phase = 'welcome' | 'watching' | 'loading' | 'live'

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
  const { startStroke, addPoint, undo, clear, connected, people } = useBoard(inkRef)

  const [phase, setPhase] = useState<Phase>('welcome')
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Mode>('idle')
  const [color, setColor] = useState(COLORS[0])
  const [size, setSize] = useState(SIZES[1])
  const [showCamera, setShowCamera] = useState(true)
  const [sharing, setSharing] = useState(false)

  // Refs let the animation loop read the latest brush without restarting the camera
  const brush = useRef({ color, size })
  useEffect(() => {
    brush.current = { color, size }
  }, [color, size])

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

  function startCamera() {
    setError('')
    setPhase('loading')
  }

  const started = phase === 'loading' || phase === 'live'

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
    let wasDrawing = false
    const smoothX = new OneEuroFilter()
    const smoothY = new OneEuroFilter()

    function detect() {
      frameId = requestAnimationFrame(detect)
      const video = videoRef.current
      const cursor = cursorRef.current
      const ctx = cursor?.getContext('2d')
      if (!video || !ctx || !landmarker) return
      if (video.readyState < 2 || video.currentTime === lastTime) return
      lastTime = video.currentTime

      // Map camera coordinates onto the board the same way CSS "cover" crops the video
      const scale = Math.max(WIDTH / video.videoWidth, HEIGHT / video.videoHeight)
      const w = video.videoWidth * scale
      const h = video.videoHeight * scale

      const now = performance.now()
      const hand = landmarker.detectForVideo(video, now).landmarks[0]
      ctx.clearRect(0, 0, WIDTH, HEIGHT)

      if (!hand) {
        pointedAt = -Infinity
        wasErasing = false
        openSince = 0
        wasDrawing = false
        smoothX.reset()
        smoothY.reset()
        setMode('idle')
        return
      }

      const point = (i: number): Point => ({
        x: hand[i].x * w - (w - WIDTH) / 2,
        y: hand[i].y * h - (h - HEIGHT) / 2,
      })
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
        const palm = point(9)
        const radius = distance(point(0), palm) * 0.7
        if (wasErasing) addPoint(palm.x, palm.y)
        else startStroke(palm.x, palm.y, '#000000', radius * 2, true)

        ctx.beginPath()
        ctx.arc(palm.x, palm.y, radius, 0, Math.PI * 2)
        ctx.setLineDash([10, 8])
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.setLineDash([])
      } else {
        if (drawing) {
          if (wasDrawing) addPoint(pen.x, pen.y)
          else startStroke(pen.x, pen.y, color, size)
        }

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
      wasDrawing = drawing && !erasing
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
  }, [started, startStroke, addPoint])

  return (
    <main className="app">
      <header className="topbar">
        <div className="logo">
          <span className="logo-dot" />
          AirCanvas
        </div>
        <div className="group">
          {phase === 'live' && (
            <div className={`status status-${mode}`} role="status">
              {MODE_LABEL[mode]}
            </div>
          )}
          {SYNC_URL && (
            <button className="status" onClick={() => setSharing((v) => !v)}>
              {connected ? `Invite · ${people} here` : 'Connecting…'}
            </button>
          )}
        </div>
      </header>

      <div className="stage">
        <div className="mirror">
          <video ref={videoRef} className={showCamera ? '' : 'dim'} autoPlay playsInline muted />
          <canvas ref={inkRef} width={WIDTH} height={HEIGHT} />
          <canvas ref={cursorRef} width={WIDTH} height={HEIGHT} />
        </div>

        {(phase === 'welcome' || phase === 'loading') && (
          <div className="overlay">
            <h1>
              Draw in <em>thin air.</em>
            </h1>
            <p>Your hand is the brush. Your video stays on your device.</p>
            <button
              className="primary"
              disabled={phase === 'loading'}
              onClick={startCamera}
            >
              {phase === 'loading' ? 'Warming up…' : 'Start drawing'}
            </button>
            {SYNC_URL && phase === 'welcome' && (
              <button className="link" onClick={() => setPhase('watching')}>
                Just watch
              </button>
            )}
            {error && <p className="error">{error}</p>}
            <ul className="guide">
              <li><b>☝️ One finger</b>to draw</li>
              <li><b>✌️ Two fingers</b>to move</li>
              <li><b>🖐️ Hold open</b>to erase</li>
            </ul>
          </div>
        )}
      </div>

      {sharing && <SharePanel onClose={() => setSharing(false)} />}

      {(phase === 'live' || phase === 'watching') && (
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
            <button onClick={clear}>Clear</button>
            {phase === 'watching' ? (
              <button onClick={startCamera}>Start camera</button>
            ) : (
              <button onClick={() => setShowCamera((v) => !v)}>
                {showCamera ? 'Hide camera' : 'Show camera'}
              </button>
            )}
            <button onClick={download}>Save</button>
          </div>
        </nav>
      )}
    </main>
  )
}