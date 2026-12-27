import BoardTab from './academic/BoardTab'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Bell, CalendarCheck, CircleCheck, Clock, Laptop, Lock, MapPin, QrCode, ScanFace, UserRound, Users, WifiOff } from 'lucide-react'
import { Button } from '../components'
import { FaceScan } from '../components/FaceScan'
import { ApiError, NetworkError, apiRequest, errorMessage, type AcademicNotification, type InstitutionSettings, type IngresoQrResponse, type StudentTodaySession } from '../lib/api'
import { getCurrentToken, getCurrentUser } from '../lib/auth-storage'
import { extractQrToken, mensajeIngresoQr, takePendingQr } from '../lib/qr-token'
import { loadInstitutionSettings } from '../lib/settings'
import { Skeleton, StateBlock, useOnline } from './academic/ui'
import MyAttendanceCard from './student/MyAttendanceCard'
import MyExcuses from './student/MyExcuses'

// El lector (y ZXing en iPhone) solo se descarga al abrir la cámara.
const QrScanner = lazy(() => import('../components/QrScanner').then((m) => ({ default: m.QrScanner })))

const hora = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) : '')

/** "Listo: ingreso 7:02 (a tiempo)" / "(12 min tarde)" a partir de la respuesta de ingreso-qr. */
function textoIngreso(res: IngresoQrResponse): string {
  const materia = res.session?.subject ? ` a ${res.session.subject}` : ''
  if (res.yaRegistrado) return `Tu asistencia${materia} ya estaba registrada.`
  const min = res.minutosTardanza ?? 0
  const cuando = min > 0 ? `${min} min tarde` : 'a tiempo'
  const pendiente = res.validacionIngreso === 'pendiente' ? ' Queda pendiente de validar por tu docente.' : ''
  return `Listo: ingreso${materia} ${hora(res.attendance?.horaIngreso)} (${cuando}).${pendiente}`
}

/** Obtiene coordenadas del navegador. */
function getCoords(): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Tu dispositivo no permite obtener la ubicación.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => reject(new Error('Debes permitir la ubicación para marcar asistencia en la sede.')),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    )
  })
}

