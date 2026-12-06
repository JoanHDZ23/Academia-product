import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '../../components'
import {
  apiRequest, errorMessage, NetworkError,
  type ClassSessionResponse, type ConfirmAttendanceResponse, type SessionDetailResponse, type SessionStudent,
} from '../../lib/api'
import { enqueue, pendingEntry } from '../../lib/attendance-queue'
import { allPresent, countMarks, initialMark, nextMark, toConfirmaciones, type Mark } from '../../lib/attendance-marks'
import { institutionName, textoAusencia } from '../../lib/whatsapp'
import { fmtFechaLarga, type Notify } from './shared'
import { OfflineBanner, Sheet, Skeleton, StateBlock, useOnline, WhatsAppLink, type ViewState } from './ui'

// TEXTO: etiquetas de las marcas.
const MARK_LABEL: Record<Mark, string> = { sin_marcar: 'Sin marcar', presente: 'Presente', tardanza: 'Tarde', ausente: 'Ausente', justificado: 'Excusa aprobada' }
const MARK_LETTER: Record<'presente' | 'tardanza' | 'ausente', string> = { presente: 'P', tardanza: 'T', ausente: 'A' }
const MOTIVO: Record<string, string> = {
  justificado: 'tiene excusa aprobada (no se cambió)',
  confirmacion_mas_reciente: 'ya tenía un guardado más reciente desde otro equipo',
  no_pertenece_al_grupo: 'ya no está en el grupo',
}

const hora = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }) : '')
const metodoLabel = (m?: string) => (m === 'qr' ? 'QR' : m === 'biometrico_facial' ? 'Rostro' : m === 'manual_docente' ? 'Lista' : m ?? '')

type Resultado = {
  pendiente: boolean
  ausentes: SessionStudent[]
  resumen: { presentes: number; tardanzas: number; ausentes: number; justificados: number }
  omitidos: Array<{ nombre: string; motivo: string }>
}

/**
 * A1 — Pase de lista en un toque (reemplaza el modal). Pantalla completa en móvil,
 * panel lateral en escritorio. Sin red, se guarda en el teléfono (cola) y se envía solo.
 */
