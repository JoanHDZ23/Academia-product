/**
 * A5 — Aviso al acudiente por WhatsApp con enlaces wa.me (persona por persona).
 *
 * Safari/iOS: el enlace se arma ANTES del clic y se pinta como <a href target="_blank">.
 * Nunca window.open() después de un await: Safari lo bloquea como ventana emergente.
 */

/**
 * Copia de la regla del backend (lib/student-contact.ts) para teléfonos antiguos del
 * alumno que no se guardaron normalizados.
 *  - 10 dígitos que empiezan por 3 → "57" + número. 12 que empiezan por 57 → igual.
 *  - Con "+": de 8 a 15 dígitos. Otro caso → null.
 */
export function normalizePhone(input: unknown): string | null {
  const raw = String(input ?? '').trim()
  if (!raw) return null
  const digits = raw.replace(/\D/g, '')
  if (raw.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? digits : null
  if (digits.length === 10 && digits.startsWith('3')) return `57${digits}`
  if (digits.length === 12 && digits.startsWith('57')) return digits
  return null
}

export function waLink(phone: string | null | undefined, text: string): string | null {
  const digits = normalizePhone(phone ?? '') ?? (phone && /^\d{8,15}$/.test(phone) ? phone : null)
  if (!digits) return null
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

const primerNombre = (s?: string) => (s ?? '').trim().split(/\s+/)[0] ?? ''

// TEXTO: plantillas de WhatsApp (revisar con la institución).
export function textoAusencia(p: { acudiente?: string; institucion?: string; alumno?: string; fecha: string; materia?: string; hora?: string }): string {
  const saludo = p.acudiente ? `Hola ${primerNombre(p.acudiente)}` : 'Hola'
  const inst = p.institucion ? `, le escribimos de ${p.institucion}` : ''
  const clase = p.materia ? ` a ${p.materia}${p.hora ? ` (${p.hora})` : ''}` : ''
  return `${saludo}${inst}. ${p.alumno ?? 'El estudiante'} no asistió hoy ${p.fecha}${clase}. Si hubo un motivo, puede responder este mensaje.`
}

export function textoAlerta(p: { acudiente?: string; institucion?: string; alumno?: string; faltas?: number }): string {
  const saludo = p.acudiente ? `Hola ${primerNombre(p.acudiente)}` : 'Hola'
  const inst = p.institucion ? ` en ${p.institucion}` : ''
  const n = p.faltas ? `${p.faltas} faltas seguidas` : 'varias faltas seguidas'
  return `${saludo}, ${p.alumno ?? 'el estudiante'} completa ${n}${inst}. ¿Podemos hablar?`
}

/** Nombre de la institución guardado al iniciar sesión, si existe. */
export function institutionName(): string {
  try {
    const raw = localStorage.getItem('academia:institution-name')
    return raw ?? ''
  } catch { return '' }
}

/** Mensaje al acudiente desde Seguimiento ▸ Asistencia. */
export function textoAsistencia(p: { acudiente?: string; institucion?: string; alumno?: string; porcentaje?: string; dias?: number }): string {
  const saludo = p.acudiente ? `Hola ${primerNombre(p.acudiente)}` : 'Hola'
  const inst = p.institucion ? `, le escribimos de ${p.institucion}` : ''
  const periodo = p.dias ? ` en los últimos ${p.dias} días` : ''
  const pct = p.porcentaje && p.porcentaje !== '—' ? ` es de ${p.porcentaje}` : ' necesita atención'
  return `${saludo}${inst}. La asistencia de ${p.alumno ?? 'el estudiante'}${periodo}${pct}. ¿Podemos hablar?`
}