export default function StudentHome() {
  const token = getCurrentToken() ?? ''
  const user = getCurrentUser()
  const [sesiones, setSesiones] = useState<StudentTodaySession[]>([])
  const [notifs, setNotifs] = useState<AcademicNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [settings, setSettings] = useState<InstitutionSettings>({})
  const online = useOnline()

  // Marcación con QR (A2)
  const [scanning, setScanning] = useState(false)
  const [qrBusy, setQrBusy] = useState(false)
  const [scanMsg, setScanMsg] = useState<string | null>(null)
  const [qrResult, setQrResult] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const sendingRef = useRef(false)

  // Marcación — la cámara/escaneo lo gestiona el componente FaceScan.
  const [marking, setMarking] = useState<StudentTodaySession | null>(null)
  const [step, setStep] = useState<'idle' | 'camera' | 'sending'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [today, noti] = await Promise.all([
        apiRequest<{ sesiones: StudentTodaySession[] }>('/academic-attendance/student/my-today', { token }),
        apiRequest<{ notifications: AcademicNotification[] }>('/academic/notifications', { token }),
      ])
      setSesiones(today.sesiones)
      setNotifs(noti.notifications)
      setLoadError(null)
    } catch (err) {
      setLoadError(err instanceof NetworkError ? 'offline' : errorMessage(err, 'No se pudieron cargar tus clases.'))
    } finally { setLoading(false) }
  }, [token])

  useEffect(() => { void load() }, [load])
  useEffect(() => { void loadInstitutionSettings(token).then(setSettings) }, [token])

  /** Envía el token del QR. Devuelve true si quedó registrado. */
  const enviarQr = useCallback(async (qrToken: string, desdeEscaner: boolean): Promise<boolean> => {
    if (sendingRef.current) return false
    sendingRef.current = true
    setQrBusy(true); setScanMsg(null)
    try {
      const res = await apiRequest<IngresoQrResponse>('/academic-attendance/student/ingreso-qr', { method: 'POST', token, body: { qrToken } })
      setQrResult({ kind: 'ok', text: textoIngreso(res) })
      setScanning(false)
      void load()
      return true
    } catch (err) {
      const text = err instanceof NetworkError
        ? 'Sin conexión. El QR necesita internet: conéctate y vuelve a escanear, o pide a tu docente que te marque en la lista.'
        : mensajeIngresoQr(err instanceof ApiError ? err.code : undefined, errorMessage(err, 'No se pudo registrar tu asistencia.'))
      if (desdeEscaner) setScanMsg(text)
      else setQrResult({ kind: 'error', text })
      return false
    } finally {
      sendingRef.current = false
      setQrBusy(false)
    }
  }, [token, load])

  // QR abierto con la cámara del sistema (/dashboard/marcar?qr=…): se envía al entrar.
  useEffect(() => {
    const pendiente = takePendingQr()
    if (!pendiente) return
    void enviarQr(pendiente, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const onScan = (text: string) => {
    const qrToken = extractQrToken(text)
    if (!qrToken) { setScanMsg('Ese código no es un QR de asistencia. Escanea el que muestra tu docente.'); return }
    void enviarQr(qrToken, true)
  }
  const openScanner = () => { setQrResult(null); setScanMsg(null); setScanning(true) }
  const qrOn = settings.habilitarQrDinamico !== false
  // Rostro: opción secundaria si la institución lo pide o si el QR está desactivado.
  const faceOn = !!settings.requireBiometric || !qrOn

  const startMark = (s: StudentTodaySession) => {
    setMarking(s); setError(null); setStep('camera'); setRetryKey((k) => k + 1)
  }

  const cancelMark = () => { setMarking(null); setStep('idle'); setError(null) }

  /** Recibe la selfie capturada por FaceScan, resuelve ubicación y marca asistencia. */
  const handleCapture = async (dataUrl: string) => {
    if (!marking) return
    setStep('sending'); setError(null)
    try {
      const imageBase64 = dataUrl // ya es un dataURL JPEG

      // Ubicación: obligatoria para clases presenciales; opcional si es virtual.
      let coords: { latitude: number; longitude: number } | null = null
      if (marking.esVirtual) {
        try { coords = await getCoords() } catch { coords = null }
      } else {
        coords = await getCoords()
      }

      await apiRequest('/academic-attendance/student/ingreso-biometrico', {
        method: 'POST', token,
        body: { imageBase64, latitude: coords?.latitude, longitude: coords?.longitude, sessionId: marking.id },
      })
      setMarking(null); setStep('idle')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo marcar la asistencia.')
      setStep('camera')
      setRetryKey((k) => k + 1) // reinicia el escáner para reintentar
    }
  }

  const proxima = sesiones.find((s) => !s.yaMarcoIngreso) ?? sesiones[0]

  return (
    <div className="student-home">
      <header className="student-home__header">
        <h1>Hola, {user?.nombreCompleto?.split(' ')[0] ?? 'estudiante'}</h1>
        <p>Estas son tus clases de hoy.</p>
      </header>

      {!online && <div className="ac-banner ac-banner--offline" role="status"><WifiOff className="ac-banner__icon" size={18} aria-hidden="true" /><span><strong>Sin conexión.</strong> Para marcar asistencia necesitas internet.</span></div>}

      {qrResult && (
        <div className={`ac-banner ac-banner--${qrResult.kind === 'ok' ? 'ok' : 'error'}`} role={qrResult.kind === 'ok' ? 'status' : 'alert'} data-testid="qr-result">
          {qrResult.kind === 'ok' && <CircleCheck className="ac-banner__icon" size={20} aria-hidden="true" />}
          <span>{qrResult.text}</span>
          {qrResult.kind === 'error' && qrOn && <Button size="sm" variant="secondary" className="ac-banner__action" onClick={openScanner}>Volver a escanear</Button>}
        </div>
      )}
      {qrBusy && !scanning && <div className="ac-banner" role="status">Registrando tu asistencia…</div>}

      {loading && sesiones.length === 0 && <Skeleton rows={2} card />}
      {!loading && loadError && sesiones.length === 0 && (
        loadError === 'offline'
          ? <StateBlock kind="offline" title="Sin conexión" text="No pudimos cargar tus clases de hoy." action={<Button size="sm" variant="primary" onClick={() => void load()}>Reintentar</Button>} />
          : <StateBlock kind="error" title="No se pudieron cargar tus clases" text={loadError} action={<Button size="sm" variant="primary" onClick={() => void load()}>Reintentar</Button>} />
      )}

      {/* Notificación de clase próxima */}
      {!loading && proxima && (
        <div className="student-next-card" data-testid="next-class">
          <div className="student-next-card__badge">Próxima clase</div>
          <h2>{proxima.subjectNombre}</h2>
          <p className="student-next-card__meta">
            <Clock size={15} aria-hidden="true" />{proxima.horaInicio}{proxima.horaFin ? `–${proxima.horaFin}` : ''}
            <Users size={15} aria-hidden="true" style={{ marginLeft: '.35rem' }} />{proxima.academicGroupNombre}
          </p>
          {proxima.docenteNombre && <p className="student-next-card__meta"><UserRound size={15} aria-hidden="true" />{proxima.docenteNombre}</p>}
          {proxima.esVirtual ? (
            <p className="student-next-card__sede"><Laptop size={15} aria-hidden="true" />Clase virtual.</p>
          ) : proxima.sede ? (
            <p className="student-next-card__sede">
              <MapPin size={15} aria-hidden="true" />{proxima.sede.nombre}{proxima.sede.direccion ? ` · ${proxima.sede.direccion}` : ''}
              {proxima.sede.latitud && proxima.sede.longitud && (
                <a className="student-sede-link" href={`https://www.google.com/maps/search/?api=1&query=${proxima.sede.latitud},${proxima.sede.longitud}`} target="_blank" rel="noreferrer"> Ver ubicación</a>
              )}
            </p>
          ) : null}

          {proxima.estado === 'finalizada' ? (
            <div className="student-marked"><Lock size={16} aria-hidden="true" />Clase finalizada{proxima.miEstado ? ` · tu estado: ${proxima.miEstado}` : ''}</div>
          ) : proxima.yaMarcoIngreso ? (
            <div className="student-marked"><CircleCheck size={18} aria-hidden="true" />Ya marcaste tu ingreso ({proxima.miEstado})</div>
          ) : (
            <>
              {qrOn && (
                <Button variant="primary" className="ac-primary-cta ac-btn" data-testid="scan-open" disabled={!online} onClick={openScanner}>
                  {/* TEXTO */}
                  <QrCode size={22} aria-hidden="true" />Marcar con QR
                </Button>
              )}
              {qrOn && <small className="student-next-card__hint">Escanea el código que proyecta tu docente en el salón.</small>}
              {faceOn && (qrOn
                ? <button type="button" className="ac-link-btn student-next-card__alt" data-testid="face-open" onClick={() => startMark(proxima)}><ScanFace size={18} aria-hidden="true" />Prefiero usar mi rostro</button>
                : <Button variant="primary" className="ac-primary-cta ac-btn" data-testid="face-open" onClick={() => startMark(proxima)}><ScanFace size={22} aria-hidden="true" />Marcar con mi rostro</Button>)}
              {!qrOn && !faceOn && <small className="student-next-card__meta">Tu docente registra la asistencia en la lista.</small>}
            </>
          )}
        </div>
      )}

      {!loading && !loadError && sesiones.length === 0 && (
        <div className="student-empty-card" data-testid="no-classes">
          <span className="ac-state__icon" aria-hidden="true" style={{ alignSelf: 'center' }}><CalendarCheck size={22} /></span>
          <p>No tienes clases programadas para hoy.</p>
          <small>Los días con clase verás aquí el botón para marcar tu asistencia.</small>
        </div>
      )}

      {/* Resto de clases del día */}
      {sesiones.length > 1 && (
        <section className="student-list">
          <h3>Todas tus clases de hoy</h3>
          {sesiones.map((s) => (
            <div key={s.id} className="student-list__item">
              <div>
                <strong>{s.horaInicio}{s.horaFin ? `–${s.horaFin}` : ''} · {s.subjectNombre}</strong>
                <small>{s.academicGroupNombre}{s.sede ? ` · ${s.sede.nombre}` : ''}</small>
              </div>
              {s.estado === 'finalizada'
                ? <span className="student-badge"><Lock size={13} aria-hidden="true" />{s.miEstado ?? 'finalizada'}</span>
                : s.yaMarcoIngreso
                  ? <span className="student-badge student-badge--ok"><CircleCheck size={14} aria-hidden="true" />{s.miEstado}</span>
                  : qrOn
                    ? <Button size="sm" variant="secondary" className="ac-btn" disabled={!online} onClick={openScanner}><QrCode size={16} aria-hidden="true" />Marcar</Button>
                    : faceOn ? <Button size="sm" variant="ghost" onClick={() => startMark(s)}>Marcar</Button> : null}
            </div>
          ))}
        </section>
      )}

      {/* Tablero de mis grupos (avisos, tareas y material de los docentes) */}
      <BoardTab token={token} role="estudiante" notify={(_k, m) => console.warn('[tablero]', m)} compact />

      {/* A4: Mi asistencia y Mis excusas */}
      {user?.id && <MyAttendanceCard token={token} userId={user.id} />}
      <MyExcuses token={token} requiereExcusaFormal={!!settings.requiereExcusaFormal} online={online} />

      {/* Notificaciones */}
      {notifs.length > 0 && (
        <section className="student-list">
          <h3 className="ac-section-title"><Bell size={18} aria-hidden="true" />Notificaciones</h3>
          {notifs.map((n) => (
            <div key={n.id} className={`student-notif student-notif--${n.nivel}`}>
              <strong>{n.titulo}</strong>
              <small>{n.detalle}</small>
            </div>
          ))}
        </section>
      )}

      {scanning && (
        <Suspense fallback={<div className="ac-scan" data-state="loading" role="status"><p className="ac-scan__hint" style={{ top: '50%' }}>Abriendo la cámara…</p></div>}>
          <QrScanner onResult={onScan} onClose={() => setScanning(false)} busy={qrBusy} message={scanMsg} />
        </Suspense>
      )}

      {/* Modal cámara — selfie guiada estilo Nequi */}
      {marking && (
        <div className="student-cam-overlay" onClick={(e) => { if (e.target === e.currentTarget && step !== 'sending') cancelMark() }}>
          <div className="student-cam">
            <p className="student-cam__hint">
              {marking.esVirtual
                ? 'Clase virtual: mira a la cámara (no se valida tu ubicación).'
                : `Debes estar dentro de la sede ${marking.sede?.nombre ? `"${marking.sede.nombre}"` : ''}.`}
            </p>
            {step === 'sending' ? (
              <p style={{ textAlign: 'center', padding: '1rem' }}>Verificando tu rostro…</p>
            ) : (
              <FaceScan
                key={retryKey}
                title={`Marcar asistencia · ${marking.subjectNombre}`}
                subtitle="Mira a la cámara con expresión neutra. La foto se tomará automáticamente."
                captureLabel="Capturar y marcar"
                onCapture={(dataUrl) => void handleCapture(dataUrl)}
                onCancel={cancelMark}
              />
            )}
            {error && <p className="student-cam__error">{error}</p>}
          </div>
        </div>
      )}
    </div>
  )
}
