import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '../../components'
import {
  apiRequest, type AcademicGroupResponse, type AttendanceSummaryResponse, type AttendanceSummaryStudent, type StudentPercentResponse,
} from '../../lib/api'
import { SEMAFORO_TEXTO, fmtPct, isoLocal, rangoUltimosDias } from '../../lib/seguimiento'
import { institutionName, textoAsistencia } from '../../lib/whatsapp'
import { MissingEndpoint, stateFromError, type ListState } from './seguimiento-shared'
import { Sheet, Skeleton, StateBlock, WhatsAppLink } from './ui'

const RANGOS = [7, 30, 90] as const

/** Seguimiento ▸ Asistencia: % y semáforo por alumno (GET /academic-attendance/resumen). */
export default function SeguimientoAsistencia({ token, groups, online }: {
  token: string; groups: AcademicGroupResponse[]; online: boolean
}) {
  const [groupId, setGroupId] = useState('')
  const [dias, setDias] = useState<number>(30)
  const [q, setQ] = useState('')
  const [state, setState] = useState<ListState<AttendanceSummaryResponse | null>>({ status: 'loading', data: null })
  const [detalle, setDetalle] = useState<AttendanceSummaryStudent | null>(null)
  const rango = useMemo(() => rangoUltimosDias(isoLocal(), dias), [dias])

  const load = useCallback(async () => {
    setState((prev) => ({ status: 'loading', data: prev.data }))
    try {
      const p = new URLSearchParams({ from: rango.from, to: rango.to })
      if (groupId) p.set('academicGroupId', groupId)
      const data = await apiRequest<AttendanceSummaryResponse>(`/academic-attendance/resumen?${p.toString()}`, { token })
      setState({ status: data.estudiantes.length ? 'ready' : 'empty', data })
    } catch (err) { setState((prev) => stateFromError(err, prev.data, 'No se pudo cargar la asistencia.')) }
  }, [token, rango, groupId])

  useEffect(() => { void load() }, [load])

  const alumnos = state.data?.estudiantes ?? []
  const filtrados = q.trim()
    ? alumnos.filter((a) => `${a.nombreCompleto ?? ''} ${a.codigo ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))
    : alumnos
  const enRiesgo = alumnos.filter((a) => a.semaforo === 'riesgo' || a.semaforo === 'excedido').length

  return (
    <div data-state={state.status} data-testid="seg-panel-asistencia">
      <div className="ac-toolbar" style={{ margin: '.5rem 0' }}>
        <label className="ac-field">
          <span>Grupo</span>
          <select value={groupId} onChange={(e) => setGroupId(e.target.value)} data-testid="seg-group">
            <option value="">Todos los grupos</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.nombre}{g.subjectNombre ? ` · ${g.subjectNombre}` : ''}</option>)}
          </select>
        </label>
        <label className="ac-field">
          <span>Periodo</span>
          <select value={dias} onChange={(e) => setDias(Number(e.target.value))}>
            {RANGOS.map((d) => <option key={d} value={d}>Últimos {d} días</option>)}
          </select>
        </label>
        {alumnos.length > 12 && (
          <label className="ac-field">
            <span>Buscar</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o código" />
          </label>
        )}
      </div>

      {state.data && state.status !== 'missing' && (
        <p className="ac-item__meta" style={{ margin: '0 0 .5rem' }}>
          Límite de inasistencia: {state.data.maxInasistenciaPorcentaje}% · {enRiesgo} alumno(s) en riesgo o sobre el límite.
        </p>
      )}

      {state.status === 'loading' && !state.data && <Skeleton rows={5} />}
      {state.status === 'missing' && <MissingEndpoint />}
      {(state.status === 'error' || state.status === 'offline') && (
        <StateBlock kind={state.status} icon={state.status === 'offline' ? '📡' : '⚠️'} title="No se pudo cargar la asistencia" text={state.error}
          action={<Button size="sm" variant="primary" disabled={!online} onClick={() => void load()}>Reintentar</Button>} />
      )}
      {state.status === 'empty' && <StateBlock icon="👥" title="Sin alumnos en este grupo" text="Agrega alumnos al grupo para ver su asistencia." />}

      {filtrados.length > 0 && state.status !== 'error' && state.status !== 'missing' && (
        <ul className="ac-list" aria-busy={state.status === 'loading'}>
          {filtrados.map((a) => (
            <li key={a.userId} className="ac-item" data-testid="summary-row">
              <div className="ac-item__main">
                <span className="ac-item__title">{a.nombreCompleto ?? 'Alumno'}{a.codigo ? <small className="ac-item__meta"> · {a.codigo}</small> : null}</span>
                <span className="ac-item__meta">
                  {a.totalSesiones ? `${a.ausentes} falta(s) de ${a.totalSesiones} clases` : 'Sin clases registradas'}
                  {a.excusasPendientes ? ` · ${a.excusasPendientes} excusa(s) por revisar` : ''}
                </span>
              </div>
              <div className="ac-item__actions">
                <span className="ac-percent__value" style={{ fontSize: '1.2rem' }}>{fmtPct(a.porcentajeAsistencia)}</span>
                <span className={`ac-semaforo ac-semaforo--${a.semaforo}`} data-testid="semaforo">{SEMAFORO_TEXTO[a.semaforo] ?? a.semaforo}</span>
                <Button size="sm" variant="ghost" onClick={() => setDetalle(a)}>Ver detalle</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {q && filtrados.length === 0 && alumnos.length > 0 && <StateBlock icon="🔎" title="Sin resultados" text={`Nadie coincide con "${q}".`} />}

      {detalle && <DetalleAlumno token={token} alumno={detalle} from={rango.from} to={rango.to} dias={dias} groupId={groupId} onClose={() => setDetalle(null)} />}
    </div>
  )
}

function DetalleAlumno({ token, alumno, from, to, dias, groupId, onClose }: {
  token: string; alumno: AttendanceSummaryStudent; from: string; to: string; dias: number; groupId: string; onClose: () => void
}) {
  const [state, setState] = useState<ListState<StudentPercentResponse | null>>({ status: 'loading', data: null })
  useEffect(() => {
    let alive = true
    const p = new URLSearchParams({ from, to })
    if (groupId) p.set('academicGroupId', groupId)
    apiRequest<StudentPercentResponse>(`/academic-attendance/student/${alumno.userId}/porcentaje-asistencia?${p.toString()}`, { token })
      .then((data) => { if (alive) setState({ status: data.totalSesiones ? 'ready' : 'empty', data }) })
      .catch((err) => { if (alive) setState(stateFromError(err, null, 'No se pudo cargar el detalle.')) })
    return () => { alive = false }
  }, [token, alumno.userId, from, to, groupId])

  const d = state.data
  return (
    <Sheet open title={alumno.nombreCompleto ?? 'Alumno'} subtitle={`Últimos ${dias} días`} onClose={onClose} testId="summary-detail" labelledBy="summary-detail-title"
      dataState={state.status === 'missing' ? 'error' : state.status}
      footer={<WhatsAppLink phone={alumno.acudiente?.telefono}
        text={textoAsistencia({ acudiente: alumno.acudiente?.nombre, institucion: institutionName(), alumno: alumno.nombreCompleto, porcentaje: fmtPct(alumno.porcentajeAsistencia), dias })} />}>
      <div className="ac-percent">
        <span className="ac-percent__value">{fmtPct(alumno.porcentajeAsistencia)}</span>
        <span className={`ac-semaforo ac-semaforo--${alumno.semaforo}`}>{SEMAFORO_TEXTO[alumno.semaforo]}</span>
      </div>
      <p className="ac-breakdown">
        <span>Presente: {alumno.presentes}</span><span>Tarde: {alumno.tardanzas}</span>
        <span>Justificado: {alumno.justificados}</span><span>Ausente: {alumno.ausentes}</span>
      </p>
      {alumno.acudiente?.nombre && <p className="ac-item__meta">Acudiente: {alumno.acudiente.nombre}</p>}
      <h4 style={{ margin: '.75rem 0 .35rem' }}>Por asignatura</h4>
      {state.status === 'loading' && <Skeleton rows={3} />}
      {state.status === 'missing' && <MissingEndpoint />}
      {(state.status === 'error' || state.status === 'offline') && <StateBlock kind={state.status} title="No se pudo cargar el detalle" text={state.error} />}
      {state.status === 'empty' && <StateBlock icon="📭" title="Aún no hay registros" />}
      {d && d.porMateria.length > 0 && (
        <ul className="ac-list">
          {d.porMateria.map((m) => (
            <li key={m.subjectId} className="ac-item">
              <div className="ac-item__main"><span className="ac-item__title">{m.subjectNombre ?? 'Asignatura'}</span><span className="ac-item__meta">{m.total} clase(s)</span></div>
              <strong>{fmtPct(m.porcentajeAsistencia)}</strong>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
