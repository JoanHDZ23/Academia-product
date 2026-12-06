import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, BellRing, ChartPie, CircleCheck, FileText, ScanFace, type LucideIcon } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '../../components'
import {
  apiRequest, errorMessage,
  type AcademicGroupResponse, type AttendanceAlert, type Justificacion, type PendingCheckinsResponse,
} from '../../lib/api'
import { TIPO_EXCUSA } from '../../lib/seguimiento'
import { institutionName, textoAlerta } from '../../lib/whatsapp'
import SeguimientoAsistencia from './SeguimientoAsistencia'
import { MissingEndpoint, stateFromError, type ListState } from './seguimiento-shared'
import { fmtFechaLarga, type Notify } from './shared'
import { OfflineBanner, Sheet, Skeleton, StateBlock, useOnline, WhatsAppLink } from './ui'

type Seccion = 'alertas' | 'excusas' | 'asistencia' | 'ingresos'
// TEXTO: "Por validar" = ingresos con rostro que el sistema no pudo comprobar.
const SECCIONES: Array<{ id: Seccion; label: string; icon: LucideIcon }> = [
  { id: 'alertas', label: 'Alertas', icon: BellRing },
  { id: 'excusas', label: 'Excusas', icon: FileText },
  { id: 'asistencia', label: 'Asistencia', icon: ChartPie },
  { id: 'ingresos', label: 'Por validar', icon: ScanFace },
]

const hora = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) : '')

