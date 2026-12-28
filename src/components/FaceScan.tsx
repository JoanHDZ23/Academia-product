/**
 * FaceScan — captura de selfie guiada estilo Nequi.
 *
 * - Marco circular con silueta de referencia.
 * - Instrucciones claras ("expresión neutra, sin gafas ni sombrero").
 * - Detección facial en vivo con face-api.js.
 * - Captura AUTOMÁTICA cuando el rostro está bien posicionado y estable.
 * - Botón manual de respaldo.
 *
 * Reutilizable para: registro inicial de rostro y verificación de entrada.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { assessFace, type FaceBox } from '../lib/face-quality'

interface FaceScanProps {
  /** Se llama con el dataURL JPEG cuando se captura la selfie. */
  onCapture: (dataUrl: string) => void
  /** Se llama si el usuario cancela. */
  onCancel?: () => void
  /** Título mostrado arriba. */
  title?: string
  /** Subtítulo con instrucciones. */
  subtitle?: string
  /** Texto del botón de captura manual. */
  captureLabel?: string
  /** Si true, captura automáticamente al detectar rostro estable (default true). */
  autoCapture?: boolean
}

type ScanState = 'loading' | 'searching' | 'detected' | 'capturing'

export function FaceScan({
  onCapture,
  onCancel,
  title = 'Tómate una selfie',
  subtitle = 'Mantén una expresión neutra, busca una luz equilibrada y quítate las gafas y los sombreros',
  captureLabel = 'Tomar selfie',
  autoCapture = true,
}: FaceScanProps) {
  const videoRef  = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [state, setState] = useState<ScanState>('loading')
  const [error, setError] = useState<string | null>(null)
  // Indicación en vivo (acércate, más luz, quédate quieto…).
  const [hint, setHint] = useState('Centra tu rostro en el círculo')
  // Contador de frames consecutivos con rostro bien posicionado (para estabilidad)
  const stableFramesRef = useRef(0)
  const capturedRef = useRef(false)

  /** Toma la foto actual y dos más seguidas (se promedian al reconocer el rostro). */
  const capture = useCallback(() => {
    const video = videoRef.current
    if (!video || capturedRef.current) return
    capturedRef.current = true
    setState('capturing')
    const canvas = document.createElement('canvas')
    canvas.width  = video.videoWidth  || 640
    canvas.height = video.videoHeight || 480
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const snap = () => { ctx.drawImage(video, 0, 0, canvas.width, canvas.height); return canvas.toDataURL('image/jpeg', 0.9) }
    const first = snap()
    const extra: string[] = []
    const finish = () => {
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
      void import('../lib/face-scan').then(({ rememberCaptureFrames }) => rememberCaptureFrames(first, extra)).finally(() => onCapture(first))
    }
    // Dos fotos más con 150 ms de diferencia (la cámara sigue encendida).
    setTimeout(() => { extra.push(snap()); setTimeout(() => { extra.push(snap()); finish() }, 150) }, 150)
  }, [onCapture])

  /** Brillo medio (0–255) de la zona del rostro, en una muestra pequeña. */
  const brightnessOf = (video: HTMLVideoElement, box: FaceBox): number | null => {
    try {
      const c = document.createElement('canvas')
      c.width = 32; c.height = 32
      const cx = c.getContext('2d', { willReadFrequently: true })
      if (!cx) return null
      cx.drawImage(video, box.x, box.y, box.width, box.height, 0, 0, 32, 32)
      const d = cx.getImageData(0, 0, 32, 32).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
      return sum / (d.length / 4)
    } catch { return null }
  }

  useEffect(() => {
    let cancelled = false
    let animFrame = 0

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } },
          audio: false,
        })
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        streamRef.current = stream
        if (videoRef.current) videoRef.current.srcObject = stream

        // Cargar modelos de detección facial
        const { loadFaceModels } = await import('../lib/face-scan')
        const loaded = await loadFaceModels()
        if (cancelled) return

        if (!loaded) {
          // Sin modelos: permitir captura manual (no bloquear)
          setState('detected')
          return
        }

        const faceapi = await import('face-api.js')
        setState('searching')

        let previous: FaceBox | null = null
        let misses = 0
        const detect = async () => {
          if (cancelled || capturedRef.current) return
          const video = videoRef.current
          if (!video || video.readyState < 2) {
            animFrame = window.setTimeout(() => void detect(), 150)
            return
          }
          // Primero el detector normal; si falla varias veces seguidas, uno más tolerante (poca luz).
          const options = misses < 4
            ? new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.45 })
            : new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.3 })
          const dets = await faceapi.detectAllFaces(video, options)
          if (cancelled || capturedRef.current) return
          const boxes = dets.map((d) => ({ x: d.box.x, y: d.box.y, width: d.box.width, height: d.box.height }))
          misses = boxes.length ? 0 : misses + 1
          const main = boxes.reduce<FaceBox | null>((a, b) => (!a || b.width * b.height > a.width * a.height ? b : a), null)
          const a = assessFace({
            boxes, videoWidth: video.videoWidth, videoHeight: video.videoHeight,
            brightness: main ? brightnessOf(video, main) : null, previous,
          })
          previous = a.box
          setHint(a.hint)
          if (a.ok) {
            stableFramesRef.current += 1
            setState('detected')
            // Captura automática tras ~5 lecturas buenas seguidas (≈0,6 s quieto).
            if (autoCapture && stableFramesRef.current >= 5) { capture(); return }
          } else {
            stableFramesRef.current = 0
            setState('searching')
          }
          // Cada ~120 ms: suficiente para seguir el rostro sin calentar el celular.
          animFrame = window.setTimeout(() => void detect(), 120)
        }
        void detect()
      } catch {
        if (!cancelled) setError('No se pudo acceder a la cámara. Verifica los permisos.')
      }
    }
    void start()

    return () => {
      cancelled = true
      clearTimeout(animFrame)
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const statusText =
    error ? error
    : state === 'loading'   ? 'Iniciando cámara…'
    : state === 'searching' ? hint
    : state === 'detected'  ? (autoCapture ? hint : 'Rostro detectado')
    : 'Capturando…'

  return (
    <div className="facescan">
      <div className="facescan__head">
        <h2 className="facescan__title">{title}</h2>
        <p className="facescan__subtitle">{subtitle}</p>
      </div>

      {/* Marco circular con silueta */}
      <div className={`facescan__ring facescan__ring--${state}`}>
        <div className="facescan__circle">
          <video ref={videoRef} autoPlay playsInline muted className="facescan__video" />
          {/* Silueta de referencia cuando aún no hay rostro */}
          {(state === 'loading' || state === 'searching') && (
            <svg className="facescan__silhouette" viewBox="0 0 120 140" aria-hidden="true">
              {/* Cabeza — superficie del tema (se controla por CSS: claro/oscuro) */}
              <path className="facescan__head-shape" d="M60 18 C43 18 32 33 32 53 C32 68 41 82 60 90 C79 82 88 68 88 53 C88 33 77 18 60 18 Z" />
              {/* Hombros — color de marca (violeta) */}
              <path d="M20 140 C20 106 39 92 60 92 C81 92 100 106 100 140 Z" fill="currentColor" />
            </svg>
          )}
        </div>
      </div>

      <p className="facescan__status">{statusText}</p>

      {/* Botón manual (respaldo) + cancelar */}
      <div className="facescan__actions">
        {!autoCapture || error ? (
          <button
            type="button"
            className="facescan__btn facescan__btn--primary"
            onClick={capture}
            disabled={state === 'loading' || state === 'capturing'}
          >
            {captureLabel}
          </button>
        ) : (
          <button
            type="button"
            className="facescan__btn facescan__btn--ghost"
            onClick={capture}
            disabled={state === 'loading' || state === 'capturing'}
          >
            Tomar ahora
          </button>
        )}
        {onCancel && (
          <button type="button" className="facescan__btn facescan__btn--text" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </div>
  )
}
