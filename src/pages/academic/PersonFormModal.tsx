import { useMemo, useState, type FormEvent } from 'react'
import { Button } from '../../components'
import { apiRequest, errorMessage, type AcademicPerson, type Parentesco } from '../../lib/api'
import { normalizePhone } from '../../lib/whatsapp'
import { Sheet } from './ui'
import type { Notify } from './shared'

// TEXTO: opciones de documento y parentesco.
const TIPOS_DOC = [
  { value: 'CC', label: 'Cédula de ciudadanía' },
  { value: 'TI', label: 'Tarjeta de identidad' },
  { value: 'RC', label: 'Registro civil' },
  { value: 'CE', label: 'Cédula de extranjería' },
  { value: 'PA', label: 'Pasaporte' },
  { value: 'PPT', label: 'Permiso por protección temporal' },
]
const PARENTESCOS: Array<{ value: Parentesco; label: string }> = [
  { value: 'madre', label: 'Madre' },
  { value: 'padre', label: 'Padre' },
  { value: 'tutor', label: 'Tutor(a)' },
  { value: 'abuelo', label: 'Abuelo(a)' },
  { value: 'hermano', label: 'Hermano(a)' },
  { value: 'otro', label: 'Otro' },
]

const hoyISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** ¿Menor de 18 años? (misma regla que el backend: el día del cumpleaños 18 ya no lo es). */
export function esMenor(fecha: string, hoy = hoyISO()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false
  const [y, m, d] = fecha.split('-').map(Number)
  const [hy, hm, hd] = hoy.split('-').map(Number)
  let edad = hy - y
  if (hm < m || (hm === m && hd < d)) edad--
  return edad < 18
}

type Values = {
  nombreCompleto: string; tipoDocumento: string; numeroDocumento: string; correo: string; telefono: string
  codigo: string; especialidad: string; titulo: string; fechaNacimiento: string
  acuNombre: string; acuParentesco: string; acuTelefono: string; acuCorreo: string
}

function initialValues(p: AcademicPerson | null): Values {
  const a = p?.estudiante?.acudiente
  return {
    nombreCompleto: p?.nombreCompleto ?? '',
    tipoDocumento: p?.tipoDocumento ?? 'TI',
    numeroDocumento: p?.numeroDocumento ?? '',
    correo: p?.correo && !p.correo.endsWith('@klock.local') ? p.correo : '',
    telefono: p?.telefono ?? '',
    codigo: (p?.role === 'docente' ? p?.docente?.codigo : p?.estudiante?.codigo) ?? '',
    especialidad: p?.docente?.especialidad ?? '',
    titulo: p?.docente?.titulo ?? '',
    fechaNacimiento: p?.estudiante?.fechaNacimiento ?? '',
    acuNombre: a?.nombre ?? '',
    acuParentesco: a?.parentesco ?? '',
    acuTelefono: a?.telefono ?? '',
    acuCorreo: a?.correo ?? '',
  }
}

/**
 * A5 — Crear y editar docentes y alumnos. Para alumnos: correo opcional, fecha de
 * nacimiento y acudiente (sección abierta si es menor o si ya tiene acudiente).
 */
