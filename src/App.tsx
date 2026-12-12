import { useEffect, useRef, useState } from 'react'
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { OneEuroFilter } from './oneEuro'
import './App.css'

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm'
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null) // cursor layer
  const inkRef = useRef<HTMLCanvasElement>(null) // drawing layer
  const [status, setStatus] = useState('Loading...')

  function clearDrawing() {
    const ink = inkRef.current
    ink?.getContext('2d')?.clearRect(0, 0, ink.width, ink.height)
  }

  useEffect(() => {
    let stream: MediaStream | undefined
    let landmarker: HandLandmarker | undefined
    let frameId = 0
    let lastTime = -1
    let cancelled = false
    let pinching = false
    let last: { x: number; y: number } | null = null
        let openSince = 0
        const smoothX = new OneEuroFilter()
    const smoothY = new OneEuroFilter()

    function detect() {
      const video = videoRef.current
      const canvas = canvasRef.current
      const ink = inkRef.current
      const ctx = canvas?.getContext('2d')
      const inkCtx = ink?.getContext('2d')

      // Only process new video frames
      if (video && canvas && ink && ctx && inkCtx && landmarker && video.readyState >= 2 && video.currentTime !== lastTime) {
        lastTime = video.currentTime
        const w = video.videoWidth
        const h = video.videoHeight
        // Resizing clears a canvas, so only do it when the size changes
        for (const c of [canvas, ink]) {
          if (c.width !== w) c.width = w
          if (c.height !== h) c.height = h
        }

        const hand = landmarker.detectForVideo(video, performance.now()).landmarks[0]
        ctx.clearRect(0, 0, w, h)

        if (!hand) {
          pinching = false
          last = null
                    smoothX.reset()
          smoothY.reset()
                    openSince = 0
        } else {
          const point = (i: number) => ({ x: hand[i].x * w, y: hand[i].y * h })
          const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
            Math.hypot(a.x - b.x, a.y - b.y)

          const thumb = point(4)
          const index = point(8)
          // Divide by palm size so it works near or far from the camera
          const ratio = distance(thumb, index) / distance(point(0), point(9))
          // Two thresholds stop the pen flickering on and off
          pinching = pinching ? ratio < 0.45 : ratio < 0.3

          const now = performance.now()
          const pen = {
            x: smoothX.filter((thumb.x + index.x) / 2, now),
            y: smoothY.filter((thumb.y + index.y) / 2, now),
          }
          // A finger is straight if its tip is farther from the wrist than its middle joint
          const straight = (tip: number) =>
            distance(point(tip), point(0)) > distance(point(tip - 2), point(0)) * 1.15
          const openPalm = !pinching && [8, 12, 16, 20].every(straight)
          if (!openPalm) openSince = 0
          else if (!openSince) openSince = now
          // Hold the palm open briefly so releasing a pinch doesn't erase
          const erasing = openPalm && now - openSince > 500

          if (erasing) {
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
            ctx.strokeStyle = '#ffffff'
            ctx.lineWidth = 3
            ctx.stroke()
          } else {
            if (pinching && last) {
              inkCtx.beginPath()
              inkCtx.moveTo(last.x, last.y)
              inkCtx.lineTo(pen.x, pen.y)
              inkCtx.strokeStyle = '#22d3ee'
              inkCtx.lineWidth = 6
              inkCtx.lineCap = 'round'
              inkCtx.stroke()
            }
            last = pinching ? pen : null

            ctx.beginPath()
            ctx.arc(pen.x, pen.y, pinching ? 6 : 10, 0, Math.PI * 2)
            ctx.fillStyle = pinching ? '#f472b6' : '#22d3ee'
            ctx.fill()
          }
        }
      }
      frameId = requestAnimationFrame(detect)
    }

    async function start() {
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480 },
        })
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop())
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
        setStatus('Pinch thumb and index finger to draw')
        detect()
      } catch (err) {
        console.error(err)
        setStatus('Could not start. Check camera permission and internet.')
      }
    }

    start()

    return () => {
      cancelled = true
      cancelAnimationFrame(frameId)
      landmarker?.close()
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  return (
    <main>
      <h1>AirCanvas</h1>
      <p>{status}</p>
      <div className="stage">
        <video ref={videoRef} autoPlay playsInline muted />
        <canvas ref={inkRef} />
        <canvas ref={canvasRef} />
      </div>
      <button onClick={clearDrawing}>Clear</button>
    </main>
  )
}