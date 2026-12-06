import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleAlert, CircleCheck, FileText, Send } from 'lucide-react'
import { Button } from '../../components'
import { apiRequest, errorMessage, type ClassSessionResponse, type Justificacion } from '../../lib/api'
import { MAX_MOTIVO, TIPO_EXCUSA, fechasRecientes, isoLocal, validarExcusa } from '../../lib/seguimiento'
import { MissingEndpoint, stateFromError, type ListState } from '../academic/seguimiento-shared'
import { fmtFechaLarga } from '../academic/shared'
import { Sheet, Skeleton, StateBlock } from '../academic/ui'

const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
function chipFecha(iso: string, hoy: string, ayer: string): string {
  if (iso === hoy) return 'Hoy'
  if (iso === ayer) return 'Ayer'
  const [y, m, d] = iso.split('-').map(Number)
  return `${DIAS_CORTOS[new Date(y, m - 1, d).getDay()]} ${d}`
}

const ESTADO_CHIP: Record<Justificacion['estado'], { cls: string; label: string }> = {
  pendiente: { cls: 'ac-chip--pending', label: 'En revisión' },
  aprobada: { cls: 'ac-chip--ok', label: 'Aprobada' },
  rechazada: { cls: 'ac-chip--danger', label: 'Rechazada' },
}

