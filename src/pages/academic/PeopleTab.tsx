import { FileSpreadsheet, GraduationCap, KeyRound, Pencil, Plus, Presentation, Search, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, Modal } from '../../components'
import { apiRequest, type AcademicGroupResponse, type AcademicPerson, type CompanyResponse } from '../../lib/api'
import BulkImportModal from './BulkImportModal'
import PersonFormModal from './PersonFormModal'
import { Skeleton, StateBlock, type ViewState } from './ui'

// ── Pestaña: Personas (docentes y alumnos) ────────────────────────────────────
export default function PeopleTab({ token, isAdmin, docentes, estudiantes, reload, notify, status = 'ready', loadError, groups = [], reloadGroups }: {
  token: string; isAdmin: boolean; docentes: AcademicPerson[]; estudiantes: AcademicPerson[]
  reload: () => Promise<void>; notify: (k: 'success' | 'error', m: string) => void
  /** Estado de la carga de personas (lo maneja AcademicPage). */
  status?: 'loading' | 'error' | 'ready'; loadError?: string | null
  /** Para agregar los importados a un grupo (A3). */
  groups?: AcademicGroupResponse[]; reloadGroups?: () => Promise<void>
}) {
  const [importing, setImporting] = useState(false)
  const [form, setForm] = useState<{ role: 'docente' | 'estudiante'; person: AcademicPerson | null } | null>(null)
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

  const viewState: ViewState = status === 'loading' ? 'loading'
    : status === 'error' ? 'error'
    : docentes.length + estudiantes.length === 0 ? 'empty' : 'ready'

  if (status === 'loading') {
    return <div className="ac-view" data-state="loading" aria-busy="true"><Skeleton rows={6} /></div>
  }
  if (status === 'error') {
    return (
      <div className="ac-view" data-state="error">
        {/* TEXTO */}
        <StateBlock kind="error" title="No se pudieron cargar las personas" text={loadError ?? undefined}
          action={<Button size="sm" variant="primary" onClick={() => void reload()}>Reintentar</Button>} />
      </div>
    )
  }

  return (
    <div className="academic-grid-2" data-state={viewState}>
      <PeopleColumn
        title="Docentes" icon={<Presentation size={20} aria-hidden="true" />} people={docentes} isAdmin={isAdmin}
        canAdd={!linkedToTurnos}
        note={linkedToTurnos ? 'Los docentes son los empleados de turnos: créalos o desactívalos en turnos y se actualizan aquí.' : undefined}
        onAdd={() => setForm({ role: 'docente', person: null })} onEdit={(p) => setForm({ role: 'docente', person: p })}
        onDelete={setDeleteTarget} onResetPin={(p) => void resetPin(p)}
        subtitle={(p) => p.docente?.especialidad || 'Sin especialidad'}
      />
      <PeopleColumn
        title="Alumnos" icon={<GraduationCap size={20} aria-hidden="true" />} people={estudiantes} isAdmin={isAdmin} canAdd
        note="Los alumnos solo existen en Horarios. Ingresan por el enlace del proyecto con su documento y un PIN que crean la primera vez."
        onAdd={() => setForm({ role: 'estudiante', person: null })} onEdit={(p) => setForm({ role: 'estudiante', person: p })}
        onDelete={setDeleteTarget} onResetPin={(p) => void resetPin(p)}
        subtitle={(p) => [p.estudiante?.codigo ? `Código: ${p.estudiante.codigo}` : p.numeroDocumento, p.estudiante?.acudiente ? `Acudiente: ${p.estudiante.acudiente.nombre}` : ''].filter(Boolean).join(' · ')}
        emptyText="Aún no hay alumnos. Importa tu lista desde Excel o agrégalos uno por uno."
        extraActions={isAdmin ? <Button size="sm" variant="secondary" className="ac-btn" data-testid="bulk-open" onClick={() => setImporting(true)}><FileSpreadsheet size={16} aria-hidden="true" />Importar Excel</Button> : undefined}
      />

      {importing && (
        <BulkImportModal
          token={token} groups={groups} notify={notify}
          onClose={() => setImporting(false)}
          onDone={async () => { await reload(); await reloadGroups?.() }}
        />
      )}

      {form && (
        <PersonFormModal
          token={token} role={form.role} person={form.person} notify={notify}
          onClose={() => setForm(null)} onSaved={reload}
        />
      )}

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

function PeopleColumn({ title, icon, people, isAdmin, canAdd, note, onAdd, onEdit, onDelete, onResetPin, subtitle, emptyText, extraActions }: {
  title: string; icon: ReactNode; people: AcademicPerson[]; isAdmin: boolean; canAdd: boolean; note?: string
  onAdd: () => void; onEdit: (p: AcademicPerson) => void; onDelete: (p: AcademicPerson) => void; onResetPin: (p: AcademicPerson) => void
  subtitle: (p: AcademicPerson) => string; emptyText?: string; extraActions?: ReactNode
}) {
  const [q, setQ] = useState('')
  const query = q.trim().toLowerCase()
  const visibles = query
    ? people.filter((p) => `${p.nombreCompleto} ${p.numeroDocumento} ${p.estudiante?.codigo ?? ''}`.toLowerCase().includes(query))
    : people
  return (
    <section className="academic-card">
      <div className="academic-card__head ac-people-head">
        <h3>{icon}{title} <span className="academic-count">{people.length}</span></h3>
        <div className="ac-toolbar ac-people-head__actions">
          {extraActions}
          {isAdmin && canAdd && <Button size="sm" variant="primary" className="ac-btn" onClick={onAdd}><Plus size={16} aria-hidden="true" />Agregar</Button>}
        </div>
      </div>
      {note && <p className="hz-note">{note}</p>}
      {people.length > 12 && (
        <label className="ac-search" style={{ marginBottom: '.6rem' }}>
          <Search size={18} aria-hidden="true" />
          <input className="ac-att__search" type="search" placeholder={`Buscar en ${title.toLowerCase()}…`} aria-label={`Buscar en ${title.toLowerCase()}`} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      )}
      {people.length === 0 ? (
        <StateBlock icon={icon} title={`Aún no hay ${title.toLowerCase()}.`} text={emptyText} />
      ) : (
        <ul className="academic-list">
          {visibles.map((p) => (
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
                <div className="ac-icon-actions">
                  <button type="button" className="ac-icon-btn" title="Editar" aria-label={`Editar a ${p.nombreCompleto}`} data-testid="person-edit" onClick={() => onEdit(p)}><Pencil size={18} aria-hidden="true" /></button>
                  {p.hasPin && (
                    <button type="button" className="ac-icon-btn" title="Reiniciar PIN" aria-label={`Reiniciar PIN de ${p.nombreCompleto}`} onClick={() => onResetPin(p)}><KeyRound size={18} aria-hidden="true" /></button>
                  )}
                  {!p.fromTurnos && (
                    <button type="button" className="ac-icon-btn ac-icon-btn--danger" title="Eliminar" aria-label={`Eliminar a ${p.nombreCompleto}`} onClick={() => onDelete(p)}><Trash2 size={18} aria-hidden="true" /></button>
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
