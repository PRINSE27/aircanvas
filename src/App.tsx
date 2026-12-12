import { useEffect, useRef, useState } from 'react'
import './App.css'

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let stream: MediaStream | undefined
    let cancelled = false

    async function startCamera() {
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
      } catch {
        setError('Could not open the camera. Check browser permissions.')
      }
    }

    startCamera()

    return () => {
      cancelled = true
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  return (
    <main>
      <h1>AirCanvas</h1>
      {error && <p>{error}</p>}
      <video ref={videoRef} className="camera" autoPlay playsInline muted />
    </main>
  )
}