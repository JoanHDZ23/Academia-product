import { failoverFetch } from './backend-failover'
import { READ_ONLY_MESSAGE, getAccessLevel, setAccessLevel, shouldBlockWrite } from './access-level'

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://ommex-backend.onrender.com/academia/api'

type ApiOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  token?: string
  body?: unknown
}

/** Dispara un evento global cuando el servidor devuelve 401. */
function dispatchSessionExpired() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ommex:session-expired'))
  }
}

export type SessionRole = 'admin' | 'supervisor' | 'docente' | 'estudiante'

export type LoginResponse = {
  token: string
  user: {
    id: string
    companyId: string
    nombreCompleto: string
    correo: string
    cargo: string
    role: SessionRole
    positionId?: string
    allowedModules: string[]
    permissionLevels?: Record<string, 'view' | 'edit' | 'full'>
  }
  /** Nivel de acceso a Horarios; ausente en servidores anteriores (= edición). */
  accessLevel?: 'view' | 'edit' | 'full'
}

export type EmbedLoginResponse = LoginResponse & {
  company: { id: string; nombre: string; externalId: string }
  embedRole: string
}

export type CompanyResponse = {
  id: string
  /** Empresa de turnos vinculada (los docentes salen de turnos). */
  externalId?: string
  nombre: string
  nit: string
  correo: string
  telefono?: string
  direccion?: string
  ciudad?: string
  tipo: 'academia'
  enabledModules?: string[]
  settings?: Record<string, unknown>
  activa: boolean
  createdAt: string
}

export type LocationResponse = {
  id: string
  companyId: string
  nombre: string
  direccion?: string
  latitud?: string
  longitud?: string
  radioTolerancia?: string
  descripcion?: string
  createdAt: string
}

// ── Tipos académicos ─────────────────────────────────────────────────────────

export type DiaSemana = 'lunes' | 'martes' | 'miercoles' | 'jueves' | 'viernes' | 'sabado' | 'domingo'

export type Parentesco = 'madre' | 'padre' | 'tutor' | 'abuelo' | 'hermano' | 'otro'

/** Acudiente del alumno (A5). `telefono` llega normalizado: solo dígitos con indicativo. */
export type Acudiente = {
  nombre: string
  parentesco?: Parentesco
  telefono?: string
  correo?: string
}

export type AcademicPerson = {
  id: string
  nombreCompleto: string
  tipoDocumento: string
  numeroDocumento: string
  correo: string
  telefono?: string
  role: 'docente' | 'estudiante' | 'admin'
  activa: boolean
  docente?: { codigo?: string; titulo?: string; especialidad?: string }
  estudiante?: {
    codigo?: string
    cursoId?: string
    fechaIngreso?: string
    /** AAAA-MM-DD */
    fechaNacimiento?: string
    acudiente?: Acudiente
  }
  createdAt: string
  /** Empleado que viene de turnos (sus datos se editan allá). */
  fromTurnos?: boolean
  /** Ya creó su PIN de ingreso. */
  hasPin?: boolean
}

export type SubjectResponse = {
  id: string
  companyId: string
  codigo: string
  nombre: string
  descripcion?: string
  categoria?: string
  creditos?: number
  horasAcademicas?: number
  activa: boolean
  createdAt: string
}

export type AcademicGroupTeacher = {
  docenteUserId: string
  docenteNombre: string
  subjectId: string
  subjectNombre: string
  categoria?: string
}

export type HorarioFranja = {
  dia: DiaSemana
  horaInicio: string
  horaFin: string
  docenteUserId: string
  docenteNombre?: string
  subjectId: string
  subjectNombre?: string
  categoria?: string
  ubicacionId?: string
  ubicacionNombre?: string
}

