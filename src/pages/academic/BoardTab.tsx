import { CalendarClock, ExternalLink, Megaphone, Pencil, Pin, PinOff, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Modal } from '../../components'
import { apiRequest, type AcademicGroupResponse, type BoardPostResponse, type BoardPostTipo } from '../../lib/api'
import './board.css'

const TIPO_LABEL: Record<BoardPostTipo, string> = {
  aviso: 'Aviso',
  tarea: 'Tarea',
  material: 'Material',
  'cambio-horario': 'Cambio de horario',
}
const TIPOS = Object.keys(TIPO_LABEL) as BoardPostTipo[]

type Draft = { id?: string; groupId: string; tipo: BoardPostTipo; titulo: string; contenido: string; enlace: string; fechaLimite: string; fijado: boolean }
const emptyDraft = (groupId: string): Draft => ({ groupId, tipo: 'aviso', titulo: '', contenido: '', enlace: '', fechaLimite: '', fijado: false })

function when(iso: string): string {
  const d = new Date(iso)
  const mins = Math.round((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return 'ahora'
  if (mins < 60) return `hace ${mins} min`
  if (mins < 24 * 60) return `hace ${Math.round(mins / 60)} h`
  return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })
}

function dueLabel(fecha: string): { text: string; late: boolean } {
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const due = new Date(`${fecha}T00:00:00`)
  const days = Math.round((due.getTime() - today.getTime()) / 86400000)
  const date = due.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' })
  if (days < 0) return { text: `Venció el ${date}`, late: true }
  if (days === 0) return { text: 'Entrega hoy', late: false }
  if (days === 1) return { text: 'Entrega mañana', late: false }
  return { text: `Entrega el ${date}`, late: false }
}

/**
 * Tablero de publicaciones por grupo. Lo ven los integrantes de cada grupo;
 * publican el admin, la coordinación y los docentes del grupo.
 */
