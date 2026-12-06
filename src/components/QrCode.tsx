import { useMemo } from 'react'
import qrcode from 'qrcode-generator'

/** Dibuja un QR como SVG escalable (nítido en proyector). Corrección M: aguanta reflejos de pantalla. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M')
    qr.addData(value)
    qr.make()
    return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true })
  }, [value])
  return <div className="ac-qr__code" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />
}
