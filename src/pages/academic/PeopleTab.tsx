import { useEffect, useState } from 'react'
import { Button, CustomForm, Modal, type CustomFormField, type CustomFormValues } from '../../components'
import { apiRequest, type AcademicPerson, type CompanyResponse } from '../../lib/api'
import { TIPO_DOC_OPTS } from './shared'

// ── Pestaña: Personas (docentes y alumnos) ────────────────────────────────────
export default function PeopleTab({ token, isAdmin, docentes, estudiantes, reload, notify }: {
  token: string; isAdmin: boolean; docentes: AcademicPerson[]; estudiantes: AcademicPerson[]
  reload: () => Promise<void>; notify: (k: 'success' | 'error', m: string) => void
}) {
  const [modalRole, setModalRole] = useState<'docente' | 'estudiante' | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AcademicPerson | null>(null)
  const [busy, setBusy] = useState(false)
  // Institución vinculada a turnos: los docentes son los empleados de turnos.
  const [linkedToTurnos, setLinkedToTurnos] = useState(false)
  useEffect(() => {
    let alive = true
    void apiRequest<CompanyResponse>('/companies/me', { token })
      .then((c) => { if (alive) setLinkedToTurnos(Boolean(c.externalId)) })
      .catch(() => { /* sin dato: se comporta como antes */ })
    return () => { alive = false }
  }, [token])

  const resetPin = async (p: AcademicPerson) => {
    if (!window.confirm(`¿Reiniciar el PIN de ${p.nombreCompleto}? Al ingresar creará uno nuevo.`)) return
    try {
      const r = await apiRequest<{ message: string }>(`/academic/people/${p.id}/reset-pin`, { method: 'POST', token })
      notify('success', r.message)
      await reload()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'No se pudo reiniciar el PIN.')
    }
  }

  const personFields = (role: 'docente' | 'estudiante'): CustomFormField[] => [
    { name: 'nombreCompleto', label: 'Nombre completo', required: true, fullWidth: true, placeholder: 'Nombre y apellidos' },
    { name: 'tipoDocumento', label: 'Tipo de documento', type: 'select', required: true, defaultValue: 'CC', options: TIPO_DOC_OPTS },
    { name: 'numeroDocumento', label: 'Número de documento', required: true, placeholder: '1234567890' },
    { name: 'correo', label: 'Correo', type: 'email', required: true, placeholder: 'correo@ejemplo.com' },
    { name: 'telefono', label: 'Teléfono', type: 'tel', placeholder: '3001234567' },
    ...(role === 'docente'
      ? [
          { name: 'especialidad', label: 'Especialidad / área', placeholder: 'Ej. Matemáticas', fullWidth: true } as CustomFormField,
          { name: 'titulo', label: 'Título', placeholder: 'Ej. Licenciado en...' } as CustomFormField,
          { name: 'codigo', label: 'Código docente', placeholder: 'Opcional' } as CustomFormField,
        ]
      : [
          { name: 'codigo', label: 'Código estudiante', placeholder: 'Opcional', fullWidth: true } as CustomFormField,
        ]),
  ]

  const handleCreate = async (role: 'docente' | 'estudiante', values: CustomFormValues) => {
    setBusy(true)
    try {
      const body: Record<string, unknown> = {
        role,
        nombreCompleto: values.nombreCompleto,
        tipoDocumento: values.tipoDocumento,
        numeroDocumento: values.numeroDocumento,
        correo: values.correo,
        telefono: values.telefono || undefined,
      }
      if (role === 'docente') {
        body.docente = { especialidad: values.especialidad || undefined, titulo: values.titulo || undefined, codigo: values.codigo || undefined }
      } else {
        body.estudiante = { codigo: values.codigo || undefined }
      }
      await apiRequest('/academic/people', { method: 'POST', token, body })
      notify('success', `${role === 'docente' ? 'Docente' : 'Estudiante'} registrado.`)
      setModalRole(null)
      await reload()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setBusy(true)
    try {
      await apiRequest(`/academic/people/${deleteTarget.id}`, { method: 'DELETE', token })
      notify('success', 'Persona eliminada.')
      setDeleteTarget(null)
      await reload()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="academic-grid-2">
      <PeopleColumn
        title="Docentes" icon="🧑‍🏫" people={docentes} isAdmin={isAdmin}
        canAdd={!linkedToTurnos}
        note={linkedToTurnos ? 'Los docentes son los empleados de turnos: créalos o desactívalos en turnos y se actualizan aquí.' : undefined}
        onAdd={() => setModalRole('docente')} onDelete={setDeleteTarget} onResetPin={(p) => void resetPin(p)}
        subtitle={(p) => p.docente?.especialidad || 'Sin especialidad'}
      />
      <PeopleColumn
        title="Alumnos" icon="🎓" people={estudiantes} isAdmin={isAdmin} canAdd
        note="Los alumnos solo existen en Horarios. Ingresan por el enlace del proyecto con su documento y un PIN que crean la primera vez."
        onAdd={() => setModalRole('estudiante')} onDelete={setDeleteTarget} onResetPin={(p) => void resetPin(p)}
        subtitle={(p) => p.estudiante?.codigo ? `Código: ${p.estudiante.codigo}` : p.numeroDocumento}
      />

      <Modal open={modalRole !== null} title={`Registrar ${modalRole === 'docente' ? 'docente' : 'alumno'}`} onClose={() => setModalRole(null)}>
        {modalRole && (
          <CustomForm
            title="" fields={personFields(modalRole)} showReset={false}
            submitLabel={busy ? 'Guardando...' : 'Registrar'}
            onSubmit={(v) => void handleCreate(modalRole, v)}
          />
        )}
      </Modal>

      <Modal open={deleteTarget !== null} title="Eliminar persona" onClose={() => setDeleteTarget(null)}>
        <div className="academic-confirm">
          <p>¿Eliminar a <strong>{deleteTarget?.nombreCompleto}</strong>? Esta acción no se puede deshacer.</p>
          <div className="academic-actions-end">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>Cancelar</Button>
            <Button variant="primary" disabled={busy} style={{ background: '#dc2626', borderColor: '#dc2626' }} onClick={handleDelete}>
              {busy ? 'Eliminando...' : 'Eliminar'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

function PeopleColumn({ title, icon, people, isAdmin, canAdd, note, onAdd, onDelete, onResetPin, subtitle }: {
  title: string; icon: string; people: AcademicPerson[]; isAdmin: boolean; canAdd: boolean; note?: string
  onAdd: () => void; onDelete: (p: AcademicPerson) => void; onResetPin: (p: AcademicPerson) => void
  subtitle: (p: AcademicPerson) => string
}) {
  return (
    <section className="academic-card">
      <div className="academic-card__head">
        <h3>{icon} {title} <span className="academic-count">{people.length}</span></h3>
        {isAdmin && canAdd && <Button size="sm" variant="primary" onClick={onAdd}>+ Agregar</Button>}
      </div>
      {note && <p className="hz-note">{note}</p>}
      {people.length === 0 ? (
        <p className="academic-empty">Aún no hay {title.toLowerCase()}.</p>
      ) : (
        <ul className="academic-list">
          {people.map((p) => (
            <li key={p.id} className="academic-list__item">
              <div className="academic-list__info">
                <strong>
                  {p.nombreCompleto}
                  {p.fromTurnos && <span className="hz-badge hz-badge--blue">Turnos</span>}
                  {p.hasPin === false && <span className="hz-badge hz-badge--amber" title="Aún no ha ingresado ni creado su PIN">Sin PIN</span>}
                </strong>
                <small>{subtitle(p)}{p.correo && !p.correo.endsWith('@klock.local') ? ` · ${p.correo}` : ''}</small>
              </div>
              {isAdmin && (
                <div style={{ display: 'flex', gap: '.25rem', flexShrink: 0 }}>
                  {p.hasPin && (
                    <button className="academic-icon-btn" title="Reiniciar PIN" aria-label={`Reiniciar PIN de ${p.nombreCompleto}`} onClick={() => onResetPin(p)}>🔑</button>
                  )}
                  {!p.fromTurnos && (
                    <button className="academic-icon-btn" title="Eliminar" aria-label={`Eliminar a ${p.nombreCompleto}`} onClick={() => onDelete(p)} style={{ color: '#dc2626' }}>🗑</button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
