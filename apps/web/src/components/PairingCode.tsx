import { useSyncExternalStore } from 'react'
import { encode } from 'uqr'

// A new device token as a QR code, for the phone app's Scan QR Code. It holds
// this page's address and the token, as callback://connect?server=…&token=…
// The phone can only use an address it can reach, so on localhost it says
// to open the page by the tailnet name instead.

const noSubscription = () => () => {}

export const pairingUrl = (server: string, token: string) =>
  `callback://connect?${new URLSearchParams({ server, token }).toString()}`

function QrCode({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: 2 })
  // One path of 1×1 squares, so the SVG stays small and scales crisply.
  const d = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('')
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} className="cb-qr" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  )
}

export function PairingCode({ token }: { token: string }) {
  const origin = useSyncExternalStore(
    noSubscription,
    () => window.location.origin,
    () => '',
  )
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)
  if (local) {
    return (
      <p className="cb-alert">
        This page is open at {origin}, which your phone can’t reach, so there’s no QR code. Open it at your tailnet
        address (<code>callback status</code> prints it), make a device token there, and revoke this one.
      </p>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-5">
      <QrCode text={pairingUrl(origin, token)} label="QR code for the phone app" />
      <div className="min-w-56 flex-1 space-y-2">
        <p className="text-body font-medium">Scan it with the phone app</p>
        <p className="text-meta text-secondary">
          In Callback on your phone, tap Connect, then Scan QR Code. The code holds this server’s address ({origin}) and
          the token, so treat it like the token.
        </p>
      </div>
    </div>
  )
}
