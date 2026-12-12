import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'

export default function SharePanel({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false)

  return (
    <div className="share" role="dialog" aria-label="Invite friends">
      <h2>Draw together</h2>
      <div className="qr">
        <QRCodeSVG value={location.href} size={180} />
      </div>
      <p>Scan the code, or send the link.</p>
      <button
        className="primary"
        onClick={async () => {
          await navigator.clipboard.writeText(location.href)
          setCopied(true)
        }}
      >
        {copied ? 'Copied!' : 'Copy link'}
      </button>
      <button onClick={onClose}>Close</button>
    </div>
  )
}