/** "Mis excusas": lista y botón para enviar una nueva (A4). */
export default function MyExcuses({ token, requiereExcusaFormal, online }: { token: string; requiereExcusaFormal: boolean; online: boolean }) {
  const [state, setState] = useState<ListState<Justificacion[]>>({ status: 'loading', data: [] })
  const [open, setOpen] = useState(false)
  const [ok, setOk] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<Justificacion[]>('/academic-attendance/justificaciones', { token })
      setState({ status: data.length ? 'ready' : 'empty', data })
    } catch (err) { setState((p) => stateFromError(err, p.data, 'No se pudieron cargar tus excusas.')) }
  }, [token])
  useEffect(() => { void load() }, [load])

  return (
    <section className="ac-card" data-testid="my-excuses" data-state={state.status === 'missing' ? 'error' : state.status}>
      <div className="ac-card__head">
        <h3 className="ac-card__title"><FileText size={20} aria-hidden="true" />Mis excusas</h3>
        {state.status !== 'missing' && (
          <Button size="sm" variant="secondary" className="ac-btn" data-testid="excuse-open" disabled={!online} onClick={() => { setOk(null); setOpen(true) }}><Send size={16} aria-hidden="true" />Enviar excusa</Button>
        )}
      </div>
      {ok && <div className="ac-banner ac-banner--ok" role="status"><CircleCheck className="ac-banner__icon" size={18} aria-hidden="true" /><span>{ok}</span></div>}
      {state.status === 'loading' && <Skeleton rows={2} />}
      {state.status === 'missing' && <MissingEndpoint />}
      {(state.status === 'error' || state.status === 'offline') && state.data.length === 0 && (
        <StateBlock kind={state.status} title="No se pudieron cargar tus excusas" text={state.error}
          action={<Button size="sm" variant="secondary" onClick={() => void load()}>Reintentar</Button>} />
      )}
      {state.status === 'empty' && <p className="ac-card__hint">Si faltaste a clase, envía aquí tu excusa para que la revisen.</p>}
      {state.data.length > 0 && (
        <ul className="ac-list">
          {state.data.slice(0, 5).map((j) => (
            <li key={j.id} className="ac-item" data-testid="my-excuse-row">
              <div className="ac-item__main">
                <div className="ac-item__headline">
                  <span className="ac-item__title">Excusa {(TIPO_EXCUSA[j.tipo] ?? j.tipo).toLowerCase()}</span>
                  <span className={`ac-chip ${ESTADO_CHIP[j.estado]?.cls ?? ''}`}>{ESTADO_CHIP[j.estado]?.label ?? j.estado}</span>
                </div>
                <span className="ac-item__meta">{j.fechasAfectadas.map((f) => fmtFechaLarga(f)).join(' · ')}</span>
                {j.respuesta && <span className="ac-item__meta">Respuesta: {j.respuesta}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <ExcuseForm token={token} requiereExcusaFormal={requiereExcusaFormal} onClose={() => setOpen(false)}
          onSent={async () => { setOpen(false); setOk('Excusa enviada. Te avisaremos cuando la revisen.'); await load() }} />
      )}
    </section>
  )
}

function ExcuseForm({ token, requiereExcusaFormal, onClose, onSent }: {
  token: string; requiereExcusaFormal: boolean; onClose: () => void; onSent: () => Promise<void>
}) {
  const hoy = isoLocal()
  const fechas = useMemo(() => fechasRecientes(hoy, 7), [hoy])
  const [tipo, setTipo] = useState('personal')
  const [sel, setSel] = useState<string[]>([hoy])
  const [motivo, setMotivo] = useState('')
  const [documentoUrl, setDocumentoUrl] = useState('')
  const [sesiones, setSesiones] = useState<ClassSessionResponse[]>([])
  const [sesSel, setSesSel] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Clases de las fechas elegidas (todas marcadas por defecto).
  useEffect(() => {
    let alive = true
    if (sel.length === 0) { setSesiones([]); setSesSel(new Set()); return }
    const from = [...sel].sort()[0]
    const to = [...sel].sort().at(-1)!
    apiRequest<ClassSessionResponse[]>(`/academic/sessions?from=${from}&to=${to}`, { token })
      .then((list) => {
        if (!alive) return
        const delDia = list.filter((s) => sel.includes(s.fecha) && s.estado !== 'cancelada')
          .sort((a, b) => `${a.fecha}${a.horaInicio}`.localeCompare(`${b.fecha}${b.horaInicio}`))
        setSesiones(delDia)
        setSesSel(new Set(delDia.map((s) => s.id)))
      })
      .catch(() => { if (alive) { setSesiones([]); setSesSel(new Set()) } })
    return () => { alive = false }
  }, [sel, token])

  const toggleFecha = (f: string) => setSel((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]))
  const toggleSes = (id: string) => setSesSel((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const docObligatorio = tipo === 'medica' && requiereExcusaFormal

  const enviar = async () => {
    const err = validarExcusa({ tipo, motivo, fechas: sel, documentoUrl }, requiereExcusaFormal)
    if (err) { setError(err); return }
    setSaving(true); setError(null)
    try {
      await apiRequest('/academic-attendance/justificaciones', {
        method: 'POST', token,
        body: { tipo, motivo: motivo.trim(), fechasAfectadas: [...sel].sort(), sessionIds: [...sesSel], documentoUrl: documentoUrl.trim() || undefined },
      })
      await onSent()
    } catch (e) { setError(errorMessage(e, 'No se pudo enviar la excusa.')) } finally { setSaving(false) }
  }

  return (
    <Sheet open title="Enviar excusa" onClose={onClose} testId="excuse-form" labelledBy="excuse-form-title"
      footer={<>
        {/* El error va en el pie: siempre visible junto al botón, aunque el formulario sea largo */}
        {error && <p className="ac-form__error ac-sheet__foot-error" role="alert"><CircleAlert size={18} aria-hidden="true" />{error}</p>}
        <Button variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button>
        <Button variant="primary" onClick={() => void enviar()} disabled={saving} data-testid="excuse-send">{saving ? 'Enviando…' : 'Enviar excusa'}</Button>
      </>}>
      <div className="ac-form">
        <label className="ac-field ac-field--full">
          <span>Tipo</span>
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            {Object.entries(TIPO_EXCUSA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <fieldset className="ac-field ac-field--full ac-fieldset--plain">
          <legend className="ac-legend" style={{ marginBottom: '.4rem' }}>¿Qué días faltaste?</legend>
          <div className="ac-dates">
            {fechas.map((f) => (
              <button key={f} type="button" className="ac-date-chip"
                aria-pressed={sel.includes(f)} onClick={() => toggleFecha(f)}>{sel.includes(f) && <CircleCheck size={15} aria-hidden="true" />}{chipFecha(f, hoy, fechas[1])}</button>
            ))}
          </div>
        </fieldset>
        {sesiones.length > 0 && (
          <fieldset className="ac-field ac-field--full ac-fieldset--plain">
            <legend className="ac-legend" style={{ marginBottom: '.4rem' }}>Clases a las que faltaste</legend>
            <div className="ac-checks">
              {sesiones.map((s) => (
                <label key={s.id}><input type="checkbox" checked={sesSel.has(s.id)} onChange={() => toggleSes(s.id)} />
                  {chipFecha(s.fecha, hoy, fechas[1])} {s.horaInicio} · {s.subjectNombre}</label>
              ))}
            </div>
          </fieldset>
        )}
        <label className="ac-field ac-field--full">
          <span>Motivo</span>
          <textarea rows={4} maxLength={MAX_MOTIVO} value={motivo} onChange={(e) => setMotivo(e.target.value)} data-testid="excuse-motivo" />
          <small className="ac-field__count">{motivo.length}/{MAX_MOTIVO}</small>
        </label>
        <label className="ac-field ac-field--full">
          <span>Enlace del soporte {docObligatorio ? '(obligatorio)' : '(opcional)'}</span>
          <input type="url" inputMode="url" placeholder="https://drive.google.com/…" value={documentoUrl} onChange={(e) => setDocumentoUrl(e.target.value)} />
          <small>Sube la incapacidad o el soporte a Drive o similar y pega el enlace.</small>
        </label>
      </div>
    </Sheet>
  )
}
