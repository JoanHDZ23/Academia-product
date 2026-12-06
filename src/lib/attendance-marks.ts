/**
 * A1 — Lógica del pase de lista (pura, sin imports; se prueba con node --test).
 */
export type Mark = 'sin_marcar' | 'presente' | 'tardanza' | 'ausente' | 'justificado'

type AsistenciaLike = { estado?: string; horaIngreso?: string } | null | undefined

/** Estado inicial de una fila según lo que ya hay en el servidor. */
export function initialMark(a: AsistenciaLike): Mark {
  if (!a) return 'sin_marcar'
  if (a.estado === 'justificado') return 'justificado'
  if (a.estado === 'tardanza') return 'tardanza'
  if (a.estado === 'presente') return 'presente'
  if (a.estado === 'ausente') return 'ausente'
  // excusa_pendiente u otro: el docente decide.
  return a.horaIngreso ? 'presente' : 'sin_marcar'
}

/** Tocar la fila: sin marcar → presente → tardanza → ausente → presente. Justificado no cambia. */
export function nextMark(m: Mark): Mark {
  if (m === 'justificado') return m
  if (m === 'sin_marcar' || m === 'ausente') return 'presente'
  if (m === 'presente') return 'tardanza'
  return 'ausente'
}

/** "Todos presentes": a quien esté sin marcar o ausente; respeta tardanza y justificado. */
export function allPresent(marks: Record<string, Mark>): Record<string, Mark> {
  const out: Record<string, Mark> = {}
  for (const [k, v] of Object.entries(marks)) out[k] = v === 'sin_marcar' || v === 'ausente' ? 'presente' : v
  return out
}

export function countMarks(marks: Record<string, Mark>): Record<Mark, number> {
  const c: Record<Mark, number> = { sin_marcar: 0, presente: 0, tardanza: 0, ausente: 0, justificado: 0 }
  for (const v of Object.values(marks)) c[v]++
  return c
}

/** Cuerpo para el servidor: los justificados NO se envían; sin marcar se guarda como ausente. */
export function toConfirmaciones(marks: Record<string, Mark>): Array<{ estudianteUserId: string; estado: 'presente' | 'tardanza' | 'ausente' }> {
  return Object.entries(marks)
    .filter(([, v]) => v !== 'justificado')
    .map(([id, v]) => ({ estudianteUserId: id, estado: v === 'sin_marcar' ? 'ausente' : v as 'presente' | 'tardanza' | 'ausente' }))
}