export default function AttendanceSheet({ token, session, userId, companyId, onClose, onSaved, notify }: {
  token: string
  session: ClassSessionResponse
  userId: string
  companyId: string
  onClose: () => void
  onSaved: () => Promise<void> | void
  notify: Notify
}) {
  const online = useOnline()
  const [detail, setDetail] = useState<SessionDetailResponse | null>(null)
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'offline' | 'ready'>('loading')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [marks, setMarks] = useState<Record<string, Mark>>({})
  const [q, setQ] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)

  const load = useCallback(async () => {
    setLoadState('loading'); setLoadError(null)
    try {
      const d = await apiRequest<SessionDetailResponse>(`/academic/sessions/${session.id}`, { token })
      setDetail(d)
      const init: Record<string, Mark> = {}
      for (const e of d.estudiantes) init[e.userId] = initialMark(e.asistencia)
      // Si hay una lista guardada en el teléfono sin enviar, se muestra esa.
      const pend = pendingEntry(session.id, userId)
      if (pend) for (const c of pend.body.confirmaciones) if (init[c.estudianteUserId] !== 'justificado') init[c.estudianteUserId] = c.estado as Mark
      setMarks(init)
      setLoadState('ready')
    } catch (err) {
      setLoadError(errorMessage(err))
      setLoadState(err instanceof NetworkError ? 'offline' : 'error')
    }
  }, [session.id, token, userId])

  useEffect(() => { void load() }, [load])

  const estudiantes = useMemo(() => detail?.estudiantes ?? [], [detail])
  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return estudiantes
    return estudiantes.filter((e) => `${e.nombreCompleto ?? ''} ${e.codigo ?? ''}`.toLowerCase().includes(t))
  }, [estudiantes, q])
  const c = countMarks(marks)

  const setMark = (id: string, m: Mark) => setMarks((prev) => (prev[id] === 'justificado' ? prev : { ...prev, [id]: m }))

  const guardar = async () => {
    if (!detail) return
    if (c.sin_marcar > 0 && !confirming) { setConfirming(true); return }
    setConfirming(false); setSaving(true); setSaveError(null)
    const clientSavedAt = new Date().toISOString()
    const body = { sessionId: detail.id, clientSavedAt, confirmaciones: toConfirmaciones(marks) }
    const finalMarks: Record<string, Mark> = Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, v === 'sin_marcar' ? 'ausente' : v]))
    const ausentes = estudiantes.filter((e) => finalMarks[e.userId] === 'ausente')
    const local = countMarks(finalMarks)
    try {
      const res = await apiRequest<ConfirmAttendanceResponse>('/academic-attendance/docente/confirmar-estudiantes', { method: 'POST', token, body })
      const nombre = new Map(estudiantes.map((e) => [e.userId, e.nombreCompleto ?? e.userId]))
      const omitidos = (res?.omitidos ?? []).map((o) => ({ nombre: nombre.get(o.estudianteUserId) ?? o.estudianteUserId, motivo: MOTIVO[o.motivo] ?? o.motivo }))
      const omitidosIds = new Set((res?.omitidos ?? []).map((o) => o.estudianteUserId))
      setResultado({
        pendiente: false,
        ausentes: ausentes.filter((e) => !omitidosIds.has(e.userId)),
        resumen: res?.resumen ?? { presentes: local.presente, tardanzas: local.tardanza, ausentes: local.ausente, justificados: local.justificado },
        omitidos,
      })
      notify('success', 'Asistencia guardada.')
      await onSaved()
    } catch (err) {
      if (err instanceof NetworkError) {
        enqueue({ sessionId: detail.id, userId, companyId, body, clientSavedAt, label: `${detail.subjectNombre ?? ''} · ${detail.academicGroupNombre ?? ''} · ${detail.horaInicio}` })
        setResultado({ pendiente: true, ausentes, resumen: { presentes: local.presente, tardanzas: local.tardanza, ausentes: local.ausente, justificados: local.justificado }, omitidos: [] })
        await onSaved()
      } else {
        setSaveError(errorMessage(err))
      }
    } finally {
      setSaving(false)
    }
  }

  const viewState: ViewState = loadState === 'loading' ? 'loading'
    : loadState === 'error' ? 'error'
    : loadState === 'offline' || !online ? 'offline'
    : estudiantes.length === 0 ? 'empty' : 'ready'

  const subtitle = `${session.academicGroupNombre ?? ''} · ${session.horaInicio}${session.horaFin ? `–${session.horaFin}` : ''} · ${fmtFechaLarga(session.fecha)}`
  const fecha = fmtFechaLarga(session.fecha)

  let footer = null
  if (resultado) {
    footer = <Button variant="primary" onClick={onClose} data-testid="att-done">Listo</Button>
  } else if (loadState === 'ready' && estudiantes.length > 0) {
    footer = confirming ? (
      <>
        <span className="ac-sheet__foot-text" role="alert">{c.sin_marcar} sin marcar se guardarán como ausentes.</span>
        <Button variant="ghost" onClick={() => setConfirming(false)}>Revisar</Button>
        <Button variant="primary" data-testid="att-confirm-yes" disabled={saving} onClick={() => void guardar()}>Guardar igual</Button>
      </>
    ) : (
      <>
        <span className="ac-sheet__foot-text" aria-live="polite" data-testid="att-counter">
          {c.presente} presentes · {c.tardanza} tarde · {c.ausente} ausentes{c.justificado ? ` · ${c.justificado} con excusa` : ''} · {c.sin_marcar} sin marcar
        </span>
        <Button variant="primary" data-testid="att-save" disabled={saving} onClick={() => void guardar()}>{saving ? 'Guardando…' : 'Guardar'}</Button>
      </>
    )
  }

  return (
    <Sheet open title={`Pasar lista · ${session.subjectNombre ?? 'Clase'}`} subtitle={subtitle} onClose={onClose} footer={footer} testId="attendance-sheet" dataState={resultado ? 'ready' : viewState}>
      {loadState === 'loading' && <div aria-busy="true"><Skeleton rows={8} /></div>}
      {loadState === 'error' && (
        <StateBlock kind="error" icon="⚠️" title="No se pudo abrir la lista" text={loadError ?? undefined}
          action={<Button size="sm" variant="primary" onClick={() => void load()}>Reintentar</Button>} />
      )}
      {loadState === 'offline' && (
        // TEXTO
        <StateBlock kind="offline" icon="📡" title="Sin conexión"
          text="Abre esta clase una vez con conexión para poder pasar lista sin internet."
          action={<Button size="sm" variant="primary" onClick={() => void load()}>Reintentar</Button>} />
      )}

      {loadState === 'ready' && !resultado && (
        <>
          {!online && <OfflineBanner>Puedes pasar lista: se guardará en el teléfono y se enviará al volver la conexión.</OfflineBanner>}
          {pendingEntry(session.id, userId) && <div className="ac-banner ac-banner--pending">Esta lista está guardada en el teléfono y aún no se ha enviado.</div>}
          {saveError && <div className="ac-banner ac-banner--error" role="alert">{saveError}</div>}
          {estudiantes.length === 0 ? (
            <StateBlock icon="🎓" title="El grupo no tiene alumnos" text="Agrega alumnos al grupo desde Personas o Grupos." />
          ) : (
            <>
              <div className="ac-toolbar">
                <Button size="sm" variant="secondary" data-testid="all-present" onClick={() => setMarks((m) => allPresent(m))}>Todos presentes</Button>
                <span className="ac-item__meta">Toca un nombre para cambiar: presente → tarde → ausente.</span>
              </div>
              {estudiantes.length > 12 && (
                <input className="ac-att__search" type="search" placeholder="Buscar por nombre o código" aria-label="Buscar alumno" value={q} onChange={(e) => setQ(e.target.value)} />
              )}
              <ul className="ac-att ac-list" aria-label="Alumnos">
                {visibles.map((e) => {
                  const m = marks[e.userId] ?? 'sin_marcar'
                  const ingreso = e.asistencia?.horaIngreso ? `${metodoLabel(e.asistencia.metodo)} ${hora(e.asistencia.horaIngreso)}` : ''
                  return (
                    <li key={e.userId} className={`ac-att-row ac-att-row--${m}`}>
                      <button type="button" className="ac-att-row__tap" data-testid="att-row" disabled={m === 'justificado'}
                        onClick={() => setMark(e.userId, nextMark(m))} aria-label={`${e.nombreCompleto ?? 'Alumno'}: ${MARK_LABEL[m]}. Tocar para cambiar.`}>
                        <span className="ac-att-row__name">{e.nombreCompleto ?? 'Alumno'}</span>
                        <span className="ac-att-row__meta">
                          {[e.codigo, ingreso, e.asistencia?.validacionIngreso === 'pendiente' ? 'ingreso por validar' : '', MARK_LABEL[m]].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                      {m === 'justificado' ? (
                        <span className="ac-mark-locked" title="Excusa aprobada: no se cambia desde la lista">J · Excusa</span>
                      ) : (
                        <div className="ac-marks" role="group" aria-label={`Marcar a ${e.nombreCompleto ?? 'alumno'}`}>
                          {(['presente', 'tardanza', 'ausente'] as const).map((k) => (
                            <button key={k} type="button" className={`ac-mark ac-mark--${k}`} aria-pressed={m === k}
                              aria-label={MARK_LABEL[k]} onClick={() => setMark(e.userId, k)}>{MARK_LETTER[k]}</button>
                          ))}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </>
      )}

      {resultado && (
        <div className="ac-att-summary" data-testid="att-result">
          {resultado.pendiente ? (
            <div className="ac-banner ac-banner--pending" role="status">
              {/* TEXTO */}
              <strong>Guardado en el teléfono.</strong> Se enviará solo cuando vuelva la conexión.
            </div>
          ) : (
            <div className="ac-banner" role="status"><strong>Lista guardada.</strong></div>
          )}
          <p className="ac-item__meta">
            {resultado.resumen.presentes} presentes · {resultado.resumen.tardanzas} tarde · {resultado.resumen.ausentes} ausentes
            {resultado.resumen.justificados ? ` · ${resultado.resumen.justificados} con excusa` : ''}
          </p>
          {resultado.omitidos.length > 0 && (
            <div className="ac-banner">
              <span>No se cambiaron: {resultado.omitidos.map((o) => `${o.nombre} (${o.motivo})`).join('; ')}.</span>
            </div>
          )}
          <h3 className="ac-card__title">{resultado.ausentes.length} ausente(s){resultado.ausentes.length ? ' · avisar' : ''}</h3>
          <ul className="ac-list">
            {resultado.ausentes.map((e) => (
              <li key={e.userId} className="ac-item">
                <div className="ac-item__main">
                  <span className="ac-item__title">{e.nombreCompleto}</span>
                  <span className="ac-item__meta">{e.acudiente ? `Acudiente: ${e.acudiente.nombre}` : 'Sin acudiente registrado'}</span>
                </div>
                <WhatsAppLink
                  phone={e.acudiente?.telefono}
                  text={textoAusencia({ acudiente: e.acudiente?.nombre, institucion: institutionName(), alumno: e.nombreCompleto, fecha, materia: session.subjectNombre, hora: session.horaInicio })}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  )
}