export type AcademicGroupResponse = {
  id: string
  companyId: string
  nombre: string
  codigo: string
  subjectId: string
  subjectNombre: string
  docenteUserId: string
  docenteNombre: string
  docentes?: AcademicGroupTeacher[]
  horario?: HorarioFranja[]
  estudianteUserIds: string[]
  ubicacionId?: string
  ubicacionNombre?: string
  diasSemana: DiaSemana[]
  horaInicio: string
  horaFin: string
  fechaInicio?: string
  fechaFin?: string
  activo: boolean
  createdAt: string
  updatedAt: string
}

export type ClassSessionResponse = {
  id: string
  companyId: string
  academicGroupId: string
  academicGroupNombre?: string
  subjectId: string
  subjectNombre?: string
  docenteUserId: string
  docenteNombre?: string
  fecha: string
  horaInicio: string
  horaFin?: string
  tema?: string
  estado: 'programada' | 'en_curso' | 'finalizada' | 'cancelada'
  esVirtual?: boolean
  asistenciaResumen?: {
    totalEstudiantes: number
    presentes: number
    ausentes: number
    tardanzas: number
    justificados: number
    porcentajeConfirmado: number
  }
  createdAt: string
}

export type AsistenciaEstado = 'presente' | 'ausente' | 'tardanza' | 'justificado' | 'excusa_pendiente'

export type StudentAttendanceLite = {
  id?: string
  estado: AsistenciaEstado
  horaIngreso?: string
  metodo?: string
  confirmadoPorDocente?: boolean
  confirmadoPorDocenteA?: string
  validacionIngreso?: string
  minutosTardanza?: number
  justificacionId?: string
} | null

export type SessionStudent = {
  userId: string
  nombreCompleto?: string
  codigo?: string
  /** Solo personal (A5). */
  telefono?: string
  acudiente?: Pick<Acudiente, 'nombre' | 'parentesco' | 'telefono'>
  asistencia: StudentAttendanceLite
}

export type SessionDetailResponse = ClassSessionResponse & {
  estudiantes: SessionStudent[]
}

/** POST /academic-attendance/docente/confirmar-estudiantes (A1). `resumen` y `omitidos` faltan en backends viejos. */
export type ConfirmAttendanceResponse = {
  success: boolean
  confirmados: number
  resumen?: NonNullable<ClassSessionResponse['asistenciaResumen']>
  omitidos?: Array<{ estudianteUserId: string; motivo: 'justificado' | 'confirmacion_mas_reciente' | 'no_pertenece_al_grupo' | string }>
}

export type QrTokenResponse = { token: string; payload: string; expiracion: string }

export type IngresoQrResponse = {
  success: boolean
  yaRegistrado?: boolean
  attendance?: StudentAttendanceLite
  session?: { id: string; nombre?: string; subject?: string; fecha?: string; horaInicio?: string }
  minutosTardanza?: number
  validacionIngreso?: string
}

export type InstitutionSettings = {
  requireBiometric?: boolean
  habilitarQrDinamico?: boolean
  requiereExcusaFormal?: boolean
  maxInasistenciaPorcentaje?: number
  alertaFaltasConsecutivas?: number
  timezone?: string
}

// ── A3: importación masiva ───────────────────────────────────────────────────

export type BulkPersonRow = {
  fila: number
  nombreCompleto?: string
  tipoDocumento?: string
  numeroDocumento?: string
  correo?: string
  telefono?: string
  codigo?: string
  fechaNacimiento?: string
  acudiente?: { nombre?: string; parentesco?: string; telefono?: string; correo?: string }
}

export type BulkImportResponse = {
  dryRun: boolean
  total: number
  validas: number
  existentes: number
  conError: number
  creados: number
  grupo: { id: string; nombre: string; agregados: number } | null
  filas: Array<{
    fila: number
    estado: 'valida' | 'creado' | 'existente' | 'error'
    userId?: string
    mensaje?: string
    errores?: Array<{ campo: string; mensaje: string }>
  }>
}

// ── A4: seguimiento ──────────────────────────────────────────────────────────

