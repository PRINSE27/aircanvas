import { useEffect, useRef, useState } from 'react'
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import './App.css'

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm'
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState('Loading...')

  useEffect(() => {
    let stream: MediaStream | undefined
    let landmarker: HandLandmarker | undefined
    let frameId = 0
    let lastTime = -1
    let cancelled = false

    function detect() {
      const video = videoRef.current
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')

      // Only process new video frames
      if (video && canvas && ctx && landmarker && video.readyState >= 2 && video.currentTime !== lastTime) {
        lastTime = video.currentTime
        if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth
        if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight

        const result = landmarker.detectForVideo(video, performance.now())
        ctx.clearRect(0, 0, canvas.width, canvas.height)

        const tip = result.landmarks[0]?.[8] // point 8 = index fingertip
        if (tip) {
          ctx.beginPath()
          ctx.arc(tip.x * canvas.width, tip.y * canvas.height, 10, 0, Math.PI * 2)
          ctx.fillStyle = '#22d3ee'
          ctx.fill()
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
        setStatus('Raise your index finger')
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
        <canvas ref={canvasRef} />
      </div>
    </main>
  )
}