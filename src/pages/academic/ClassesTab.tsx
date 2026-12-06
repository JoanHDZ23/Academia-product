import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, CalendarX, ClipboardCheck, CloudUpload, Laptop, QrCode, Users } from 'lucide-react'
import { Button } from '../../components'
import { apiRequest, errorMessage, type ClassSessionResponse } from '../../lib/api'
import { pendingSessions, QUEUE_EVENT } from '../../lib/attendance-queue'
import { loadInstitutionSettings } from '../../lib/settings'
import AttendanceSheet from './AttendanceSheet'

// El QR (y su librería) solo se descarga cuando el docente lo abre.
const QrProjector = lazy(() => import('./QrProjector'))
import { MESES, fmtFechaLarga, type Notify } from './shared'
import { Skeleton, StateBlock, useOnline, type ViewState } from './ui'

const isoLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Sesiones con lista guardada en el teléfono sin enviar (se actualiza con la cola). */
export function usePendingSessions(userId: string): Set<string> {
  const [set, setSet] = useState<Set<string>>(() => pendingSessions(userId))
  useEffect(() => {
    const upd = () => setSet(pendingSessions(userId))
    window.addEventListener(QUEUE_EVENT, upd)
    window.addEventListener('storage', upd)
    return () => { window.removeEventListener(QUEUE_EVENT, upd); window.removeEventListener('storage', upd) }
  }, [userId])
  return set
}