export type AttendanceAlert = {
  id: string
  tipo: string
  nivel: 'info' | 'warning' | 'critical'
  usuarioAfectadoId: string
  usuarioAfectadoNombre: string
  usuarioAfectadoRole: 'estudiante' | 'docente'
  subjectNombre?: string
  academicGroupId?: string
  sessionId?: string
  mensaje: string
  detalles?: { faltasConsecutivas?: number; ultimaFecha?: string } & Record<string, unknown>
  leida: boolean
  resuelta?: boolean
  createdAt: string
  acudiente?: Pick<Acudiente, 'nombre' | 'parentesco' | 'telefono'>
  telefono?: string
}

export type Justificacion = {
  id: string
  solicitanteUserId: string
  solicitanteNombre: string
  solicitanteRole: string
  tipo: 'medica' | 'institucional' | 'personal' | 'otra'
  motivo: string
  fechasAfectadas: string[]
  sessionIds?: string[]
  documentoUrl?: string
  estado: 'pendiente' | 'aprobada' | 'rechazada'
  respuesta?: string
  revisadoPorNombre?: string
  createdAt: string
  /** Falta en backends viejos. */
  puedoRevisar?: boolean
}

export type Semaforo = 'ok' | 'riesgo' | 'excedido' | 'sin_datos'

export type AttendanceSummaryStudent = {
  userId: string
  nombreCompleto?: string
  codigo?: string
  academicGroupIds: string[]
  totalSesiones: number
  presentes: number
  tardanzas: number
  justificados: number
  ausentes: number
  excusasPendientes: number
  porcentajeAsistencia: number | null
  porcentajeInasistencia: number | null
  semaforo: Semaforo
  acudiente?: { nombre: string; telefono?: string }
}

export type AttendanceSummaryResponse = {
  from: string
  to: string
  maxInasistenciaPorcentaje: number
  estudiantes: AttendanceSummaryStudent[]
}

export type PendingCheckinsResponse = {
  sesiones: Array<{
    sessionId: string
    fecha: string
    horaInicio: string
    subjectNombre?: string
    academicGroupNombre?: string
    registros: Array<{ attendanceId: string; estudianteUserId: string; estudianteNombre: string; horaIngreso?: string; metodo?: string }>
  }>
}

export type StudentPercentResponse = {
  userId: string
  totalSesiones: number
  presentes: number
  tardanzas: number
  justificados: number
  ausentes: number
  /** null = sin registros (backends viejos devolvían 0 con totalSesiones 1). */
  porcentajeAsistencia: number | null
  porcentajeAsistenciaEstricto: number | null
  porMateria: Array<{ subjectId: string; subjectNombre?: string; total: number; porcentajeAsistencia: number | null }>
}

export type InstructorSessionToday = {
  session: ClassSessionResponse
  instructorAttendance: unknown | null
  estudianteCount: number
}

export type AcademicNotification = {
  id: string
  tipo: 'clase_hoy' | 'clase_proxima' | 'por_confirmar' | 'alerta'
  nivel: 'info' | 'warning' | 'critical'
  titulo: string
  detalle: string
  fecha?: string
  hora?: string
  sessionId?: string
  createdAt: string
}

export type StudentTodaySession = {
  id: string
  subjectNombre?: string
  academicGroupNombre?: string
  docenteNombre?: string
  fecha: string
  horaInicio: string
  horaFin?: string
  estado: string
  esVirtual?: boolean
  sede: {
    id: string
    nombre: string
    direccion?: string
    latitud?: string
    longitud?: string
    radioTolerancia?: string
  } | null
  yaMarcoIngreso: boolean
  miEstado: string | null
}

export type UserInvitationDetailResponse = {
  token: string
  company: { id: string; nombre: string } | null
  academicGroup?: { id: string; nombre: string } | null
  cargo: string
  role: 'admin' | 'docente' | 'estudiante' | 'supervisor'
  status: 'pendiente' | 'completada' | 'cancelada'
  expiresAt?: string
}

