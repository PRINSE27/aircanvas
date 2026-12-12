<div align="center">

# ✨ AirCanvas

### Draw in thin air. Your hand is the brush.

A real-time collaborative whiteboard you control with hand gestures, right in the browser.

**[🚀 Try the live demo](https://aircanvasbyprince.vercel.app/)**

![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-0097A7?logo=google&logoColor=white)
![Yjs](https://img.shields.io/badge/Yjs-CRDT-f5a623)

<!-- Add your recording as docs/demo.gif, then remove the arrows around the next line -->
<!-- ![AirCanvas demo](docs/demo.gif) -->

</div>

## 🎯 Features

- **Draw with one finger** in front of your webcam, with no mouse or touch
- **Live collaboration**: invite friends with a QR code or link
- **Smooth strokes** using the One Euro Filter
- **6 colours and 3 brush sizes** with a neon glow
- **Undo** that removes only your own strokes
- **Save** your artwork as a PNG
- **Private video**: hand tracking runs on your device, and only strokes are shared

## ✋ Gestures

| Gesture | Action |
|---|---|
| ☝️ One finger | Draw |
| ✌️ Two fingers | Move without drawing |
| 🖐️ Open palm (hold for half a second) | Erase |

> Tip: use good lighting and keep your whole hand in view.

## ⚙️ How it works

```mermaid
flowchart LR
    A[Webcam] --> B[MediaPipe<br/>21 hand points]
    B --> C[Gesture detection]
    C --> D[One Euro Filter]
    D --> E[Yjs shared board]
    E --> F[HTML Canvas]
    E <--> G[WebSocket server]
    G <--> H[Friends' devices]
```

## 🧠 Engineering challenges

| Problem | Solution |
|---|---|
| Raw hand tracking is shaky | One Euro Filter: more smoothing when slow, less lag when fast |
| A missed frame could break a line | A 120 ms grace period keeps the stroke going |
| Erasing by accident | The open palm must be held for half a second |
| Several people editing at once | Strokes are stored in a Yjs CRDT, so everyone converges |
| Undo could remove a friend's work | `Y.UndoManager` tracks only local changes |

## 🛠️ Tech stack

| Area | Tools |
|---|---|
| Frontend | React, TypeScript, Vite, HTML Canvas |
| Hand tracking | MediaPipe Hand Landmarker |
| Collaboration | Yjs, y-websocket |
| Hosting | Vercel (app), Render (sync server) |

## 💻 Run locally

You need Node.js (latest LTS) and a webcam.

```bash
git clone https://github.com/PRINSE27/aircanvas.git
cd aircanvas
npm install
```

Start the sync server:

```bash
cd server
npm install
npx y-websocket-server
```

In a second terminal, from the project folder:

```bash
npm run dev
```

For production, set `VITE_SYNC_URL` to your server's `wss://` address.

## ⚠️ Known limitations

- The free server sleeps when idle, so the first connection can take up to a minute
- Boards are not saved permanently
- Anyone with a room link can draw on or clear that board

## 🗺️ Roadmap

- [ ] Shape snapping
- [ ] AI Beautify for rough diagrams
- [ ] Mouse and touch drawing
- [ ] Saved boards

## 👤 Author

**Prince** · [GitHub](https://github.com/PRINSE27)

⭐ If you like this project, give it a star!