// ── Pestaña: Clases — "Hoy" arriba, calendario, pase de lista (A1) ───────────
export default function ClassesTab({ token, notify, onChange, userId, companyId }: {
  token: string; notify: Notify; onChange: () => Promise<void>; userId: string; companyId: string
}) {
  const now = new Date()
  // Fecha local (no UTC) para que coincida con las celdas del calendario
  const hoyISO = isoLocal(now)
  const online = useOnline()
  const pending = usePendingSessions(userId)
  const [viewYear, setViewYear] = useState(now.getFullYear())
  const [viewMonth, setViewMonth] = useState(now.getMonth()) // 0-11
  const [selectedDate, setSelectedDate] = useState<string>(hoyISO)
  const [monthSessions, setMonthSessions] = useState<ClassSessionResponse[]>([])
  const [todaySessions, setTodaySessions] = useState<ClassSessionResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [sheet, setSheet] = useState<ClassSessionResponse | null>(null)
  const [qrSession, setQrSession] = useState<ClassSessionResponse | null>(null)
  // QR habilitado salvo que la institución lo desactive (A2).
  const [qrEnabled, setQrEnabled] = useState(true)
  useEffect(() => { void loadInstitutionSettings(token).then((st) => setQrEnabled(st.habilitarQrDinamico !== false)) }, [token])
  // En móvil el calendario mensual queda plegado por defecto.
  const [calOpen, setCalOpen] = useState(() => typeof window === 'undefined' || !window.matchMedia?.('(max-width: 640px)').matches)

  // Rango del mes visible (from/to en ISO)
  const monthRange = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1)
    const last = new Date(viewYear, viewMonth + 1, 0)
    return { from: isoLocal(first), to: isoLocal(last) }
  }, [viewYear, viewMonth])

  const loadMonth = useCallback(async () => {
    setLoading(true)
    try {
      const q = new URLSearchParams({ from: monthRange.from, to: monthRange.to })
      const [list, hoy] = await Promise.all([
        apiRequest<ClassSessionResponse[]>(`/academic/sessions?${q.toString()}`, { token }),
        apiRequest<ClassSessionResponse[]>(`/academic/sessions?from=${hoyISO}&to=${hoyISO}`, { token }),
      ])
      setMonthSessions(list)
      setTodaySessions(hoy.filter((s) => s.estado !== 'cancelada').sort((a, b) => a.horaInicio.localeCompare(b.horaInicio)))
      setLoadError(null)
    } catch (err) {
      setLoadError(errorMessage(err, 'Error cargando clases'))
    } finally {
      setLoading(false)
    }
  }, [token, monthRange, hoyISO])

  useEffect(() => { void loadMonth() }, [loadMonth])

  // Cuando la cola envía listas pendientes, se recarga el resumen del calendario.
  const [prevPending, setPrevPending] = useState(pending.size)
  useEffect(() => {
    if (pending.size < prevPending) void loadMonth()
    setPrevPending(pending.size)
  }, [pending.size, prevPending, loadMonth])

  // Sesiones agrupadas por fecha (YYYY-MM-DD)
  const sessionsByDate = useMemo(() => {
    const map = new Map<string, ClassSessionResponse[]>()
    for (const s of monthSessions) {
      if (!map.has(s.fecha)) map.set(s.fecha, [])
      map.get(s.fecha)!.push(s)
    }
    for (const arr of map.values()) arr.sort((a, b) => a.horaInicio.localeCompare(b.horaInicio))
    return map
  }, [monthSessions])

  // Celdas del calendario (incluye días en blanco al inicio)
  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay() // 0=dom
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
    const cells: Array<{ date: string; day: number } | null> = []
    for (let i = 0; i < firstDay; i++) cells.push(null)
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ date: `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`, day: d })
    }
    return cells
  }, [viewYear, viewMonth])

  const prevMonth = () => { const d = new Date(viewYear, viewMonth - 1, 1); setViewYear(d.getFullYear()); setViewMonth(d.getMonth()) }
  const nextMonth = () => { const d = new Date(viewYear, viewMonth + 1, 1); setViewYear(d.getFullYear()); setViewMonth(d.getMonth()) }

  const sessions = sessionsByDate.get(selectedDate) ?? []

  const toggleVirtual = async (s: ClassSessionResponse) => {
    try {
      const res = await apiRequest<{ esVirtual: boolean }>(`/academic/sessions/${s.id}/toggle-virtual`, { method: 'POST', token, body: { esVirtual: !s.esVirtual } })
      notify('success', res.esVirtual ? 'Clase marcada como VIRTUAL (sin validación de ubicación hoy).' : 'Clase vuelve a ser presencial (valida ubicación).')
      await loadMonth()
    } catch (err) {
      notify('error', errorMessage(err))
    }
  }

  // Cancelar solo hasta 30 min antes del inicio (hora en zona America/Bogota, -05:00).
  const puedeCancelar = (s: ClassSessionResponse): boolean => {
    if (!s.fecha || !s.horaInicio) return false
    const inicioMs = new Date(`${s.fecha}T${s.horaInicio.padStart(5, '0')}:00-05:00`).getTime()
    if (Number.isNaN(inicioMs)) return false
    return Date.now() <= inicioMs - 30 * 60_000
  }

  const changeStatus = async (s: ClassSessionResponse, estado: 'programada' | 'finalizada' | 'cancelada') => {
    const labels = { programada: 'reabrir', finalizada: 'finalizar', cancelada: 'cancelar' } as const
    if (estado !== 'programada' && !window.confirm(`¿Seguro que deseas ${labels[estado]} esta clase?${estado === 'finalizada' ? ' Los alumnos sin ingreso quedarán como ausentes.' : ''}`)) return
    try {
      const res = await apiRequest<{ estado: string; ausentesMarcados?: number }>(`/academic/sessions/${s.id}/estado`, { method: 'POST', token, body: { estado } })
      const extra = res.ausentesMarcados ? ` (${res.ausentesMarcados} ausente(s) marcados)` : ''
      notify('success', `Clase ${res.estado}${extra}.`)
      await loadMonth()
    } catch (err) {
      notify('error', errorMessage(err))
    }
  }

  const resumenTxt = (s: ClassSessionResponse) => s.asistenciaResumen && s.asistenciaResumen.porcentajeConfirmado
    ? `${s.asistenciaResumen.presentes + s.asistenciaResumen.tardanzas}/${s.asistenciaResumen.totalEstudiantes} asistieron`
    : ''
  const pendingChip = (s: ClassSessionResponse) => pending.has(s.id)
    ? <span className="ac-chip ac-chip--pending" data-testid="chip-pending"><CloudUpload size={13} aria-hidden="true" />Pendiente de enviar</span>
    : null
  // TEXTO: estado de la clase como etiqueta legible.
  const ESTADO: Record<string, { label: string; cls: string }> = {
    programada: { label: 'Programada', cls: 'ac-chip--accent' },
    en_curso: { label: 'En curso', cls: 'ac-chip--ok' },
    finalizada: { label: 'Finalizada', cls: '' },
    cancelada: { label: 'Cancelada', cls: 'ac-chip--danger' },
  }
  const estadoChip = (s: ClassSessionResponse) => {
    const e = ESTADO[s.estado] ?? { label: s.estado, cls: '' }
    return <span className={`ac-chip ${e.cls}`}>{e.label}</span>
  }

  const viewState: ViewState = loading && monthSessions.length === 0 ? 'loading'
    : loadError && monthSessions.length === 0 ? (online ? 'error' : 'offline')
    : monthSessions.length === 0 && todaySessions.length === 0 ? 'empty' : 'ready'

  return (
    <section className="academic-card ac-view" data-state={viewState} aria-busy={viewState === 'loading'}>
      <div className="academic-card__head">
        <h3><ClipboardCheck size={20} aria-hidden="true" />Mis clases</h3>
      </div>

      {pending.size > 0 && (
        <div className="ac-banner ac-banner--pending" role="status">
          {/* TEXTO */}
          <CloudUpload className="ac-banner__icon" size={18} aria-hidden="true" />
          <span><strong>{pending.size === 1 ? '1 lista sin enviar.' : `${pending.size} listas sin enviar.`}</strong> Se envían solas al volver la conexión.</span>
          <Button size="sm" variant="secondary" className="ac-banner__action" disabled={!online}
            onClick={() => window.dispatchEvent(new CustomEvent('academia:queue-flush'))}>Reintentar</Button>
        </div>
      )}
      {!online && pending.size === 0 && (
        <div className="ac-banner ac-banner--offline" role="status"><strong>Sin conexión.</strong> Puedes pasar lista de las clases que ya abriste; se enviará al volver la red.</div>
      )}

      {viewState === 'loading' && <Skeleton rows={3} card />}
      {viewState === 'error' && (
        <StateBlock kind="error" title="No se pudieron cargar tus clases" text={loadError ?? undefined}
          action={<Button size="sm" variant="primary" onClick={() => void loadMonth()}>Reintentar</Button>} />
      )}
      {viewState === 'offline' && (
        <StateBlock kind="offline" title="Sin conexión" text="Abre las clases una vez con conexión para tenerlas disponibles sin internet."
          action={<Button size="sm" variant="primary" onClick={() => void loadMonth()}>Reintentar</Button>} />
      )}

      {/* Hoy (arriba del calendario) */}
      {viewState !== 'loading' && viewState !== 'error' && viewState !== 'offline' && (
        <div>
          <h4 className="ac-today-head">Hoy <small>{fmtFechaLarga(hoyISO)}</small> <span className="academic-count">{todaySessions.length}</span></h4>
          {todaySessions.length === 0 ? (
            <StateBlock icon={<CalendarX size={22} />} title="No tienes clases hoy" text="Revisa el calendario para ver las próximas. Las clases se crean desde Horarios." />
          ) : (
            <ul className="ac-list">
              {todaySessions.map((s) => (
                <li key={s.id} className="ac-session" data-testid="today-session">
                  <div className="ac-session__time" aria-label={`De ${s.horaInicio}${s.horaFin ? ` a ${s.horaFin}` : ''}`}>
                    <strong>{s.horaInicio}</strong>{s.horaFin && <span>{s.horaFin}</span>}
                  </div>
                  <div className="ac-session__main">
                    <span className="ac-session__title">{s.subjectNombre}</span>
                    <span className="ac-item__meta ac-item__meta--icon">
                      <Users size={14} aria-hidden="true" />{s.academicGroupNombre}
                      {s.esVirtual && <><Laptop size={14} aria-hidden="true" />Virtual</>}
                    </span>
                    <div className="ac-session__chips">
                      {estadoChip(s)}
                      {resumenTxt(s) && <span className="ac-chip ac-chip--ok">{resumenTxt(s)}</span>}
                      {pendingChip(s)}
                    </div>
                  </div>
                  <div className="ac-session__actions">
                    {qrEnabled && s.estado !== 'finalizada' && online && (
                      <Button variant="secondary" className="ac-btn" data-testid="open-qr" onClick={() => setQrSession(s)}><QrCode size={18} aria-hidden="true" />Mostrar QR</Button>
                    )}
                    <Button variant="primary" className="ac-btn" data-testid="open-attendance" onClick={() => setSheet(s)}><ClipboardCheck size={18} aria-hidden="true" />Pasar lista</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <details className="ac-fieldset ac-cal" open={calOpen} onToggle={(e) => setCalOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary><CalendarDays size={18} aria-hidden="true" />Calendario · {MESES[viewMonth]} {viewYear}</summary>
        <div className="academic-cal-nav">
          <button type="button" onClick={prevMonth} aria-label="Mes anterior">‹</button>
          <strong>{MESES[viewMonth]} {viewYear}</strong>
          <button type="button" onClick={nextMonth} aria-label="Mes siguiente">›</button>
        </div>
      {/* Calendario mensual */}
        <div className="academic-calendar">
          <div className="academic-cal-grid academic-cal-head">
            {['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map((d) => <div key={d} className="academic-cal-dow">{d}</div>)}
          </div>
          <div className="academic-cal-grid">
            {calendarCells.map((cell, i) => {
              if (!cell) return <div key={`e${i}`} className="academic-cal-cell academic-cal-cell--empty" />
              const daySessions = sessionsByDate.get(cell.date) ?? []
              const isToday = cell.date === hoyISO
              const isSelected = cell.date === selectedDate
              return (
                <button
                  key={cell.date}
                  type="button"
                  className={`academic-cal-cell${daySessions.length ? ' has-class' : ''}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                  onClick={() => setSelectedDate(cell.date)}
                >
                  <span className="academic-cal-day">{cell.day}</span>
                  {daySessions.length > 0 && (
                    <span className="academic-cal-tags">
                      {daySessions.slice(0, 2).map((s) => (
                        <span key={s.id} className="academic-cal-tag" title={`${s.horaInicio} · ${s.subjectNombre} · ${s.academicGroupNombre}`}>
                          {s.horaInicio} {s.subjectNombre}
                        </span>
                      ))}
                      {daySessions.length > 2 && <span className="academic-cal-more">+{daySessions.length - 2}</span>}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>


        {/* Detalle del día seleccionado */}
        <div className="academic-day-detail">
          <h4>Clases del {fmtFechaLarga(selectedDate)} <span className="academic-count">{sessions.length}</span></h4>
          {sessions.length === 0 ? (
            <p className="academic-empty">No hay clases este día.</p>
          ) : (
            <ul className="academic-list">
              {sessions.map((s) => (
                <li key={s.id} className="academic-list__item">
                  <div className="academic-list__info">
                    <strong>{s.horaInicio}{s.horaFin ? `–${s.horaFin}` : ''} · {s.subjectNombre}</strong>
                    <small>
                      {s.academicGroupNombre}
                      {s.esVirtual && <span className="academic-badge academic-badge--virtual"> Virtual</span>}
                      {resumenTxt(s) ? ` · ${resumenTxt(s)}` : ''}
                      {' · '}<span className={`academic-badge academic-badge--${s.estado}`}>{s.estado}</span>
                    </small>
                    {pendingChip(s)}
                  </div>
                  <div className="academic-list__actions">
                    {s.estado === 'programada' || s.estado === 'en_curso' ? (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => toggleVirtual(s)}>{s.esVirtual ? 'Pasar a presencial' : 'Marcar virtual'}</Button>
                        <Button size="sm" variant="primary" onClick={() => setSheet(s)}>Pasar lista</Button>
                        <Button size="sm" variant="ghost" onClick={() => changeStatus(s, 'finalizada')}>Finalizar</Button>
                        {puedeCancelar(s) && (
                          <Button size="sm" variant="ghost" onClick={() => changeStatus(s, 'cancelada')}>Cancelar clase</Button>
                        )}
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setSheet(s)}>Ver / corregir lista</Button>
                        <Button size="sm" variant="ghost" onClick={() => changeStatus(s, 'programada')}>Reabrir</Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {qrSession && (
        <Suspense fallback={<div className="ac-qr" data-state="loading" role="status"><p className="ac-qr__meta">Cargando el QR…</p></div>}>
          <QrProjector token={token} session={qrSession}
            onClose={() => { const s = qrSession; setQrSession(null); void loadMonth(); setSheet(s) }} />
        </Suspense>
      )}

      {sheet && (
        <AttendanceSheet
          token={token} session={sheet} userId={userId} companyId={companyId} notify={notify}
          onClose={() => setSheet(null)}
          onSaved={async () => { await loadMonth(); await onChange() }}
        />
      )}
    </section>
  )
}
