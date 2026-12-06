import { useCallback, useEffect, useState } from 'react'
import { Button } from '../../components'
import { apiRequest, type StudentPercentResponse } from '../../lib/api'
import { fmtPct, isoLocal, rangoUltimosDias } from '../../lib/seguimiento'
import { MissingEndpoint, stateFromError, type ListState } from '../academic/seguimiento-shared'
import { Skeleton, StateBlock } from '../academic/ui'

/** "Mi asistencia": porcentaje de los últimos 30 días y por asignatura (A4). */
export default function MyAttendanceCard({ token, userId }: { token: string; userId: string }) {
  const [state, setState] = useState<ListState<StudentPercentResponse | null>>({ status: 'loading', data: null })
  const [abierto, setAbierto] = useState(false)

  const load = useCallback(async () => {
    setState((p) => ({ status: 'loading', data: p.data }))
    try {
      const { from, to } = rangoUltimosDias(isoLocal(), 30)
      const data = await apiRequest<StudentPercentResponse>(`/academic-attendance/student/${userId}/porcentaje-asistencia?from=${from}&to=${to}`, { token })
      // Backends viejos devolvían 0 % con 1 sesión cuando no había registros.
      const vacio = !data.totalSesiones || (data.porcentajeAsistencia === 0 && data.presentes + data.tardanzas + data.ausentes + data.justificados === 0)
      setState({ status: vacio ? 'empty' : 'ready', data })
    } catch (err) { setState((p) => stateFromError(err, p.data, 'No se pudo cargar tu asistencia.')) }
  }, [token, userId])

  useEffect(() => { void load() }, [load])
  const d = state.data

  return (
    <section className="ac-card" data-testid="my-attendance" data-state={state.status === 'missing' ? 'error' : state.status}>
      <div className="ac-card__head">
        <h3 className="ac-card__title">Mi asistencia</h3>
        <small className="ac-item__meta">Últimos 30 días</small>
      </div>
      {state.status === 'loading' && !d && <Skeleton rows={2} />}
      {state.status === 'missing' && <MissingEndpoint />}
      {(state.status === 'error' || state.status === 'offline') && (
        <StateBlock kind={state.status} title="No se pudo cargar tu asistencia" text={state.error}
          action={<Button size="sm" variant="secondary" onClick={() => void load()}>Reintentar</Button>} />
      )}
      {state.status === 'empty' && <p className="ac-item__meta" style={{ margin: 0 }}>Aún no hay registros.</p>}
      {state.status === 'ready' && d && (
        <>
          <div className="ac-percent">
            <span className="ac-percent__value">{fmtPct(d.porcentajeAsistencia)}</span>
            <span className="ac-item__meta">de asistencia en {d.totalSesiones} clase(s)</span>
          </div>
          <p className="ac-breakdown" style={{ margin: 0 }}>
            <span>Presente: {d.presentes}</span><span>Tarde: {d.tardanzas}</span>
            <span>Justificado: {d.justificados}</span><span>Ausente: {d.ausentes}</span>
          </p>
          {d.porMateria.length > 0 && (
            <>
              <button type="button" className="ac-link-btn" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
                {abierto ? 'Ocultar por asignatura' : 'Ver por asignatura'}
              </button>
              {abierto && (
                <ul className="ac-list">
                  {d.porMateria.map((m) => (
                    <li key={m.subjectId} className="ac-item">
                      <div className="ac-item__main"><span className="ac-item__title">{m.subjectNombre ?? 'Asignatura'}</span><span className="ac-item__meta">{m.total} clase(s)</span></div>
                      <strong>{fmtPct(m.porcentajeAsistencia)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