// ── Pestaña: Seguimiento (A4) ────────────────────────────────────────────────
export default function SeguimientoTab({ token, role, groups, notify }: {
  token: string; role: string; groups: AcademicGroupResponse[]; notify: Notify
}) {
  const [params, setParams] = useSearchParams()
  const raw = params.get('s') as Seccion | null
  const seccion: Seccion = raw && SECCIONES.some((x) => x.id === raw) ? raw : 'alertas'
  const setSeccion = (s: Seccion) => {
    const next = new URLSearchParams(params)
    next.set('s', s)
    setParams(next, { replace: true })
  }
  const online = useOnline()
  // En móvil el control segmentado se desplaza: la sección activa queda a la vista.
  const segRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    segRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [seccion])
  const esCoordinacion = role === 'admin' || role === 'supervisor'

  const [alertas, setAlertas] = useState<ListState<AttendanceAlert[]>>({ status: 'loading', data: [] })
  const [excusas, setExcusas] = useState<ListState<Justificacion[]>>({ status: 'loading', data: [] })
  const [ingresos, setIngresos] = useState<ListState<PendingCheckinsResponse['sesiones']>>({ status: 'loading', data: [] })
  const [verTodasExcusas, setVerTodasExcusas] = useState(false)

  const loadAlertas = useCallback(async () => {
    try {
      const data = await apiRequest<AttendanceAlert[]>('/academic-attendance/alertas?resuelta=false', { token })
      // Backends viejos ignoran el filtro: se aplica también aquí.
      const abiertas = data.filter((a) => !a.resuelta)
      setAlertas({ status: abiertas.length ? 'ready' : 'empty', data: abiertas })
    } catch (err) { setAlertas((prev) => stateFromError(err, prev.data, 'No se pudieron cargar las alertas.')) }
  }, [token])

  const loadExcusas = useCallback(async () => {
    try {
      const q = verTodasExcusas ? '' : '?estado=pendiente'
      const data = await apiRequest<Justificacion[]>(`/academic-attendance/justificaciones${q}`, { token })
      setExcusas({ status: data.length ? 'ready' : 'empty', data })
    } catch (err) { setExcusas((prev) => stateFromError(err, prev.data, 'No se pudieron cargar las excusas.')) }
  }, [token, verTodasExcusas])

  const loadIngresos = useCallback(async () => {
    try {
      const res = await apiRequest<PendingCheckinsResponse>('/academic-attendance/ingresos-pendientes', { token })
      const data = res.sesiones ?? []
      setIngresos({ status: data.length ? 'ready' : 'empty', data })
    } catch (err) { setIngresos((prev) => stateFromError(err, prev.data, 'No se pudieron cargar los ingresos.')) }
  }, [token])

  useEffect(() => { void loadAlertas(); void loadIngresos() }, [loadAlertas, loadIngresos])
  useEffect(() => { void loadExcusas() }, [loadExcusas])

  const pendientesExcusas = excusas.data.filter((j) => j.estado === 'pendiente').length
  const pendientesIngresos = ingresos.data.reduce((n, s) => n + s.registros.length, 0)
  const contador: Record<Seccion, number | null> = {
    alertas: alertas.status === 'ready' ? alertas.data.length : null,
    excusas: excusas.status === 'ready' ? pendientesExcusas : null,
    asistencia: null,
    ingresos: ingresos.status === 'ready' ? pendientesIngresos : null,
  }

  return (
    <section className="academic-card ac-view" data-testid="seguimiento">
      <div className="academic-card__head">
        <h3><Activity size={20} aria-hidden="true" />Seguimiento</h3>
      </div>
      {!online && <OfflineBanner>Las acciones quedan deshabilitadas hasta que vuelva la red.</OfflineBanner>}

      <div ref={segRef} className="ac-seg ac-seg--grid" role="tablist" aria-label="Secciones de seguimiento">
        {SECCIONES.map((x) => {
          const Ico = x.icon
          const n = contador[x.id]
          return (
            <button key={x.id} type="button" role="tab" className="ac-seg__btn" aria-selected={seccion === x.id}
              data-testid={`seg-${x.id}`} onClick={() => setSeccion(x.id)}>
              <Ico size={17} aria-hidden="true" /><span className="ac-seg__label">{x.label}</span>
              {n ? <span className={`ac-count${x.id === 'alertas' ? ' ac-count--danger' : x.id === 'excusas' ? ' ac-count--accent' : ''}`}>{n}<span className="ac-sr"> pendientes</span></span> : null}
            </button>
          )
        })}
      </div>

      {seccion === 'alertas' && (
        <AlertasSection state={alertas} token={token} online={online} esCoordinacion={esCoordinacion}
          notify={notify} reload={loadAlertas} onEditPeople={esCoordinacion ? () => setParams({ tab: 'personas' }) : undefined} />
      )}
      {seccion === 'excusas' && (
        <ExcusasSection state={excusas} token={token} online={online} role={role} notify={notify} reload={loadExcusas}
          verTodas={verTodasExcusas} setVerTodas={setVerTodasExcusas} />
      )}
      {seccion === 'asistencia' && <SeguimientoAsistencia token={token} groups={groups} online={online} />}
      {seccion === 'ingresos' && (
        <IngresosSection state={ingresos} token={token} online={online} notify={notify} reload={loadIngresos} />
      )}
    </section>
  )
}

