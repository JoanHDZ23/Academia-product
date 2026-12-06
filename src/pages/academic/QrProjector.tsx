import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '../../components'
import { QrCode } from '../../components/QrCode'
import { ApiError, NetworkError, apiRequest, errorMessage, type ClassSessionResponse, type QrTokenResponse, type SessionDetailResponse } from '../../lib/api'
import { qrLink } from '../../lib/qr-token'

/** Cada cuánto se cambia el QR (una foto reenviada por WhatsApp deja de servir rápido). */
const ROTATE_MS = 45_000
/** Vida de cada QR en el servidor (minutos). */
const EXPIRA_MIN = 2
/** Cada cuánto se refresca "X de N marcaron". */
const POLL_MS = 10_000

type Estado = 'loading' | 'ok' | 'offline' | 'expired' | 'disabled' | 'error'

const marcaron = (d: SessionDetailResponse) =>
  d.estudiantes.filter((e) => e.asistencia && (e.asistencia.horaIngreso || e.asistencia.estado === 'presente' || e.asistencia.estado === 'tardanza')).length

/**
 * QR rotativo a pantalla completa para proyectar en el salón (A2).
 * Si se pierde la red, conserva el último QR hasta que vence y lo dice.
 */
export default function QrProjector({ token, session, onClose }: {
  token: string; session: ClassSessionResponse; onClose: () => void
}) {
  const [qr, setQr] = useState<QrTokenResponse | null>(null)
  const [estado, setEstado] = useState<Estado>('loading')
  const [error, setError] = useState<string | null>(null)
  const [conteo, setConteo] = useState<{ marcaron: number; total: number } | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const qrRef = useRef<QrTokenResponse | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  const generar = useCallback(async () => {
    try {
      const res = await apiRequest<QrTokenResponse>(`/academic/sessions/${session.id}/generate-qr`, {
        method: 'POST', token, body: { expiracionMin: EXPIRA_MIN },
      })
      qrRef.current = res
      setQr(res); setEstado('ok'); setError(null)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'QR_DESHABILITADO') { setEstado('disabled'); setError(err.message); return }
      if (err instanceof ApiError && err.code === 'SESION_CERRADA') { setEstado('error'); setError('La clase está finalizada o cancelada: ya no se puede mostrar el QR.'); return }
      // Sin red: se conserva el QR vigente hasta que venza.
      if (err instanceof NetworkError && qrRef.current) { setEstado('offline'); return }
      setEstado(err instanceof NetworkError ? 'offline' : 'error')
      setError(errorMessage(err, 'No se pudo generar el QR.'))
    }
  }, [session.id, token])

  // Genera y rota
  useEffect(() => {
    void generar()
    const id = setInterval(() => void generar(), ROTATE_MS)
    return () => clearInterval(id)
  }, [generar])

  // Conteo de alumnos que marcaron
  useEffect(() => {
    let alive = true
    const poll = async () => {
      try {
        const d = await apiRequest<SessionDetailResponse>(`/academic/sessions/${session.id}`, { token })
        if (alive) setConteo({ marcaron: marcaron(d), total: d.estudiantes.length })
      } catch { /* se mantiene el último conteo */ }
    }
    void poll()
    const id = setInterval(() => void poll(), POLL_MS)
    return () => { alive = false; clearInterval(id) }
  }, [session.id, token])

  // Reloj para saber si el QR venció sin red
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  // Pantalla encendida mientras se proyecta (si el navegador lo permite)
  useEffect(() => {
    type Lock = { release: () => Promise<void> }
    let lock: Lock | null = null
    const nav = navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<Lock> } }
    const pedir = () => { nav.wakeLock?.request('screen').then((l) => { lock = l }).catch(() => { /* sin soporte */ }) }
    pedir()
    const onVis = () => { if (document.visibilityState === 'visible') pedir() }
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); void lock?.release().catch(() => {}) }
  }, [])

  // Escape cierra; foco inicial en "Cerrar"
  useEffect(() => {
    rootRef.current?.querySelector<HTMLButtonElement>('[data-testid="qr-close"]')?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const vencido = !!qr && Date.parse(qr.expiracion) <= now
  const vista: Estado = qr && vencido ? 'expired' : estado
  const pantallaCompleta = () => { void document.documentElement.requestFullscreen?.().catch(() => {}) }

  return (
    <div ref={rootRef} className="ac-qr" role="dialog" aria-modal="true" aria-label="QR de asistencia" data-testid="qr-projector" data-state={vista}>
      <p className="ac-qr__title"><strong>{session.subjectNombre ?? 'Clase'}</strong> · {session.academicGroupNombre}</p>

      {qr && vista !== 'expired' && vista !== 'disabled' && (
        <QrCode value={qrLink(window.location.origin, qr.token)} label="Código QR para marcar asistencia" />
      )}
      {vista === 'loading' && !qr && <p className="ac-qr__meta">Generando el QR…</p>}
      {vista === 'expired' && <p className="ac-qr__meta ac-qr__expired" role="alert">Sin conexión: el QR venció. Se mostrará uno nuevo cuando vuelva la red.</p>}
      {vista === 'offline' && qr && <p className="ac-qr__meta ac-qr__expired" role="status">Sin conexión: este QR sirve hasta las {new Date(qr.expiracion).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}.</p>}
      {vista === 'offline' && !qr && <p className="ac-qr__meta ac-qr__expired" role="alert">Sin conexión. Conéctate para mostrar el QR o pasa lista a mano.</p>}
      {(vista === 'disabled' || vista === 'error') && <p className="ac-qr__meta ac-qr__expired" role="alert">{error}</p>}

      {vista === 'ok' && <p className="ac-qr__meta">Abre la app Klock Academia → <strong>Marcar con QR</strong>, o apunta con la cámara del celular.</p>}
      <p className="ac-qr__count" aria-live="polite" data-testid="qr-count">
        {conteo ? `${conteo.marcaron} de ${conteo.total} marcaron` : ' '}
      </p>
      <div className="ac-qr__bar">
        {typeof document !== 'undefined' && !document.fullscreenElement && (
          <Button variant="secondary" onClick={pantallaCompleta}>Pantalla completa</Button>
        )}
        <Button variant="primary" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); onClose() }} data-testid="qr-close">
          Cerrar y pasar lista
        </Button>
      </div>
    </div>
  )
}
