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
  /** La cuenta con exactamente ese correo, o null. */
  buscarCuenta(correo: string): Promise<string | null>
  /** srv_cuenta_sin_persona: si no es de ninguna persona. */
  sinPersona(authId: string): Promise<boolean>
  cambiarContrasena(authId: string, contrasena: string): Promise<void>
  bloquearCuenta(authId: string, bloqueada: boolean): Promise<void>
  crearPersona(authId: string, datos: Datos): Promise<unknown>
  vincular(id: string, authId: string): Promise<unknown>
  /** srv_cuenta: la cuenta de la persona, o null si no tiene. */
  cuentaDe(id: string): Promise<string | null>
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
  ['CUENTA_A_MEDIAS', 400],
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

/** Borrar no tiene vuelta: solo si la base de datos dice en este momento, y sin dudas, que no es de nadie. */
async function borrarSiEsDeNadie(deps: Deps, authId: string): Promise<boolean> {
  const libre: unknown = await deps.sinPersona(authId)
  if (libre === false) return false
  if (libre !== true) fallar('CUENTA_A_MEDIAS')
  await deps.borrarCuenta(authId)
  return true
}

/**
 * Si el correo ya está en Auth sin ser de nadie (un alta que se quedó a medias), borra esa cuenta y lo intenta una
 * vez más.
 */
async function abrirCuenta(deps: Deps, correo: string, contrasena: string): Promise<string> {
  try {
    return await deps.crearCuenta(correo, contrasena)
  } catch (fallo) {
    if (!(fallo instanceof Error && fallo.message === 'USUARIO_OCUPADO')) throw fallo
    const borrada = await deps
      .buscarCuenta(correo)
      .then((anterior) => borrarSiEsDeNadie(deps, anterior ?? fallar('CUENTA_A_MEDIAS')))
      .catch(() => fallar('CUENTA_A_MEDIAS'))
    // No se ha borrado porque es de alguien: el usuario está ocupado de verdad.
    if (!borrada) throw fallo
    return deps.crearCuenta(correo, contrasena)
  }
}

/** Abre una cuenta y hace con ella lo que toque; si eso falla, la cuenta no se queda huérfana. */
async function conCuentaNueva(deps: Deps, usuario: string, contrasena: string, usar: (authId: string) => Promise<unknown>) {
  const authId = await abrirCuenta(deps, `${usuario}@${DOMINIO}`, contrasena)
  try {
    await usar(authId)
  } catch (fallo) {
    // Si tampoco se puede borrar, importa el primer fallo; la recogerá el siguiente intento.
    await borrarSiEsDeNadie(deps, authId).catch(() => false)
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
  const cuentaActual = async () => (await deps.cuentaDe(persona.id)) ?? fallar('SIN_CUENTA')

  switch (accion.tipo) {
    case 'dar_acceso':
      if (persona.con_acceso) fallar('YA_TIENE_ACCESO')
      return conCuentaNueva(deps, persona.usuario, accion.contrasena, (authId) => deps.vincular(persona.id, authId))

    case 'contrasena':
      if (!persona.con_acceso) fallar('SIN_CUENTA')
      return deps.cambiarContrasena(await cuentaActual(), accion.contrasena)

    case 'bloquear': {
      // Primero la base de datos, que corta el acceso al momento también a las sesiones abiertas. Si después falla Auth,
      // se puede repetir: a quien ya está bloqueado le vuelve a pasar lo mismo.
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
