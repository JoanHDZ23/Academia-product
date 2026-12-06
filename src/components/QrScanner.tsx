import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CameraOff, CircleAlert, CircleCheck, Flashlight, Keyboard, X } from 'lucide-react'
import { Button } from './Button'

/**
 * Lector de QR con la cámara trasera.
 * Usa el BarcodeDetector nativo (Chrome Android) y, si no existe (iPhone, Firefox),
 * carga ZXing bajo demanda (mismo patrón que el escáner de Tracer).
 * Siempre ofrece "Escribir el código" por si la cámara no está disponible.
 */
type Native = { detect: (src: CanvasImageSource) => Promise<Array<{ rawValue?: string }>> }
type Zx = { decodeFromCanvas: (c: HTMLCanvasElement) => { getText: () => string } }

export function QrScanner({ onResult, onClose, busy = false, message, messageKind = 'error' }: {
  /** Texto leído (enlace o token). El escáner sigue leyendo hasta que se cierre. */
  onResult: (text: string) => void
  onClose: () => void
  /** Mientras se envía al servidor no se leen más códigos. */
  busy?: boolean
  message?: string | null
  messageKind?: 'error' | 'ok'
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const busyRef = useRef(busy)
  const onResultRef = useRef(onResult)
  const lastRef = useRef<{ text: string; at: number } | null>(null)
  const [camError, setCamError] = useState<string | null>(null)
  // Permiso de cámara negado: se muestran los pasos para volver a darlo.
  const [camDenied, setCamDenied] = useState(false)
  const [starting, setStarting] = useState(true)
  const [torch, setTorch] = useState<boolean | null>(null) // null = sin linterna
  const [manual, setManual] = useState(false)
  const [manualText, setManualText] = useState('')

  useEffect(() => { busyRef.current = busy }, [busy])
  useEffect(() => { onResultRef.current = onResult }, [onResult])

  // Escape cierra
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    const stop = () => {
      if (timer) clearTimeout(timer)
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }

    const makeNative = async (): Promise<Native | null> => {
      const BD = (window as unknown as { BarcodeDetector?: (new (o: { formats: string[] }) => Native) & { getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector
      if (!BD) return null
      try {
        const formats = await BD.getSupportedFormats?.().catch(() => null)
        if (formats && !formats.includes('qr_code')) return null
        return new BD({ formats: ['qr_code'] })
      } catch { return null }
    }
    const makeZxing = async (): Promise<Zx | null> => {
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser')
        return new BrowserQRCodeReader() as unknown as Zx
      } catch { return null }
    }

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('Este navegador no permite usar la cámara aquí. Escribe el código o abre el enlace del QR.')
        setManual(true); setStarting(false); return
      }
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      } catch (err) {
        const name = (err as { name?: string })?.name
        setCamDenied(name === 'NotAllowedError')
        setCamError(name === 'NotAllowedError'
          ? 'No diste permiso para usar la cámara. Actívalo en el navegador o escribe el código.'
          : 'No se pudo abrir la cámara. Escribe el código que muestra el docente.')
        setManual(true); setStarting(false); return
      }
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
      streamRef.current = stream
      const video = videoRef.current
      if (!video) return
      video.srcObject = stream
      try { await video.play() } catch { /* iOS reproduce tras el gesto */ }
      const track = stream.getVideoTracks()[0]
      const caps = (track?.getCapabilities?.() ?? {}) as Record<string, unknown>
      if (caps.torch) setTorch(false)
      setStarting(false)

      const native = await makeNative()
      const zx = native ? null : await makeZxing()
      if (!native && !zx) { setCamError('No se pudo cargar el lector. Escribe el código.'); setManual(true); return }

      const tick = async () => {
        if (cancelled) return
        if (!busyRef.current && ctx && video.videoWidth) {
          // Zona central (donde está el marco), reducida para leer rápido.
          const side = Math.min(video.videoWidth, video.videoHeight)
          const size = Math.min(side, 720)
          canvas.width = size; canvas.height = size
          ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size)
          let text: string | null = null
          try {
            if (native) text = (await native.detect(canvas))[0]?.rawValue ?? null
            else text = zx!.decodeFromCanvas(canvas).getText()
          } catch { text = null }
          // Evita reenviar el mismo código en bucle (2 s).
          const last = lastRef.current
          if (text && !(last && last.text === text && Date.now() - last.at < 2000)) {
            lastRef.current = { text, at: Date.now() }
            try { navigator.vibrate?.(40) } catch { /* sin vibración */ }
            onResultRef.current(text)
          }
        }
        timer = setTimeout(() => void tick(), native ? 150 : 250)
      }
      void tick()
    }
    void start()
    return () => { cancelled = true; stop() }
  }, [])

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track || torch === null) return
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] })
      setTorch(!torch)
    } catch { setTorch(null) }
  }

  const submitManual = (e: FormEvent) => {
    e.preventDefault()
    if (manualText.trim()) onResult(manualText.trim())
  }

  const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent)

  return (
    <div className="ac-scan" role="dialog" aria-modal="true" aria-labelledby="ac-scan-title" data-testid="qr-scanner"
      data-state={camError ? 'error' : starting ? 'loading' : busy ? 'sending' : 'ready'}>
      <header className="ac-scan__top">
        <h2 id="ac-scan-title" className="ac-scan__title">Marcar asistencia</h2>
        <button type="button" className="ac-scan__close" onClick={onClose} data-testid="scan-close">
          <X size={20} aria-hidden="true" />Cerrar
        </button>
      </header>
      <div className="ac-scan__video-wrap">
        <video ref={videoRef} className="ac-scan__video" playsInline muted autoPlay aria-hidden="true" />
        {!camError && <div className="ac-scan__frame" aria-hidden="true" />}
        {!camError && (
          <p className="ac-scan__hint" aria-live="polite">
            {/* TEXTO */}
            {starting ? 'Abriendo la cámara…' : busy ? 'Registrando tu asistencia…' : 'Apunta al código del tablero'}
          </p>
        )}
        {camError && (
          <div className="ac-scan__error" role="alert">
            <span className="ac-scan__error-icon" aria-hidden="true"><CameraOff size={30} /></span>
            <p className="ac-scan__error-title">{camDenied ? 'La cámara está bloqueada' : 'No pudimos usar la cámara'}</p>
            <p className="ac-scan__error-text">{camError}</p>
            {camDenied && (
              // TEXTO: pasos para volver a permitir la cámara.
              <ol className="ac-scan__steps">
                {isIOS ? (
                  <>
                    <li>Abre <strong>Ajustes ▸ Safari ▸ Cámara</strong>.</li>
                    <li>Elige <strong>Preguntar</strong> o <strong>Permitir</strong>.</li>
                    <li>Vuelve aquí y toca <strong>Marcar con QR</strong> otra vez.</li>
                  </>
                ) : (
                  <>
                    <li>Toca el candado junto a la dirección de la página.</li>
                    <li>En <strong>Cámara</strong>, elige <strong>Permitir</strong>.</li>
                    <li>Vuelve a abrir el escáner.</li>
                  </>
                )}
              </ol>
            )}
          </div>
        )}
      </div>
      <div className="ac-scan__bar">
        {message && (
          <p className={`ac-scan__msg ac-scan__msg--${messageKind}`} role={messageKind === 'error' ? 'alert' : 'status'} data-testid="scan-msg">
            {messageKind === 'ok' ? <CircleCheck size={18} aria-hidden="true" /> : <CircleAlert size={18} aria-hidden="true" />}
            <span>{message}</span>
          </p>
        )}
        {manual && (
          <form className="ac-scan__manual" onSubmit={submitManual}>
            <input aria-label="Código o enlace del QR" placeholder="Pega el enlace o el código" value={manualText}
              onChange={(e) => setManualText(e.target.value)} autoFocus={!!camError} data-testid="scan-manual-input"
              autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="send" />
            <Button type="submit" variant="primary" disabled={busy || !manualText.trim()}>Enviar</Button>
          </form>
        )}
        {!manual && <Button variant="secondary" className="ac-btn" onClick={() => setManual(true)}><Keyboard size={18} aria-hidden="true" />Escribir el código</Button>}
        {torch !== null && (
          <Button variant="secondary" className="ac-btn" aria-pressed={torch} onClick={() => void toggleTorch()}>
            <Flashlight size={18} aria-hidden="true" />{torch ? 'Apagar linterna' : 'Linterna'}
          </Button>
        )}
      </div>
    </div>
  )
}
