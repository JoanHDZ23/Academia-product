import { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCheck, Check, CircleCheck, Clock, CloudUpload, FileCheck, Info, Search, TriangleAlert, UsersRound, X } from 'lucide-react'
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
const MARK_ICON = { presente: Check, tardanza: Clock, ausente: X } as const

/** Contador con letra + número + color (nunca solo color). */
function Tally({ c, testId }: { c: { presente: number; tardanza: number; ausente: number; justificado: number; sin_marcar?: number }; testId?: string }) {
  // TEXTO
  const frase = `${c.presente} presentes, ${c.tardanza} tarde, ${c.ausente} ausentes${c.justificado ? `, ${c.justificado} con excusa` : ''}${c.sin_marcar ? `, ${c.sin_marcar} sin marcar` : ''}`
  return (
    <div className="ac-tally" aria-live="polite" data-testid={testId}>
      <span className="ac-sr">{frase}</span>
      <span className="ac-tally__item ac-tally__item--presente" aria-hidden="true"><span className="ac-tally__key">P</span>{c.presente}</span>
      <span className="ac-tally__item ac-tally__item--tardanza" aria-hidden="true"><span className="ac-tally__key">T</span>{c.tardanza}</span>
      <span className="ac-tally__item ac-tally__item--ausente" aria-hidden="true"><span className="ac-tally__key">A</span>{c.ausente}</span>
      {c.justificado > 0 && <span className="ac-tally__item ac-tally__item--justificado" aria-hidden="true"><span className="ac-tally__key">J</span>{c.justificado}</span>}
      {!!c.sin_marcar && <span className="ac-tally__item ac-tally__item--sin_marcar" aria-hidden="true">{c.sin_marcar} sin marcar</span>}
    </div>
  )
}
const MOTIVO: Record<string, string> = {
  justificado: 'tiene excusa aprobada',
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
        <span className="ac-confirm-text" role="alert"><TriangleAlert size={18} aria-hidden="true" />
          {c.sin_marcar === 1 ? '1 alumno sin marcar quedará como ausente.' : `${c.sin_marcar} alumnos sin marcar quedarán como ausentes.`}</span>
        <Button variant="secondary" onClick={() => setConfirming(false)}>Revisar</Button>
        <Button variant="primary" data-testid="att-confirm-yes" disabled={saving} onClick={() => void guardar()}>Guardar igual</Button>
      </>
    ) : (
      <>
        <Tally c={c} testId="att-counter" />
        <Button variant="primary" data-testid="att-save" disabled={saving} onClick={() => void guardar()}>{saving ? 'Guardando…' : 'Guardar lista'}</Button>
      </>
    )
  }

  return (
    <Sheet open title={`Pasar lista · ${session.subjectNombre ?? 'Clase'}`} subtitle={subtitle} onClose={onClose} footer={footer} testId="attendance-sheet" dataState={resultado ? 'ready' : viewState}>
      {loadState === 'loading' && <div aria-busy="true"><Skeleton rows={8} /></div>}
      {loadState === 'error' && (
        <StateBlock kind="error" title="No se pudo abrir la lista" text={loadError ?? undefined}
          action={<Button size="sm" variant="primary" onClick={() => void load()}>Reintentar</Button>} />
      )}
      {loadState === 'offline' && (
        // TEXTO
        <StateBlock kind="offline" title="Sin conexión"
          text="Abre esta clase una vez con conexión para poder pasar lista sin internet."
          action={<Button size="sm" variant="primary" onClick={() => void load()}>Reintentar</Button>} />
      )}

      {loadState === 'ready' && !resultado && (
        <>
          {!online && <OfflineBanner>Puedes pasar lista: se guardará en el teléfono y se enviará al volver la conexión.</OfflineBanner>}
          {pendingEntry(session.id, userId) && <div className="ac-banner ac-banner--pending"><CloudUpload className="ac-banner__icon" size={18} aria-hidden="true" /><span>Esta lista está guardada en el teléfono y aún no se ha enviado.</span></div>}
          {saveError && <div className="ac-banner ac-banner--error" role="alert">{saveError}</div>}
          {estudiantes.length === 0 ? (
            <StateBlock icon={<UsersRound size={22} />} title="El grupo no tiene alumnos" text="Agrega alumnos al grupo desde Personas o Grupos." />
          ) : (
            <>
              <div className="ac-att-toolbar">
                <button type="button" className="ac-allpresent" data-testid="all-present" onClick={() => setMarks((m) => allPresent(m))}>
                  <CheckCheck size={20} aria-hidden="true" />Todos presentes
                </button>
                {/* TEXTO */}
                <p className="ac-att-hint">Luego toca a quien faltó o llegó tarde. Tocar el nombre cambia P → T → A.</p>
                {estudiantes.length > 12 && (
                  <label className="ac-search">
                    <Search size={18} aria-hidden="true" />
                    <input className="ac-att__search" type="search" placeholder="Buscar por nombre o código" aria-label="Buscar alumno" value={q} onChange={(e) => setQ(e.target.value)} />
                  </label>
                )}
              </div>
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
                          {e.codigo && <span>{e.codigo}</span>}
                          {ingreso && <span>{ingreso}</span>}
                          {e.asistencia?.validacionIngreso === 'pendiente' && <span className="ac-att-row__flag">Ingreso por validar</span>}
                          {m === 'sin_marcar' && <span>Sin marcar</span>}
                        </span>
                      </button>
                      {m === 'justificado' ? (
                        <span className="ac-mark-locked" title="Excusa aprobada: no se cambia desde la lista"><FileCheck size={14} aria-hidden="true" />Excusa</span>
                      ) : (
                        <div className="ac-marks" role="group" aria-label={`Marcar a ${e.nombreCompleto ?? 'alumno'}`}>
                          {(['presente', 'tardanza', 'ausente'] as const).map((k) => {
                            const Ico = MARK_ICON[k]
                            return (
                              <button key={k} type="button" className={`ac-mark ac-mark--${k}`} aria-pressed={m === k}
                                aria-label={MARK_LABEL[k]} title={MARK_LABEL[k]} onClick={() => setMark(e.userId, k)}>
                                <Ico size={14} strokeWidth={3} aria-hidden="true" />{MARK_LETTER[k]}
                              </button>
                            )
                          })}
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
          <div className={`ac-result${resultado.pendiente ? ' ac-result--pending' : ''}`} role="status">
            <span className="ac-result__icon" aria-hidden="true">{resultado.pendiente ? <CloudUpload size={26} /> : <CircleCheck size={28} />}</span>
            {/* TEXTO */}
            <p className="ac-result__title">{resultado.pendiente ? 'Guardada en el teléfono' : 'Lista guardada'}</p>
            {resultado.pendiente && <p className="ac-result__text">Se enviará sola cuando vuelva la conexión.</p>}
            <Tally c={{ presente: resultado.resumen.presentes, tardanza: resultado.resumen.tardanzas, ausente: resultado.resumen.ausentes, justificado: resultado.resumen.justificados }} />
          </div>
          {resultado.omitidos.length > 0 && (
            <div className="ac-banner ac-banner--pending">
              <Info className="ac-banner__icon" size={18} aria-hidden="true" />
              {/* TEXTO */}
              <span>{resultado.omitidos.length === 1 ? 'Un alumno no se cambió' : `${resultado.omitidos.length} alumnos no se cambiaron`}: {resultado.omitidos.map((o) => `${o.nombre} (${o.motivo})`).join('; ')}.</span>
            </div>
          )}
          {resultado.ausentes.length > 0 && (
            <>
              {/* TEXTO */}
              <h3 className="ac-section-title">{resultado.ausentes.length === 1 ? '1 ausente' : `${resultado.ausentes.length} ausentes`} · avisa a su acudiente</h3>
            </>
          )}
          <ul className="ac-list">
            {resultado.ausentes.map((e) => (
              <li key={e.userId} className="ac-item">
                <div className="ac-item__main">
                  <span className="ac-item__title">{e.nombreCompleto}</span>
                  <span className="ac-item__meta">{e.acudiente ? `Acudiente: ${e.acudiente.nombre}${e.acudiente.parentesco ? ` (${e.acudiente.parentesco})` : ''}` : 'Sin acudiente registrado'}</span>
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