// ── Alertas ──────────────────────────────────────────────────────────────────
function AlertasSection({ state, token, online, esCoordinacion, notify, reload, onEditPeople }: {
  state: ListState<AttendanceAlert[]>; token: string; online: boolean; esCoordinacion: boolean
  notify: Notify; reload: () => Promise<void>; onEditPeople?: () => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const patch = async (a: AttendanceAlert, body: { leida?: boolean; resuelta?: boolean }, ok: string) => {
    setBusy(a.id)
    try {
      await apiRequest(`/academic-attendance/alertas/${a.id}`, { method: 'PATCH', token, body })
      notify('success', ok)
      await reload()
    } catch (err) { notify('error', errorMessage(err)) } finally { setBusy(null) }
  }
  const inst = institutionName()

  return (
    <div data-state={state.status} data-testid="seg-panel-alertas">
      {state.status === 'loading' && <Skeleton rows={3} card />}
      {state.status === 'missing' && <MissingEndpoint />}
      {(state.status === 'error' || state.status === 'offline') && state.data.length === 0 && (
        <StateBlock kind={state.status} title="No se pudieron cargar las alertas" text={state.error}
          action={<Button size="sm" variant="primary" onClick={() => void reload()}>Reintentar</Button>} />
      )}
      {state.status === 'empty' && <StateBlock icon={<CircleCheck size={22} />} title="Sin alertas abiertas" text="Aquí aparecen los alumnos con faltas seguidas. Todo en orden por ahora." />}
      {state.data.length > 0 && (
        <ul className="ac-list">
          {state.data.map((a) => {
            const faltas = a.detalles?.faltasConsecutivas
            const esAlumno = a.usuarioAfectadoRole === 'estudiante'
            return (
              <li key={a.id} className={`ac-item ac-item--${a.nivel}`} data-testid="alert-row">
                <div className="ac-item__main">
                  <div className="ac-item__headline">
                    <span className="ac-item__title">{a.usuarioAfectadoNombre}</span>
                    {a.nivel === 'critical' && <span className="ac-chip ac-chip--danger">Urgente</span>}
                    {!a.leida && <span className="ac-chip ac-chip--pending">Nueva</span>}
                  </div>
                  <span className="ac-item__text">{a.mensaje}</span>
                  <span className="ac-item__meta">
                    {[a.subjectNombre, faltas ? `${faltas} faltas seguidas` : null, a.detalles?.ultimaFecha ? `última: ${fmtFechaLarga(String(a.detalles.ultimaFecha))}` : null].filter(Boolean).join(' · ')}
                  </span>
                  {esAlumno && a.acudiente?.nombre && <span className="ac-item__meta">Acudiente: {a.acudiente.nombre}{a.acudiente.parentesco ? ` (${a.acudiente.parentesco})` : ''}</span>}
                </div>
                <div className="ac-item__actions ac-item__actions--stack">
                  {esAlumno && (
                    <WhatsAppLink phone={a.acudiente?.telefono} onEdit={onEditPeople}
                      text={textoAlerta({ acudiente: a.acudiente?.nombre, institucion: inst, alumno: a.usuarioAfectadoNombre, faltas })} />
                  )}
                  {!a.leida && (
                    <Button size="sm" variant="secondary" disabled={!online || busy === a.id} onClick={() => void patch(a, { leida: true }, 'Alerta marcada como atendida.')}>
                      Marcar atendida
                    </Button>
                  )}
                  {esCoordinacion && (
                    <Button size="sm" variant="secondary" disabled={!online || busy === a.id} onClick={() => void patch(a, { resuelta: true, leida: true }, 'Alerta resuelta.')}>
                      Resolver
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// ── Excusas ──────────────────────────────────────────────────────────────────
function ExcusasSection({ state, token, online, role, notify, reload, verTodas, setVerTodas }: {
  state: ListState<Justificacion[]>; token: string; online: boolean; role: string; notify: Notify
  reload: () => Promise<void>; verTodas: boolean; setVerTodas: (v: boolean) => void
}) {
  const [revisando, setRevisando] = useState<{ j: Justificacion; estado: 'aprobada' | 'rechazada' } | null>(null)
  // Backends viejos no mandan puedoRevisar: solo la coordinación podía revisar.
  const puede = (j: Justificacion) => j.estado === 'pendiente' && (j.puedoRevisar ?? (role === 'admin' || role === 'supervisor'))

  return (
    <div data-state={state.status} data-testid="seg-panel-excusas">
      <div className="ac-toolbar ac-toolbar--spaced">
        <label className="ac-check ac-check--bare"><input type="checkbox" checked={verTodas} onChange={(e) => setVerTodas(e.target.checked)} /> Ver también las revisadas</label>
      </div>
      {state.status === 'loading' && <Skeleton rows={3} card />}
      {state.status === 'missing' && <MissingEndpoint />}
      {(state.status === 'error' || state.status === 'offline') && state.data.length === 0 && (
        <StateBlock kind={state.status} title="No se pudieron cargar las excusas" text={state.error}
          action={<Button size="sm" variant="primary" onClick={() => void reload()}>Reintentar</Button>} />
      )}
      {state.status === 'empty' && <StateBlock icon={<FileText size={22} />} title={verTodas ? 'No hay excusas' : 'No hay excusas por revisar'} text="Los alumnos envían sus excusas desde su inicio." />}
      {state.data.length > 0 && (
        <ul className="ac-list">
          {state.data.map((j) => (
            <li key={j.id} className={`ac-item${j.estado === 'pendiente' ? ' ac-item--info' : ''}`} data-testid="excuse-row">
              <div className="ac-item__main">
                <div className="ac-item__headline">
                  <span className="ac-item__title">{j.solicitanteNombre}</span>
                  <span className="ac-chip">{TIPO_EXCUSA[j.tipo] ?? j.tipo}</span>
                  {j.estado !== 'pendiente' && <span className={`ac-chip ${j.estado === 'aprobada' ? 'ac-chip--ok' : 'ac-chip--danger'}`}>{j.estado === 'aprobada' ? 'Aprobada' : 'Rechazada'}</span>}
                </div>
                <span className="ac-item__meta">{j.fechasAfectadas.map((f) => fmtFechaLarga(f)).join(' · ')}</span>
                <span className="ac-item__text" style={{ whiteSpace: 'pre-wrap' }}>{j.motivo}</span>
                {j.documentoUrl && <a className="ac-linkbtn" href={j.documentoUrl} target="_blank" rel="noreferrer noopener"><FileText size={15} aria-hidden="true" style={{ marginRight: '.3rem' }} />Ver soporte</a>}
                {j.respuesta && <span className="ac-item__meta">Respuesta: {j.respuesta}{j.revisadoPorNombre ? ` — ${j.revisadoPorNombre}` : ''}</span>}
              </div>
              {puede(j) && (
                <div className="ac-item__actions ac-item__actions--stack">
                  <Button size="sm" variant="primary" disabled={!online} data-testid="excuse-approve" onClick={() => setRevisando({ j, estado: 'aprobada' })}>Aprobar</Button>
                  <Button size="sm" variant="secondary" disabled={!online} onClick={() => setRevisando({ j, estado: 'rechazada' })}>Rechazar</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {revisando && (
        <RevisarExcusa token={token} j={revisando.j} estado={revisando.estado} notify={notify}
          onClose={() => setRevisando(null)} onDone={async () => { setRevisando(null); await reload() }} />
      )}
    </div>
  )
}

function RevisarExcusa({ token, j, estado, notify, onClose, onDone }: {
  token: string; j: Justificacion; estado: 'aprobada' | 'rechazada'; notify: Notify; onClose: () => void; onDone: () => Promise<void>
}) {
  const [respuesta, setRespuesta] = useState('')
  const [aplicar, setAplicar] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const aprobar = estado === 'aprobada'

  const enviar = async () => {
    if (!aprobar && respuesta.trim().length < 3) { setError('Escribe el motivo del rechazo para el alumno.'); return }
    setSaving(true); setError(null)
    try {
      await apiRequest(`/academic-attendance/justificaciones/${j.id}/revisar`, {
        method: 'PATCH', token,
        body: { estado, respuesta: respuesta.trim() || undefined, ...(aprobar ? { aplicarAsistencias: aplicar } : {}) },
      })
      notify('success', aprobar ? 'Excusa aprobada.' : 'Excusa rechazada.')
      await onDone()
    } catch (err) { setError(errorMessage(err)) } finally { setSaving(false) }
  }

  return (
    <Sheet open title={aprobar ? 'Aprobar excusa' : 'Rechazar excusa'} subtitle={`${j.solicitanteNombre} · ${j.fechasAfectadas.map((f) => fmtFechaLarga(f)).join(', ')}`}
      onClose={onClose} testId="excuse-review" labelledBy="excuse-review-title"
      footer={<>
        {error && <p className="ac-form__error ac-sheet__foot-error" role="alert">{error}</p>}
        <Button variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button>
        <Button variant="primary" onClick={() => void enviar()} disabled={saving} data-testid="excuse-review-save">{saving ? 'Guardando…' : aprobar ? 'Aprobar' : 'Rechazar'}</Button>
      </>}>
      <div className="ac-form">
        {aprobar && (
          <label className="ac-check ac-field--full">
            <input type="checkbox" checked={aplicar} onChange={(e) => setAplicar(e.target.checked)} /> Cambiar a “justificado” las faltas de esas clases
          </label>
        )}
        <label className="ac-field ac-field--full">
          <span>{aprobar ? 'Mensaje para el alumno (opcional)' : 'Motivo del rechazo'}</span>
          <textarea rows={3} maxLength={1000} value={respuesta} onChange={(e) => setRespuesta(e.target.value)} />
        </label>
      </div>
    </Sheet>
  )
}

// ── Ingresos por validar ─────────────────────────────────────────────────────
function IngresosSection({ state, token, online, notify, reload }: {
  state: ListState<PendingCheckinsResponse['sesiones']>; token: string; online: boolean; notify: Notify; reload: () => Promise<void>
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const todos = async (sessionId: string) => {
    setBusy(sessionId)
    try {
      const res = await apiRequest<{ actualizadas: number }>('/academic-attendance/validar-ingresos-masivo', { method: 'POST', token, body: { sessionId, accion: 'validar_todos' } })
      notify('success', `${res.actualizadas} ingreso(s) validados.`)
      await reload()
    } catch (err) { notify('error', errorMessage(err)) } finally { setBusy(null) }
  }
  const uno = async (attendanceId: string, validacionIngreso: 'validado' | 'rechazado') => {
    setBusy(attendanceId)
    try {
      await apiRequest(`/academic-attendance/student/${attendanceId}/validar-ingreso`, { method: 'PATCH', token, body: { validacionIngreso } })
      notify('success', validacionIngreso === 'validado' ? 'Ingreso validado.' : 'Ingreso rechazado.')
      await reload()
    } catch (err) { notify('error', errorMessage(err)) } finally { setBusy(null) }
  }

  return (
    <div data-state={state.status} data-testid="seg-panel-ingresos">
      {/* TEXTO */}
      <p className="ac-note" style={{ marginTop: '.75rem' }}>Ingresos con rostro que el sistema no pudo comprobar. Confirma que el alumno estuvo en clase.</p>
      {state.status === 'loading' && <Skeleton rows={3} card />}
      {state.status === 'missing' && <MissingEndpoint />}
      {(state.status === 'error' || state.status === 'offline') && state.data.length === 0 && (
        <StateBlock kind={state.status} title="No se pudieron cargar los ingresos" text={state.error}
          action={<Button size="sm" variant="primary" onClick={() => void reload()}>Reintentar</Button>} />
      )}
      {state.status === 'empty' && <StateBlock icon={<CircleCheck size={22} />} title="Nada por validar" text="No hay ingresos pendientes en los últimos 30 días." />}
      {state.data.map((s) => (
        <div key={s.sessionId} className="ac-card ac-checkin" data-testid="checkin-session">
          <div className="ac-card__head">
            <div>
              <h4 className="ac-card__title">{s.subjectNombre ?? 'Clase'} · {s.academicGroupNombre}</h4>
              <span className="ac-item__meta">{fmtFechaLarga(s.fecha)} · {s.horaInicio}</span>
            </div>
            <Button size="sm" variant="primary" disabled={!online || busy === s.sessionId} onClick={() => void todos(s.sessionId)}>Validar todos ({s.registros.length})</Button>
          </div>
          <ul className="ac-list">
            {s.registros.map((r) => (
              <li key={r.attendanceId} className="ac-item" data-testid="checkin-row">
                <div className="ac-item__main">
                  <span className="ac-item__title">{r.estudianteNombre}</span>
                  <span className="ac-item__meta">{r.metodo === 'biometrico_facial' ? 'Rostro' : r.metodo === 'qr' ? 'QR' : (r.metodo ?? '')} · {hora(r.horaIngreso)}</span>
                </div>
                <div className="ac-item__actions">
                  <Button size="sm" variant="secondary" disabled={!online || busy === r.attendanceId} onClick={() => void uno(r.attendanceId, 'validado')}>Validar</Button>
                  <Button size="sm" variant="ghost" disabled={!online || busy === r.attendanceId} onClick={() => void uno(r.attendanceId, 'rechazado')}>Rechazar</Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