export default function BoardTab({ token, role, groups: givenGroups, notify, compact }: {
  token: string
  role: string
  groups?: AcademicGroupResponse[]
  notify: (k: 'success' | 'error', m: string) => void
  /** Vista del alumno: sin filtro si tiene un solo grupo y sin publicar. */
  compact?: boolean
}) {
  const canPostAny = role === 'admin' || role === 'supervisor' || role === 'docente'
  const [groups, setGroups] = useState<AcademicGroupResponse[]>(givenGroups ?? [])
  const [posts, setPosts] = useState<BoardPostResponse[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [filter, setFilter] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<BoardPostResponse | null>(null)

  useEffect(() => { if (givenGroups) setGroups(givenGroups) }, [givenGroups])
  useEffect(() => {
    if (givenGroups) return
    void apiRequest<AcademicGroupResponse[]>('/academic/groups', { token }).then(setGroups).catch(() => setGroups([]))
  }, [givenGroups, token])

  const load = useCallback(async () => {
    try {
      const q = filter ? `?groupId=${encodeURIComponent(filter)}` : ''
      setPosts(await apiRequest<BoardPostResponse[]>(`/board${q}`, { token }))
      setStatus('ready')
    } catch (err) {
      setStatus((s) => (s === 'ready' ? 'ready' : 'error'))
      notify('error', err instanceof Error ? err.message : 'No se pudo cargar el tablero.')
    }
  }, [filter, token, notify])
  useEffect(() => { void load() }, [load])

  const activeGroups = useMemo(() => groups.filter((g) => g.activo !== false), [groups])
  const showFilter = activeGroups.length > 1

  const save = async () => {
    if (!draft) return
    if (!draft.groupId) { notify('error', 'Elige el grupo.'); return }
    if (!draft.titulo.trim() || !draft.contenido.trim()) { notify('error', 'Escribe el título y el contenido.'); return }
    setBusy(true)
    try {
      const body = {
        tipo: draft.tipo, titulo: draft.titulo, contenido: draft.contenido,
        enlace: draft.enlace.trim(), fechaLimite: draft.tipo === 'tarea' ? draft.fechaLimite : '', fijado: draft.fijado,
      }
      if (draft.id) await apiRequest(`/board/${draft.id}`, { method: 'PATCH', token, body })
      else await apiRequest('/board', { method: 'POST', token, body: { ...body, groupId: draft.groupId } })
      notify('success', draft.id ? 'Publicación actualizada.' : 'Publicado en el tablero del grupo.')
      setDraft(null)
      await load()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'No se pudo publicar.')
    } finally { setBusy(false) }
  }

  const togglePin = async (p: BoardPostResponse) => {
    try {
      await apiRequest(`/board/${p.id}`, { method: 'PATCH', token, body: { fijado: !p.fijado } })
      await load()
    } catch (err) { notify('error', err instanceof Error ? err.message : 'No se pudo fijar.') }
  }

  const remove = async () => {
    if (!deleteTarget) return
    setBusy(true)
    try {
      await apiRequest(`/board/${deleteTarget.id}`, { method: 'DELETE', token })
      notify('success', 'Publicación eliminada.')
      setDeleteTarget(null)
      await load()
    } catch (err) { notify('error', err instanceof Error ? err.message : 'No se pudo eliminar.') } finally { setBusy(false) }
  }

  return (
    <section className={`board${compact ? ' board--compact' : ''}`}>
      <div className="board__head">
        <h3><Megaphone size={18} aria-hidden="true" />Tablero{!compact && <span className="academic-count">{posts.length}</span>}</h3>
        <div className="board__tools">
          {showFilter && (
            <select className="board__select" aria-label="Grupo" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">Todos los grupos</option>
              {activeGroups.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
            </select>
          )}
          {canPostAny && activeGroups.length > 0 && (
            <Button size="sm" variant="primary" onClick={() => setDraft(emptyDraft(filter || (activeGroups.length === 1 ? activeGroups[0].id : '')))}>+ Publicar</Button>
          )}
        </div>
      </div>

      {status === 'loading' && <p className="academic-empty">Cargando publicaciones…</p>}
      {status === 'error' && (
        <p className="academic-empty">No se pudo cargar el tablero. <button type="button" className="board__link" onClick={() => void load()}>Reintentar</button></p>
      )}
      {status === 'ready' && posts.length === 0 && (
        <p className="academic-empty">
          {canPostAny
            ? activeGroups.length ? 'Aún no hay publicaciones. Publica avisos, tareas o material para tus grupos.' : 'Crea un grupo para empezar a publicar.'
            : 'Tus docentes aún no han publicado nada en tus grupos.'}
        </p>
      )}

      <ul className="board__list">
        {posts.map((p) => {
          const due = p.tipo === 'tarea' && p.fechaLimite ? dueLabel(p.fechaLimite) : null
          return (
            <li key={p.id} className={`board-post board-post--${p.tipo}${p.fijado ? ' is-pinned' : ''}`}>
              <div className="board-post__meta">
                <span className={`board-chip board-chip--${p.tipo}`}>{TIPO_LABEL[p.tipo]}</span>
                {p.fijado && <span className="board-pin"><Pin size={12} aria-hidden="true" />Fijada</span>}
                {(showFilter || canPostAny) && <span className="board-post__group">{p.groupNombre}</span>}
              </div>
              <h4 className="board-post__title">{p.titulo}</h4>
              <p className="board-post__body">{p.contenido}</p>
              {(due || p.enlace) && (
                <div className="board-post__extra">
                  {due && <span className={`board-due${due.late ? ' is-late' : ''}`}><CalendarClock size={14} aria-hidden="true" />{due.text}</span>}
                  {p.enlace && <a href={p.enlace} target="_blank" rel="noreferrer noopener" className="board__link"><ExternalLink size={14} aria-hidden="true" />Abrir enlace</a>}
                </div>
              )}
              <div className="board-post__foot">
                <small>{p.autorNombre} · {when(p.createdAt)}{p.updatedAt !== p.createdAt ? ' · editada' : ''}</small>
                <span className="board-post__actions">
                  {p.puedeFijar && (
                    <button type="button" className="board-icon" onClick={() => void togglePin(p)} aria-label={p.fijado ? 'Desfijar' : 'Fijar arriba'} title={p.fijado ? 'Desfijar' : 'Fijar arriba'}>
                      {p.fijado ? <PinOff size={16} /> : <Pin size={16} />}
                    </button>
                  )}
                  {p.puedeEditar && (
                    <>
                      <button type="button" className="board-icon" aria-label="Editar" title="Editar"
                        onClick={() => setDraft({ id: p.id, groupId: p.groupId, tipo: p.tipo, titulo: p.titulo, contenido: p.contenido, enlace: p.enlace ?? '', fechaLimite: p.fechaLimite ?? '', fijado: p.fijado })}>
                        <Pencil size={16} />
                      </button>
                      <button type="button" className="board-icon board-icon--danger" aria-label="Eliminar" title="Eliminar" onClick={() => setDeleteTarget(p)}>
                        <Trash2 size={16} />
                      </button>
                    </>
                  )}
                </span>
              </div>
            </li>
          )
        })}
      </ul>

      <Modal open={draft !== null} title={draft?.id ? 'Editar publicación' : 'Nueva publicación'} onClose={() => setDraft(null)}>
        {draft && (
          <form className="board-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
            {!draft.id && (
              <label>
                <span>Grupo</span>
                <select value={draft.groupId} onChange={(e) => setDraft({ ...draft, groupId: e.target.value })} required>
                  <option value="">Elige el grupo…</option>
                  {activeGroups.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
                </select>
              </label>
            )}
            <div className="board-form__tipos" role="radiogroup" aria-label="Tipo de publicación">
              {TIPOS.map((t) => (
                <button key={t} type="button" role="radio" aria-checked={draft.tipo === t}
                  className={`board-chip board-chip--${t}${draft.tipo === t ? ' is-on' : ''}`} onClick={() => setDraft({ ...draft, tipo: t })}>
                  {TIPO_LABEL[t]}
                </button>
              ))}
            </div>
            <label>
              <span>Título</span>
              <input value={draft.titulo} maxLength={120} required placeholder="Ej. Examen del viernes"
                onChange={(e) => setDraft({ ...draft, titulo: e.target.value })} />
            </label>
            <label>
              <span>Contenido</span>
              <textarea value={draft.contenido} maxLength={4000} rows={5} required placeholder="Escribe el mensaje para el grupo"
                onChange={(e) => setDraft({ ...draft, contenido: e.target.value })} />
            </label>
            {draft.tipo === 'tarea' && (
              <label>
                <span>Fecha de entrega</span>
                <input type="date" value={draft.fechaLimite} onChange={(e) => setDraft({ ...draft, fechaLimite: e.target.value })} />
              </label>
            )}
            <label>
              <span>Enlace (opcional)</span>
              <input type="url" value={draft.enlace} placeholder="https://…" onChange={(e) => setDraft({ ...draft, enlace: e.target.value })} />
            </label>
            <label className="board-form__check">
              <input type="checkbox" checked={draft.fijado} onChange={(e) => setDraft({ ...draft, fijado: e.target.checked })} />
              <span>Fijar arriba del tablero</span>
            </label>
            <div className="academic-actions-end">
              <Button type="button" variant="ghost" onClick={() => setDraft(null)}>Cancelar</Button>
              <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Guardando…' : draft.id ? 'Guardar' : 'Publicar'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={deleteTarget !== null} title="Eliminar publicación" onClose={() => setDeleteTarget(null)}>
        <div className="academic-confirm">
          <p>¿Eliminar <strong>{deleteTarget?.titulo}</strong> del tablero?</p>
          <div className="academic-actions-end">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>Cancelar</Button>
            <Button variant="primary" disabled={busy} style={{ background: '#dc2626', borderColor: '#dc2626' }} onClick={() => void remove()}>Eliminar</Button>
          </div>
        </div>
      </Modal>
    </section>
  )
}