export type DashboardSummaryResponse = {
  totalEstudiantes: number
  totalDocentes: number
  totalGrupos: number
  totalAsignaturas: number
  sesionesHoy: number
  alertasPendientes: number
  /** null = aún no hay registros de asistencia en las últimas 2 semanas. */
  porcentajeAsistencia: number | null
}

type ApiErrorPayload = { message?: string; code?: string }

/** Error del servidor con su código HTTP y, si lo trae, un `code` (p. ej. TOO_MANY_ATTEMPTS). */
export class ApiError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

/**
 * No se pudo hablar con el servidor (sin red o servidor dormido). Es un Error
 * normal (`instanceof Error`) con el mismo texto de antes; la cola offline del
 * pase de lista (A1) lo usa para decidir si guarda en el teléfono.
 */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NetworkError'
  }
}

/**
 * true si el servidor aún no tiene este endpoint (backend sin desplegar):
 * 404 de "ruta no encontrada", no un 404 de un recurso.
 */
export function isMissingEndpoint(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 404) return false
  return err.code === 'NOT_FOUND' || /^(Ruta no encontrada|Not Found|Cannot )/i.test(err.message)
}

/** Mensaje legible de un error de la API. */
export function errorMessage(err: unknown, fallback = 'No fue posible completar la solicitud.'): string {
  return err instanceof Error && err.message ? err.message : fallback
}

/** Respuesta de /auth/login: la sesión, o el paso que falta (PIN). */
export type LoginStepResponse =
  | (LoginResponse & { step?: undefined })
  | { step: 'pin' }
  | { step: 'create-pin'; nombre?: string }

export async function apiRequest<T>(path: string, options: ApiOptions = {}) {
  // Solo lectura: se bloquea antes de enviar (y antes de cualquier cola sin conexión).
  if (shouldBlockWrite(getAccessLevel(), options.method ?? 'GET', path)) {
    throw new ApiError(READ_ONLY_MESSAGE, 403, 'READ_ONLY')
  }
  let response: Response
  // failoverFetch: Render principal; si no responde, el alternativo.
  const doFetch = () => failoverFetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  try {
    response = await doFetch()
  } catch {
    await new Promise((r) => setTimeout(r, 3000))
    try {
      response = await doFetch()
    } catch {
      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine
      throw new NetworkError(isOffline
        ? 'Sin conexión a internet. Verifica tu red e intenta de nuevo.'
        : 'El servidor está iniciando, espera unos segundos e intenta de nuevo.')
    }
  }

  if (!response.ok) {
    let message = 'No fue posible completar la solicitud.'
    let code: string | undefined
    try {
      const errorPayload = (await response.json()) as ApiErrorPayload
      if (errorPayload.message) message = errorPayload.message
      code = errorPayload.code
    } catch {
      message = response.statusText || message
    }
    // El administrador cambió los permisos con la sesión abierta.
    if (response.status === 403 && code === 'READ_ONLY') { setAccessLevel('view'); message = READ_ONLY_MESSAGE }
    // En el ingreso un 401 es "documento o PIN incorrecto", no una sesión vencida.
    if (response.status === 401 && options.token) dispatchSessionExpired()
    throw new ApiError(message, response.status, code)
  }

  if (response.status === 204) return null as T
  return (await response.json()) as T
}

/** Tablero de publicaciones por grupo (GET/POST/PATCH/DELETE /board). */
export type BoardPostTipo = 'aviso' | 'tarea' | 'material' | 'cambio-horario'
export type BoardPostResponse = {
  id: string
  groupId: string
  groupNombre: string
  tipo: BoardPostTipo
  titulo: string
  contenido: string
  enlace?: string
  fechaLimite?: string
  fijado: boolean
  autorId: string
  autorNombre: string
  autorRole: string
  createdAt: string
  updatedAt: string
  puedeEditar: boolean
  puedeFijar: boolean
}
