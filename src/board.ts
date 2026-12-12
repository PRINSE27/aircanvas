import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'

export const WIDTH = 1280
export const HEIGHT = 720

// Set VITE_SYNC_URL in production. On your own computer it uses the local server
export const SYNC_URL: string =
  import.meta.env.VITE_SYNC_URL ??
  (location.protocol === 'http:' ? `ws://${location.hostname}:1234` : '')

// Everyone with the same ?room= in the link shares one board
function getRoom() {
  const url = new URL(location.href)
  let room = url.searchParams.get('room')
  if (!room) {
    room = Math.random().toString(36).slice(2, 10)
    url.searchParams.set('room', room)
    history.replaceState(null, '', url)
  }
  return room
}

type Stroke = Y.Map<unknown>
const LOCAL = 'local' // marks my own changes, so undo never removes a friend's work

function createBoard() {
  const doc = new Y.Doc()
  const strokes = doc.getArray<Stroke>('strokes')
  const undoManager = new Y.UndoManager(strokes, { trackedOrigins: new Set([LOCAL]) })
  return { doc, strokes, undoManager, room: getRoom() }
}

function paint(ctx: CanvasRenderingContext2D, strokes: Y.Array<Stroke>) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT)
  for (const stroke of strokes) {
    const points = (stroke.get('points') as Y.Array<number>).toArray()
    const color = stroke.get('color') as string
    const size = stroke.get('size') as number
    const erase = stroke.get('erase') as boolean

    ctx.save()
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    ctx.strokeStyle = color
    ctx.lineWidth = size
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (!erase) {
      ctx.shadowColor = color
      ctx.shadowBlur = size
    }
    ctx.beginPath()
    ctx.moveTo(points[0], points[1])
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
    ctx.stroke()
    ctx.restore()
  }
}

export function useBoard(canvasRef: RefObject<HTMLCanvasElement | null>) {
  const [board] = useState(createBoard)
  const [connected, setConnected] = useState(false)
  const [people, setPeople] = useState(1)
  const current = useRef<Y.Array<number> | null>(null)

  useEffect(() => {
    if (!SYNC_URL) return
    const provider = new WebsocketProvider(SYNC_URL, board.room, board.doc)
    provider.on('status', ({ status }) => setConnected(status === 'connected'))
    provider.awareness.setLocalStateField('here', true) // announces me to others
    provider.awareness.on('change', () => setPeople(provider.awareness.getStates().size))
    return () => provider.destroy()
  }, [board])

  // Redraw at most once per frame whenever anyone changes the board
  useEffect(() => {
    let frame = 0
    const redraw = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const ctx = canvasRef.current?.getContext('2d')
        if (ctx) paint(ctx, board.strokes)
      })
    }
    board.strokes.observeDeep(redraw)
    redraw()
    return () => {
      board.strokes.unobserveDeep(redraw)
      cancelAnimationFrame(frame)
    }
  }, [board, canvasRef])

  const startStroke = useCallback(
    (x: number, y: number, color: string, size: number, erase = false) => {
      board.undoManager.stopCapturing() // each stroke is one undo step
      const points = new Y.Array<number>()
      points.push([x, y])
      const stroke = new Y.Map<unknown>([
        ['color', color],
        ['size', size],
        ['erase', erase],
        ['points', points],
      ])
      board.doc.transact(() => board.strokes.push([stroke]), LOCAL)
      current.current = points
    },
    [board],
  )

  const addPoint = useCallback(
    (x: number, y: number) => {
      board.doc.transact(() => current.current?.push([x, y]), LOCAL)
    },
    [board],
  )

  const undo = useCallback(() => {
    board.undoManager.undo()
  }, [board])

  const clear = useCallback(() => {
    board.undoManager.stopCapturing()
    board.doc.transact(() => board.strokes.delete(0, board.strokes.length), LOCAL)
  }, [board])

  return { startStroke, addPoint, undo, clear, connected, people }
}