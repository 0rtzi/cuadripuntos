// Qué hace cada petición de administración. Sin nada de Deno: se prueba en Vitest y lo usa también
// scripts/servidor-local.ts. No registra nada ni devuelve mensajes de dentro: solo códigos conocidos.

export type Accion =
  | { tipo: 'crear'; usuario: string; nombre: string; inicial: string; color: string; contrasena: string }
  | { tipo: 'dar_acceso'; id: string; contrasena: string }
  | { tipo: 'contrasena'; id: string; contrasena: string }
  | { tipo: 'bloquear'; id: string }
  | { tipo: 'desbloquear'; id: string }

/** Lo que hace falta de cada fila de admin_personas. */
export interface PersonaAdmin {
  id: string
  usuario: string
  activa: boolean
  admin: boolean
  con_acceso: boolean
}

export interface Datos {
  usuario: string
  nombre: string
  inicial: string
  color: string
}

/** Los fallos se lanzan como Error con el código de mensaje. */
export interface Deps {
  /** mi_perfil con la sesión de quien llama. */
  quienLlama(): Promise<{ id: string; admin: boolean }>
  /** admin_personas con la sesión de quien llama. */
  personas(): Promise<PersonaAdmin[]>
  crearCuenta(correo: string, contrasena: string): Promise<string>
  borrarCuenta(authId: string): Promise<void>
  cambiarContrasena(authId: string, contrasena: string): Promise<void>
  bloquearCuenta(authId: string, bloqueada: boolean): Promise<void>
  crearPersona(authId: string, datos: Datos): Promise<unknown>
  vincular(id: string, authId: string): Promise<unknown>
  /** srv_activar: devuelve la cuenta de la persona, o null si no tiene. */
  activar(id: string, activa: boolean): Promise<string | null>
}

// El mismo que DOMINIO_INTERNO en src/lib/correo.ts; una prueba comprueba que no se separen.
const DOMINIO = 'cuadripuntos.invalid'
const MINIMO_CONTRASENA = 8

const ESTADOS = new Map([
  ['SIN_ACCESO', 403],
  ['SOLO_ADMIN', 403],
  ['ACCION_NO_VALIDA', 400],
  ['DATOS_NO_VALIDOS', 400],
  ['CONTRASENA_CORTA', 400],
  ['CONTRASENA_DEBIL', 400],
  ['NO_A_TI', 400],
  ['NO_EXISTE', 400],
  ['SIN_CUENTA', 400],
  ['YA_TIENE_ACCESO', 400],
  ['USUARIO_OCUPADO', 400],
  ['COLOR_OCUPADO', 400],
])

const CAMPOS = new Map<string, string[]>([
  ['crear', ['usuario', 'nombre', 'inicial', 'color', 'contrasena']],
  ['dar_acceso', ['id', 'contrasena']],
  ['contrasena', ['id', 'contrasena']],
  ['bloquear', ['id']],
  ['desbloquear', ['id']],
])

// Solo la forma canónica: Postgres admite otras, y con ellas no se reconocería el identificador propio.
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function fallar(codigo: string): never {
  throw new Error(codigo)
}

/** Lo que llega por la red puede ser cualquier cosa: devuelve una acción bien formada y normalizada, o falla. */
function leer(cuerpo: unknown): Accion {
  const recibido = (typeof cuerpo === 'object' && cuerpo !== null ? cuerpo : {}) as Record<string, unknown>
  const campos = CAMPOS.get(String(recibido.tipo))
  if (!campos || campos.some((campo) => typeof recibido[campo] !== 'string')) fallar('ACCION_NO_VALIDA')
  const accion = { ...recibido } as Accion

  if (accion.tipo !== 'crear') {
    accion.id = accion.id.toLowerCase()
    if (!ID.test(accion.id)) fallar('ACCION_NO_VALIDA')
  } else {
    // Antes de abrir la cuenta; la base de datos vuelve a comprobarlo todo.
    accion.usuario = accion.usuario.trim().toLowerCase()
    accion.nombre = accion.nombre.trim()
    accion.inicial = accion.inicial.trim()
    accion.color = accion.color.trim().toLowerCase()
    const valen =
      /^[a-z0-9_-]{2,20}$/.test(accion.usuario) &&
      accion.nombre.length >= 1 &&
      [...accion.nombre].length <= 30 &&
      [...accion.inicial].length === 1 &&
      /^#[0-9a-f]{6}$/.test(accion.color)
    if (!valen) fallar('DATOS_NO_VALIDOS')
  }

  if ('contrasena' in accion && accion.contrasena.length < MINIMO_CONTRASENA) fallar('CONTRASENA_CORTA')
  return accion
}

/** Abre una cuenta y hace con ella lo que toque; si eso falla, la cuenta no se queda huérfana. */
async function conCuentaNueva(deps: Deps, usuario: string, contrasena: string, usar: (authId: string) => Promise<unknown>) {
  const authId = await deps.crearCuenta(`${usuario}@${DOMINIO}`, contrasena)
  try {
    await usar(authId)
  } catch (fallo) {
    // Si tampoco se puede borrar, importa el primer fallo.
    await deps.borrarCuenta(authId).catch(() => {})
    throw fallo
  }
}

async function hacer(accion: Accion, deps: Deps, yo: string) {
  if (accion.tipo === 'crear') {
    const { usuario, nombre, inicial, color, contrasena } = accion
    return conCuentaNueva(deps, usuario, contrasena, (authId) =>
      deps.crearPersona(authId, { usuario, nombre, inicial, color }),
    )
  }

  if (accion.tipo === 'bloquear' && accion.id === yo) fallar('NO_A_TI')
  const persona = (await deps.personas()).find((p) => p.id === accion.id) ?? fallar('NO_EXISTE')
  // srv_activar con el estado que ya tiene no cambia nada: sirve para saber su cuenta.
  const cuentaActual = async () => (await deps.activar(persona.id, persona.activa)) ?? fallar('SIN_CUENTA')

  switch (accion.tipo) {
    case 'dar_acceso':
      if (persona.con_acceso) fallar('YA_TIENE_ACCESO')
      return conCuentaNueva(deps, persona.usuario, accion.contrasena, (authId) => deps.vincular(persona.id, authId))

    case 'contrasena':
      if (!persona.con_acceso) fallar('SIN_CUENTA')
      return deps.cambiarContrasena(await cuentaActual(), accion.contrasena)

    case 'bloquear': {
      // Primero la base de datos, que corta el acceso al momento también a las sesiones abiertas.
      const authId = await deps.activar(persona.id, false)
      if (authId) await deps.bloquearCuenta(authId, true)
      return
    }

    case 'desbloquear': {
      // Al revés: si Auth falla sigue constando como bloqueada y se puede repetir.
      if (persona.con_acceso) await deps.bloquearCuenta(await cuentaActual(), false)
      await deps.activar(persona.id, true)
      return
    }
  }
}

export async function manejar(accion: Accion, deps: Deps): Promise<{ estado: number; cuerpo: object }> {
  try {
    const yo = await deps.quienLlama()
    if (!yo.admin) fallar('SOLO_ADMIN')
    await hacer(leer(accion), deps, yo.id)
    return { estado: 200, cuerpo: { ok: true } }
  } catch (fallo) {
    const codigo = fallo instanceof Error ? fallo.message : ''
    const estado = ESTADOS.get(codigo)
    return estado ? { estado, cuerpo: { error: codigo } } : { estado: 500, cuerpo: { error: 'DESCONOCIDO' } }
  }
}