export default function PersonFormModal({ token, role, person, onClose, onSaved, notify }: {
  token: string
  role: 'docente' | 'estudiante'
  /** null = crear */
  person: AcademicPerson | null
  onClose: () => void
  onSaved: () => Promise<void> | void
  notify: Notify
}) {
  const [v, setV] = useState<Values>(() => initialValues(person))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editing = person !== null
  const fromTurnos = Boolean(person?.fromTurnos)
  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV((prev) => ({ ...prev, [k]: e.target.value }))
  const menor = useMemo(() => esMenor(v.fechaNacimiento), [v.fechaNacimiento])
  const acudienteAbierto = role === 'estudiante' && (menor || Boolean(person?.estudiante?.acudiente) || Boolean(v.acuNombre))
  const telInvalido = v.acuTelefono.trim() !== '' && !normalizePhone(v.acuTelefono)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!v.nombreCompleto.trim() || !v.numeroDocumento.trim()) { setError('Nombre y número de documento son obligatorios.'); return }
    if (role === 'docente' && !v.correo.trim()) { setError('El correo del docente es obligatorio.'); return }
    if (telInvalido) { setError('Revisa el teléfono del acudiente (celular de 10 dígitos o con +indicativo).'); return }
    if ((v.acuTelefono.trim() || v.acuCorreo.trim()) && !v.acuNombre.trim()) { setError('El acudiente necesita nombre.'); return }

    const acudiente = v.acuNombre.trim() || v.acuTelefono.trim() || v.acuCorreo.trim()
      ? { nombre: v.acuNombre.trim(), parentesco: v.acuParentesco || undefined, telefono: v.acuTelefono.trim() || undefined, correo: v.acuCorreo.trim() || undefined }
      : null
    const body: Record<string, unknown> = {}
    if (!fromTurnos) {
      body.nombreCompleto = v.nombreCompleto.trim()
      body.tipoDocumento = v.tipoDocumento
      body.numeroDocumento = v.numeroDocumento.trim()
      body.correo = v.correo.trim()
      body.telefono = v.telefono.trim()
    }
    if (role === 'docente') {
      body.docente = { especialidad: v.especialidad.trim() || undefined, titulo: v.titulo.trim() || undefined, codigo: v.codigo.trim() || undefined }
    } else {
      body.estudiante = editing
        ? { codigo: v.codigo.trim(), fechaNacimiento: v.fechaNacimiento || null, acudiente }
        : { codigo: v.codigo.trim() || undefined, fechaNacimiento: v.fechaNacimiento || undefined, acudiente: acudiente ?? undefined }
    }

    setBusy(true)
    try {
      if (editing) {
        const res = await apiRequest<AcademicPerson>(`/academic/people/${person.id}`, { method: 'PATCH', token, body })
        // Backend anterior a A5: ignora el acudiente sin avisar. Se le dice al usuario.
        if (role === 'estudiante' && acudiente && res && res.estudiante && !res.estudiante.acudiente) {
          notify('error', 'Se guardaron los datos, pero el servidor aún no guarda el acudiente. Hay que actualizar el backend.')
        } else {
          notify('success', 'Cambios guardados.')
        }
      } else {
        await apiRequest('/academic/people', { method: 'POST', token, body: { role, ...body, telefono: v.telefono.trim() || undefined } })
        notify('success', `${role === 'docente' ? 'Docente' : 'Alumno'} registrado.`)
      }
      await onSaved()
      onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const titulo = `${editing ? 'Editar' : 'Registrar'} ${role === 'docente' ? 'docente' : 'alumno'}`
  return (
    <Sheet open title={titulo} subtitle={editing ? person.nombreCompleto : undefined} onClose={onClose} testId="person-form" dataState="ready">
      <form className="ac-form" onSubmit={(e) => void submit(e)} noValidate>
        {fromTurnos && <p className="hz-note ac-field--full">Este docente viene de turnos: su nombre, documento y contacto se editan allá.</p>}
        <label className="ac-field ac-field--full">
          <span>Nombre completo *</span>
          <input value={v.nombreCompleto} onChange={set('nombreCompleto')} required disabled={fromTurnos} autoComplete="name" />
        </label>
        <label className="ac-field">
          <span>Tipo de documento</span>
          <select value={v.tipoDocumento} onChange={set('tipoDocumento')} disabled={fromTurnos}>
            {TIPOS_DOC.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        <label className="ac-field">
          <span>Número de documento *</span>
          <input value={v.numeroDocumento} onChange={set('numeroDocumento')} required disabled={fromTurnos} inputMode="text" />
        </label>
        <label className="ac-field">
          <span>Correo{role === 'docente' ? ' *' : ' (opcional)'}</span>
          <input type="email" value={v.correo} onChange={set('correo')} disabled={fromTurnos} autoComplete="email" />
        </label>
        <label className="ac-field">
          <span>Teléfono</span>
          <input type="tel" inputMode="tel" value={v.telefono} onChange={set('telefono')} disabled={fromTurnos} placeholder="300 123 4567" />
        </label>
        {role === 'docente' ? (
          <>
            <label className="ac-field"><span>Especialidad / área</span><input value={v.especialidad} onChange={set('especialidad')} /></label>
            <label className="ac-field"><span>Título</span><input value={v.titulo} onChange={set('titulo')} /></label>
            <label className="ac-field"><span>Código docente</span><input value={v.codigo} onChange={set('codigo')} /></label>
          </>
        ) : (
          <>
            <label className="ac-field"><span>Código del alumno</span><input value={v.codigo} onChange={set('codigo')} /></label>
            <label className="ac-field">
              <span>Fecha de nacimiento</span>
              <input type="date" value={v.fechaNacimiento} max={hoyISO()} min="1900-01-01" onChange={set('fechaNacimiento')} />
              {menor && <small>Es menor de edad: registra su acudiente.</small>}
            </label>
            <details className="ac-fieldset" open={acudienteAbierto}>
              <summary>Acudiente {v.acuNombre ? `· ${v.acuNombre}` : '(opcional)'}</summary>
              <div className="ac-form">
                <label className="ac-field"><span>Nombre del acudiente</span><input value={v.acuNombre} onChange={set('acuNombre')} autoComplete="off" /></label>
                <label className="ac-field">
                  <span>Parentesco</span>
                  <select value={v.acuParentesco} onChange={set('acuParentesco')}>
                    <option value="">—</option>
                    {PARENTESCOS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </label>
                <label className={`ac-field${telInvalido ? ' ac-field--error' : ''}`}>
                  <span>Celular del acudiente (WhatsApp)</span>
                  <input type="tel" inputMode="tel" value={v.acuTelefono} onChange={set('acuTelefono')} placeholder="300 444 5566" aria-invalid={telInvalido} />
                  {telInvalido && <small>Celular de 10 dígitos o con +indicativo.</small>}
                </label>
                <label className="ac-field"><span>Correo del acudiente</span><input type="email" value={v.acuCorreo} onChange={set('acuCorreo')} /></label>
                {editing && person?.estudiante?.acudiente && (
                  <div className="ac-field--full">
                    <button type="button" className="ac-linkbtn" onClick={() => setV((p) => ({ ...p, acuNombre: '', acuParentesco: '', acuTelefono: '', acuCorreo: '' }))}>
                      Quitar acudiente
                    </button>
                  </div>
                )}
              </div>
            </details>
          </>
        )}
        {error && <p className="ac-form__error" role="alert">{error}</p>}
        <div className="ac-form__actions">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="primary" type="submit" disabled={busy} data-testid="person-save">{busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Registrar'}</Button>
        </div>
      </form>
    </Sheet>
  )
}
