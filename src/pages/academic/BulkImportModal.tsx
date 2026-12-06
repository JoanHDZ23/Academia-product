import { useMemo, useState } from 'react'
import { Button } from '../../components'
import { apiRequest, errorMessage, isMissingEndpoint, NetworkError, type AcademicGroupResponse, type BulkImportResponse } from '../../lib/api'
import { parsePeopleText, templateCsv, type ParsedPerson } from '../../lib/people-import'
import { OfflineBanner, Sheet, useOnline, type ViewState } from './ui'
import type { Notify } from './shared'

type Paso = 'pegar' | 'revisar' | 'listo'
type Filtro = 'error' | 'existente' | 'valida' | 'todas'

/** Lee un CSV como UTF-8; si trae caracteres rotos, lo relee como Windows-1252 (Excel en Windows). */
async function readCsvFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  const utf8 = new TextDecoder('utf-8').decode(buf)
  if (!utf8.includes('�')) return utf8
  try { return new TextDecoder('windows-1252').decode(buf) } catch { return utf8 }
}

/**
 * A3 — Importar alumnos: Pegar (o subir CSV) → Revisar (dryRun) → Importar.
 * El parser solo convierte texto en filas; el servidor valida todo.
 */
export default function BulkImportModal({ token, groups, onClose, onDone, notify }: {
  token: string
  groups: AcademicGroupResponse[]
  onClose: () => void
  onDone: () => Promise<void> | void
  notify: Notify
}) {
  const online = useOnline()
  const [paso, setPaso] = useState<Paso>('pegar')
  const [texto, setTexto] = useState('')
  const [grupoId, setGrupoId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<BulkImportResponse | null>(null)
  const [resultado, setResultado] = useState<BulkImportResponse | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('error')

  const parsed = useMemo(() => (texto.trim() ? parsePeopleText(texto) : null), [texto])
  const porFila = useMemo(() => new Map<number, ParsedPerson>((parsed?.personas ?? []).map((p) => [p.fila, p])), [parsed])

  const enviar = async (dryRun: boolean) => {
    if (!parsed || parsed.personas.length === 0) { setError('Pega al menos una fila con nombre y documento.'); return }
    if (parsed.personas.length > 500) { setError(`Son ${parsed.personas.length} filas: el máximo es 500 por importación. Divide la lista.`); return }
    setBusy(true); setError(null)
    try {
      const res = await apiRequest<BulkImportResponse>('/academic/people/bulk', {
        method: 'POST', token,
        body: { dryRun, academicGroupId: grupoId || undefined, personas: parsed.personas },
      })
      if (dryRun) {
        setPreview(res)
        setFiltro(res.conError > 0 ? 'error' : res.existentes > 0 ? 'existente' : 'valida')
        setPaso('revisar')
      } else {
        setResultado(res)
        setPaso('listo')
        notify('success', `Importación lista: ${res.creados} alumno(s) creados.`)
        await onDone()
      }
    } catch (err) {
      // TEXTO
      if (isMissingEndpoint(err)) setError('El servidor todavía no tiene la importación masiva. Hay que actualizar el backend; mientras tanto, agrega los alumnos uno por uno.')
      else if (err instanceof NetworkError) setError('Sin conexión: la importación necesita internet. Tus datos siguen aquí; intenta de nuevo.')
      else setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    try {
      setTexto(await readCsvFile(file))
      setError(null)
    } catch {
      setError('No se pudo leer el archivo. Guárdalo como CSV (UTF-8) e intenta de nuevo.')
    }
  }

  const descargarPlantilla = () => {
    const blob = new Blob([templateCsv()], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'plantilla-alumnos.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const filas = (preview?.filas ?? []).filter((f) => filtro === 'todas' || f.estado === filtro)
  const importables = (preview?.validas ?? 0) + (grupoId ? preview?.existentes ?? 0 : 0)
  const viewState: ViewState = !online ? 'offline' : busy ? 'loading' : error ? 'error' : paso === 'pegar' && !texto.trim() ? 'empty' : 'ready'

  const footer = paso === 'pegar' ? (
    <>
      <span className="ac-sheet__foot-text" aria-live="polite">{parsed ? `${parsed.personas.length} fila(s) detectadas` : 'Pega tu lista o sube un CSV'}</span>
      <Button variant="ghost" onClick={onClose}>Cancelar</Button>
      <Button variant="primary" data-testid="bulk-preview" disabled={busy || !online || !parsed?.personas.length} onClick={() => void enviar(true)}>
        {busy ? 'Revisando…' : 'Revisar'}
      </Button>
    </>
  ) : paso === 'revisar' ? (
    <>
      <span className="ac-sheet__foot-text" aria-live="polite">
        {preview?.conError ? `${preview.conError} fila(s) con error no se importarán.` : 'Todo listo para importar.'}
      </span>
      <Button variant="ghost" onClick={() => setPaso('pegar')}>Volver a pegar</Button>
      <Button variant="primary" data-testid="bulk-import" disabled={busy || !online || importables === 0} onClick={() => void enviar(false)}>
        {busy ? 'Importando…' : `Importar ${preview?.validas ?? 0}`}
      </Button>
    </>
  ) : (
    <Button variant="primary" onClick={onClose}>Cerrar</Button>
  )

  return (
    <Sheet open title="Importar alumnos" subtitle="Desde Excel, Google Sheets o un archivo CSV" onClose={onClose} footer={footer} testId="bulk-import-sheet" dataState={viewState}>
      <ol className="ac-steps" aria-label="Pasos">
        <li aria-current={paso === 'pegar' ? 'step' : undefined}>1. Pegar</li>
        <li aria-current={paso === 'revisar' ? 'step' : undefined}>2. Revisar</li>
        <li aria-current={paso === 'listo' ? 'step' : undefined}>3. Importar</li>
      </ol>
      {!online && <OfflineBanner>La importación necesita internet.</OfflineBanner>}
      {error && <div className="ac-banner ac-banner--error" role="alert">{error}</div>}

      {paso === 'pegar' && (
        <>
          {/* TEXTO */}
          <p className="hz-note">
            En Excel o Google Sheets selecciona las columnas <strong>con los encabezados</strong> (Nombre, Documento, Acudiente, Teléfono acudiente…), copia y pega aquí.
            Solo el nombre y el documento son obligatorios.
          </p>
          <label className="ac-field ac-field--full">
            <span>Lista de alumnos</span>
            <textarea className="ac-import__text" data-testid="bulk-text" value={texto} onChange={(e) => setTexto(e.target.value)}
              placeholder={'Nombre completo\tDocumento\tAcudiente\tTeléfono acudiente\nAna Ruiz\t1020304050\tMarta Ruiz\t3004445566'} spellCheck={false} />
          </label>
          <div className="ac-toolbar">
            <label className="button button--secondary button--sm">
              Subir CSV
              <input type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
            <Button size="sm" variant="ghost" onClick={descargarPlantilla}>Descargar plantilla</Button>
          </div>
          {parsed && parsed.avisos.map((a) => <p key={a} className="ac-import__warn">⚠️ {a}</p>)}
          <label className="ac-field">
            <span>Agregar a un grupo (opcional)</span>
            <select value={grupoId} onChange={(e) => setGrupoId(e.target.value)}>
              <option value="">Sin grupo</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
            </select>
          </label>
        </>
      )}

      {paso === 'revisar' && preview && (
        <>
          <div className="ac-import__stats" aria-live="polite">
            <span className="ac-chip ac-chip--ok">{preview.validas} nuevos</span>
            <span className="ac-chip ac-chip--pending">{preview.existentes} ya existen</span>
            <span className="ac-chip ac-chip--danger">{preview.conError} con error</span>
            {preview.grupo && <span className="ac-chip">Grupo {preview.grupo.nombre}</span>}
          </div>
          {preview.existentes > 0 && (
            <p className="ac-import__warn">Los que ya existen no se modifican{grupoId ? '; se agregarán al grupo elegido.' : '.'}</p>
          )}
          <div className="ac-seg" role="group" aria-label="Filtrar filas">
            {([['error', `Con error (${preview.conError})`], ['existente', `Existentes (${preview.existentes})`], ['valida', `Válidas (${preview.validas})`], ['todas', 'Todas']] as Array<[Filtro, string]>).map(([k, label]) => (
              <button key={k} type="button" className="ac-seg__btn" aria-pressed={filtro === k} onClick={() => setFiltro(k)}>{label}</button>
            ))}
          </div>
          <ul className="ac-list ac-import__rows">
            {filas.length === 0 && <li className="ac-item"><span className="ac-item__meta">No hay filas en este filtro.</span></li>}
            {filas.map((f) => {
              const p = porFila.get(f.fila)
              return (
                <li key={f.fila} className={`ac-item${f.estado === 'error' ? ' ac-item--critical' : ''}`}>
                  <div className="ac-item__main">
                    <span className="ac-item__title">Fila {f.fila} · {p?.nombreCompleto || '(sin nombre)'}</span>
                    <span className="ac-item__meta">{p?.numeroDocumento || 'sin documento'}{p?.acudiente?.nombre ? ` · Acudiente: ${p.acudiente.nombre}` : ''}</span>
                    {f.errores?.map((e) => <span key={e.campo + e.mensaje} className="ac-item__meta" style={{ color: 'var(--hz-danger)' }}>• {e.mensaje}</span>)}
                    {f.mensaje && <span className="ac-item__meta">{f.mensaje}</span>}
                  </div>
                  <span className={`ac-chip ${f.estado === 'error' ? 'ac-chip--danger' : f.estado === 'existente' ? 'ac-chip--pending' : 'ac-chip--ok'}`}>
                    {f.estado === 'error' ? 'Error' : f.estado === 'existente' ? 'Ya existe' : 'Nuevo'}
                  </span>
                </li>
              )
            })}
          </ul>
          {preview.conError > 0 && <p className="hz-note">Corrige las filas con error en tu Excel y vuelve a pegar la lista: los que ya se importaron aparecerán como “ya existen”.</p>}
        </>
      )}

      {paso === 'listo' && resultado && (
        <div className="ac-state" role="status">
          <span className="ac-state__icon" aria-hidden="true">✅</span>
          <p className="ac-state__title">{resultado.creados} alumno(s) creados</p>
          <p className="ac-state__text">
            {resultado.existentes} ya existían · {resultado.conError} con error
            {resultado.grupo ? ` · ${resultado.grupo.agregados} agregados a ${resultado.grupo.nombre}` : ''}
          </p>
          <p className="ac-state__text">Entran con su documento y crean su PIN la primera vez.</p>
        </div>
      )}
    </Sheet>
  )
}
