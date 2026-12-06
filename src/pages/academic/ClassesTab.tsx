import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Modal } from '../../components'
import { apiRequest, type ClassSessionResponse, type SessionDetailResponse } from '../../lib/api'
import { MESES, fmtFechaLarga } from './shared'

// ── Pestaña: Mis clases (docente) — calendario + confirmar asistencia ─────────

export default function ClassesTab({ token, notify, onChange }: {
  token: string; notify: (k: 'success' | 'error', m: string) => void; onChange: () => Promise<void>
}) {
  const now = new Date()
  // Fecha local (no UTC) para que coincida con las celdas del calendario
  const hoyISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const [viewYear, setViewYear] = useState(now.getFullYear())
  const [viewMonth, setViewMonth] = useState(now.getMonth()) // 0-11
  const [selectedDate, setSelectedDate] = useState<string>(hoyISO)
  const [monthSessions, setMonthSessions] = useState<ClassSessionResponse[]>([])
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState<SessionDetailResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [marks, setMarks] = useState<Record<string, 'presente' | 'ausente' | 'tardanza'>>({})

  // Rango del mes visible (from/to en ISO)
  const monthRange = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1)
    const last = new Date(viewYear, viewMonth + 1, 0)
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { from: iso(first), to: iso(last) }
  }, [viewYear, viewMonth])

  const loadMonth = useCallback(async () => {
    setLoading(true)
    try {
      const q = new URLSearchParams({ from: monthRange.from, to: monthRange.to })
      const list = await apiRequest<ClassSessionResponse[]>(`/academic/sessions?${q.toString()}`, { token })
      setMonthSessions(list)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Error cargando clases')
    } finally {
      setLoading(false)
    }
  }, [token, monthRange, notify])

  useEffect(() => { void loadMonth() }, [loadMonth])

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
  const loadSessions = loadMonth  // reutiliza para recargar tras confirmar

  const openDetail = async (s: ClassSessionResponse) => {
    try {
      const d = await apiRequest<SessionDetailResponse>(`/academic/sessions/${s.id}`, { token })
      setDetail(d)
      // Inicializa marcas con lo que ya tienen (ingreso biométrico = presente por defecto)
      const initial: Record<string, 'presente' | 'ausente' | 'tardanza'> = {}
      for (const e of d.estudiantes) {
        const est = e.asistencia?.estado
        initial[e.userId] = est === 'tardanza' ? 'tardanza' : (e.asistencia?.horaIngreso || est === 'presente' ? 'presente' : 'ausente')
      }
      setMarks(initial)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Error')
    }
  }

  const toggleVirtual = async (s: ClassSessionResponse) => {
    try {
      const res = await apiRequest<{ esVirtual: boolean }>(`/academic/sessions/${s.id}/toggle-virtual`, { method: 'POST', token, body: { esVirtual: !s.esVirtual } })
      notify('success', res.esVirtual ? 'Clase marcada como VIRTUAL (sin validación de ubicación hoy).' : 'Clase vuelve a ser presencial (valida ubicación).')
      await loadMonth()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Error')
    }
  }

  const generateQr = async (s: ClassSessionResponse) => {
    try {
      await apiRequest(`/academic/sessions/${s.id}/generate-qr`, { method: 'POST', token, body: { expiracionMin: 30 } })
      notify('success', 'QR de la clase generado (válido 30 min).')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Error')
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
      notify('error', err instanceof Error ? err.message : 'Error')
    }
  }

  const confirmAsistencia = async () => {
    if (!detail) return
    setBusy(true)
    try {
      const confirmaciones = detail.estudiantes.map((e) => ({
        estudianteUserId: e.userId,
        estado: marks[e.userId] ?? 'ausente',
      }))
      await apiRequest('/academic-attendance/docente/confirmar-estudiantes', {
        method: 'POST', token,
        body: { sessionId: detail.id, confirmaciones },
      })
      notify('success', 'Asistencia confirmada.')
      setDetail(null)
      await loadSessions()
      await onChange()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="academic-card">
      <div className="academic-card__head">
        <h3>🧑‍🏫 Mis clases</h3>
        <div className="academic-cal-nav">
          <button type="button" onClick={prevMonth} aria-label="Mes anterior">‹</button>
          <strong>{MESES[viewMonth]} {viewYear}</strong>
          <button type="button" onClick={nextMonth} aria-label="Mes siguiente">›</button>
        </div>
      </div>

      {loading && <p className="academic-empty">Cargando calendario...</p>}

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
                    🏫 {s.academicGroupNombre}
                    {s.esVirtual && <span className="academic-badge academic-badge--virtual"> 💻 Virtual</span>}
                    {s.asistenciaResumen ? ` · ✅ ${s.asistenciaResumen.presentes}/${s.asistenciaResumen.totalEstudiantes}` : ''}
                    {' · '}<span className={`academic-badge academic-badge--${s.estado}`}>{s.estado}</span>
                  </small>
                </div>
                <div className="academic-list__actions">
                  {s.estado === 'programada' || s.estado === 'en_curso' ? (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => toggleVirtual(s)}>{s.esVirtual ? '🏫 Presencial' : '💻 Virtual'}</Button>
                      <Button size="sm" variant="ghost" onClick={() => generateQr(s)}>QR</Button>
                      <Button size="sm" variant="primary" onClick={() => openDetail(s)}>Asistencia</Button>
                      <Button size="sm" variant="ghost" onClick={() => changeStatus(s, 'finalizada')}>✅ Finalizar</Button>
                      {puedeCancelar(s) && (
                        <Button size="sm" variant="ghost" onClick={() => changeStatus(s, 'cancelada')}>🚫 Cancelar</Button>
                      )}
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => openDetail(s)}>Ver asistencia</Button>
                      <Button size="sm" variant="ghost" onClick={() => changeStatus(s, 'programada')}>↩️ Reabrir</Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Modal de asistencia */}
      <Modal open={detail !== null} title={detail ? `Asistencia — ${detail.subjectNombre} (${detail.fecha})` : 'Asistencia'} onClose={() => setDetail(null)}>
        {detail && (
          <div className="academic-attendance">
            <p className="academic-hint">
              Alumnos del grupo: {detail.estudiantes.length}. Los que marcaron ingreso biométrico aparecen con ✅ y hora.
            </p>
            <div className="academic-att-list">
              {detail.estudiantes.length === 0 && <p className="academic-empty">El grupo no tiene alumnos.</p>}
              {detail.estudiantes.map((e) => {
                const marcoIngreso = Boolean(e.asistencia?.horaIngreso)
                return (
                  <div key={e.userId} className="academic-att-row">
                    <div className="academic-att-info">
                      <strong>{e.nombreCompleto}</strong>
                      <small>
                        {marcoIngreso
                          ? `✅ Ingreso ${new Date(e.asistencia!.horaIngreso!).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })} (${e.asistencia?.metodo ?? 'biométrico'})`
                          : '— sin ingreso registrado'}
                      </small>
                    </div>
                    <div className="academic-att-marks">
                      {(['presente', 'tardanza', 'ausente'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`academic-mark academic-mark--${m} ${marks[e.userId] === m ? 'is-on' : ''}`}
                          onClick={() => setMarks((prev) => ({ ...prev, [e.userId]: m }))}
                        >
                          {m === 'presente' ? 'P' : m === 'tardanza' ? 'T' : 'A'}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="academic-actions-end">
              <Button variant="ghost" onClick={() => setDetail(null)}>Cancelar</Button>
              <Button variant="primary" disabled={busy || detail.estudiantes.length === 0} onClick={confirmAsistencia}>
                {busy ? 'Guardando...' : 'Confirmar asistencia'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  )
}
