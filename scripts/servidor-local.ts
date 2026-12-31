// Supabase de mentira para probar la web en el navegador. SOLO DESARROLLO: datos inventados y en memoria, tokens sin
// firmar y únicamente lo que usan aquí supabase-js y comprobar-secreto.mjs. Arranca con las migraciones reales:
// `npm run servidor`.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { DOMINIO_INTERNO } from '../src/lib/correo.ts'
import { manejar, type Accion, type Deps } from '../supabase/functions/admin-usuarios/logica.ts'
import { crearBd } from '../tests/bd/bd.ts'

const PUERTO = Number(process.env.CUADRIPUNTOS_PUERTO ?? 54321)
// La misma para todas las personas inventadas. No sirve para nada fuera de este servidor.
const CONTRASENA_LOCAL = 'cuadros-y-puntos'
const SEGUNDOS = 3600

const bd = await crearBd()
const ahora = process.env.CUADRIPUNTOS_AHORA
if (ahora) await bd.fijarAhora(ahora)

// Las cuentas de Auth: auth.users lleva su correo; lo demás, en memoria. Todo va por identificador de cuenta.
await bd.sql(`update auth.users u set email = p.usuario || $1 from privado.persona p where p.auth_id = u.id`, [
  `@${DOMINIO_INTERNO}`,
])
const contrasenas = new Map<string, string>()
const vetadas = new Set<string>()
// Cada entrada lleva el identificador de su sesión, que se conserva al renovar.
const accesos = new Map<string, { cuenta: string; sesion: string; caduca: number }>()
const renovaciones = new Map<string, { cuenta: string; sesion: string }>()

class Fallo extends Error {
  estado: number
  cuerpo: object
  constructor(estado: number, cuerpo: object) {
    super()
    this.estado = estado
    this.cuerpo = cuerpo
  }
}

const falloAuth = (estado: number, codigo: string, texto: string) =>
  new Fallo(estado, { code: estado, error_code: codigo, msg: texto })

async function cuentaDe(correo: string): Promise<string | undefined> {
  const [fila] = await bd.sql<{ id: string }>('select id from auth.users where email = $1', [correo])
  return fila?.id
}

async function datosDe(cuenta: string) {
  const [fila] = await bd.sql<{ email: string }>('select email from auth.users where id = $1', [cuenta])
  if (!fila) throw falloAuth(403, 'user_not_found', 'User not found')
  return {
    id: cuenta,
    aud: 'authenticated',
    role: 'authenticated',
    email: fila.email,
    app_metadata: {},
    user_metadata: {},
    created_at: '2027-01-01T00:00:00Z',
  }
}

async function abrirSesion(cuenta: string, sesion: string = crypto.randomUUID()) {
  if (vetadas.has(cuenta)) throw falloAuth(400, 'user_banned', 'User is banned')
  const user = await datosDe(cuenta)
  const caduca = Math.floor(Date.now() / 1000) + SEGUNDOS
  const parte = (datos: object) => Buffer.from(JSON.stringify(datos)).toString('base64url')
  const acceso = [
    parte({ alg: 'HS256', typ: 'JWT' }),
    parte({ sub: cuenta, role: 'authenticated', session_id: sesion, exp: caduca, jti: crypto.randomUUID() }),
    // No firma nada, pero tiene que ser base64url válido: supabase-js decodifica el token antes de usarlo.
    Buffer.from('sin firma').toString('base64url'),
  ].join('.')
  const renovacion = crypto.randomUUID()
  accesos.set(acceso, { cuenta, sesion, caduca })
  renovaciones.set(renovacion, { cuenta, sesion })
  return {
    access_token: acceso,
    token_type: 'bearer',
    expires_in: SEGUNDOS,
    expires_at: caduca,
    refresh_token: renovacion,
    user,
  }
}

/** Cierra las sesiones de una cuenta, salvo la que se diga. */
function cerrarSesiones(cuenta: string, salvo?: string) {
  for (const mapa of [accesos, renovaciones]) {
    for (const [token, abierta] of mapa) if (abierta.cuenta === cuenta && abierta.sesion !== salvo) mapa.delete(token)
  }
}

const portador = (peticion: IncomingMessage) => peticion.headers.authorization?.replace(/^Bearer /, '') ?? ''

/** La cuenta que firma la petición, o ninguna si solo trae la clave publicable. */
function quien(peticion: IncomingMessage): string | null {
  const token = portador(peticion)
  if (!token.includes('.')) return null
  const sesion = accesos.get(token)
  if (!sesion || sesion.caduca < Date.now() / 1000) {
    throw new Fallo(401, { code: 'PGRST301', message: 'JWT expired', details: null, hint: null })
  }
  return sesion.cuenta
}

function quienObligado(peticion: IncomingMessage): string {
  const cuenta = quien(peticion)
  if (!cuenta) throw falloAuth(401, 'no_authorization', 'Falta la sesión')
  return cuenta
}

async function llamarFuncion(peticion: IncomingMessage, funcion: string, args: Record<string, unknown>) {
  const cuenta = quien(peticion)
  // Los nombres acaban dentro del SQL: solo identificadores.
  if (![funcion, ...Object.keys(args)].every((nombre) => /^[a-z_][a-z0-9_]*$/.test(nombre))) {
    throw new Fallo(404, { code: 'PGRST202', message: 'Función desconocida', details: null, hint: null })
  }
  try {
    return await bd.cuenta(cuenta).rpc(funcion, args)
  } catch (error) {
    const { code, message, detail, hint } = error as { code?: string; message: string; detail?: string; hint?: string }
    const estado = code === '42501' ? (cuenta ? 403 : 401) : code === '42883' ? 404 : 400
    throw new Fallo(estado, { code, message, details: detail ?? null, hint: hint ?? null })
  }
}

// Lo que index.ts hace con supabaseAdmin, hecho aquí sobre las cuentas inventadas. Las decisiones son las de verdad.
async function administrar(cuenta: string, accion: Accion) {
  const sesion = bd.cuenta(cuenta)
  const servicio = bd.servicio()
  const deps: Deps = {
    quienLlama: () => sesion.rpc('mi_perfil'),
    personas: () => sesion.rpc('admin_personas'),
    crearCuenta: async (correo, contrasena) => {
      if (await cuentaDe(correo)) throw new Error('USUARIO_OCUPADO')
      const id = crypto.randomUUID()
      await bd.sql('insert into auth.users(id, email) values ($1, $2)', [id, correo])
      contrasenas.set(id, contrasena)
      return id
    },
    borrarCuenta: async (id) => {
      await bd.sql('delete from auth.users where id = $1', [id])
      cerrarSesiones(id)
    },
    buscarCuenta: async (correo) => (await cuentaDe(correo)) ?? null,
    sinPersona: (authId) => servicio.rpc('srv_cuenta_sin_persona', { p_auth_id: authId }),
    // Como Auth: si la cambia quien administra, se cierran todas las sesiones de la persona.
    cambiarContrasena: async (id, contrasena) => {
      contrasenas.set(id, contrasena)
      cerrarSesiones(id)
    },
    bloquearCuenta: async (id, vetar) => void (vetar ? vetadas.add(id) : vetadas.delete(id)),
    crearPersona: (authId, { usuario, nombre, inicial, color }) =>
      servicio.rpc('srv_crear_persona', {
        p_auth_id: authId,
        p_usuario: usuario,
        p_nombre: nombre,
        p_inicial: inicial,
        p_color: color,
      }),
    vincular: (id, authId) => servicio.rpc('srv_vincular', { p_id: id, p_auth_id: authId }),
    cuentaDe: (id) => servicio.rpc('srv_cuenta', { p_id: id }),
    activar: (id, activa) => servicio.rpc('srv_activar', { p_id: id, p_activa: activa }),
  }
  return manejar(accion, deps)
}

// Devuelve el cuerpo de la respuesta; `undefined` es «sin contenido».
async function atender(peticion: IncomingMessage, url: URL, cuerpo: Record<string, unknown>): Promise<unknown> {
  const ruta = `${peticion.method} ${url.pathname}`

  if (ruta === 'POST /auth/v1/token') {
    if (url.searchParams.get('grant_type') === 'refresh_token') {
      const anterior = renovaciones.get(String(cuerpo.refresh_token))
      if (!anterior) throw falloAuth(400, 'refresh_token_not_found', 'Invalid Refresh Token')
      const sesion = await abrirSesion(anterior.cuenta, anterior.sesion)
      renovaciones.delete(String(cuerpo.refresh_token))
      return sesion
    }
    const cuenta = await cuentaDe(String(cuerpo.email))
    if (!cuenta || cuerpo.password !== (contrasenas.get(cuenta) ?? CONTRASENA_LOCAL)) {
      throw falloAuth(400, 'invalid_credentials', 'Invalid login credentials')
    }
    return abrirSesion(cuenta)
  }

  if (ruta === 'GET /auth/v1/user') return datosDe(quienObligado(peticion))

  if (ruta === 'PUT /auth/v1/user') {
    const cuenta = quienObligado(peticion)
    if (typeof cuerpo.password === 'string') {
      if (cuerpo.password === (contrasenas.get(cuenta) ?? CONTRASENA_LOCAL)) {
        throw falloAuth(422, 'same_password', 'New password should be different from the old password.')
      }
      contrasenas.set(cuenta, cuerpo.password)
      // Como Auth: se cierran todas las demás sesiones de la persona, pero no la que lo pide.
      cerrarSesiones(cuenta, accesos.get(portador(peticion))!.sesion)
    }
    return datosDe(cuenta)
  }

  if (ruta === 'POST /auth/v1/logout') {
    const cuenta = quienObligado(peticion)
    // «local» cierra solo esta sesión; el resto de alcances, todas las de la persona.
    if (url.searchParams.get('scope') === 'local') accesos.delete(portador(peticion))
    else cerrarSesiones(cuenta)
    return undefined
  }

  if (ruta === 'POST /functions/v1/admin-usuarios') {
    const respuesta = await administrar(quienObligado(peticion), cuerpo as Accion)
    if (respuesta.estado !== 200) throw new Fallo(respuesta.estado, respuesta.cuerpo)
    return respuesta.cuerpo
  }

  const funcion = /^POST \/rest\/v1\/rpc\/([^/]+)$/.exec(ruta)?.[1]
  if (funcion) return llamarFuncion(peticion, funcion, cuerpo)

  // Lo que la web no usa y scripts/comprobar-secreto.mjs sí: el registro cerrado y lo que Supabase no deja ver.
  if (ruta === 'POST /auth/v1/signup') {
    throw falloAuth(422, 'signup_disabled', 'Signups not allowed for this instance')
  }
  if (ruta === 'GET /rest/v1/') throw new Fallo(401, { message: 'Solo con una clave secreta' })
  const leido = /^GET \/rest\/v1\/(rpc\/)?([^/]+)$/.exec(ruta)
  if (leido) {
    if ((peticion.headers['accept-profile'] ?? 'public') !== 'public') {
      throw new Fallo(406, { code: 'PGRST106', message: 'Invalid schema', details: null, hint: null })
    }
    if (leido[1]) return llamarFuncion(peticion, leido[2], Object.fromEntries(url.searchParams))
    // En public no hay ninguna tabla.
    throw new Fallo(404, { code: 'PGRST205', message: 'Could not find the table', details: null, hint: null })
  }

  throw new Fallo(404, { message: `Este servidor no imita ${ruta}` })
}

function responder(respuesta: ServerResponse, estado: number, cuerpo?: unknown) {
  if (cuerpo === undefined) return respuesta.writeHead(204).end()
  respuesta.writeHead(estado, { 'content-type': 'application/json' }).end(JSON.stringify(cuerpo))
}

createServer(async (peticion, respuesta) => {
  // Solo la web de desarrollo puede leer las respuestas.
  const origen = peticion.headers.origin
  if (origen && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origen)) {
    respuesta.setHeader('access-control-allow-origin', origen)
    respuesta.setHeader('access-control-allow-methods', 'GET, POST, PUT, OPTIONS')
    respuesta.setHeader('access-control-allow-headers', peticion.headers['access-control-request-headers'] ?? '')
  }
  if (peticion.method === 'OPTIONS') return responder(respuesta, 204)

  try {
    let texto = ''
    for await (const trozo of peticion.setEncoding('utf8')) texto += trozo
    const url = new URL(peticion.url ?? '/', `http://127.0.0.1:${PUERTO}`)
    responder(respuesta, 200, await atender(peticion, url, texto ? JSON.parse(texto) : {}))
  } catch (error) {
    if (error instanceof Fallo) return responder(respuesta, error.estado, error.cuerpo)
    console.error(error)
    responder(respuesta, 500, { message: 'Fallo del servidor local' })
  }
}).listen(PUERTO, '127.0.0.1', () => {
  console.log(`Supabase de mentira en http://127.0.0.1:${PUERTO}${ahora ? ` (reloj fijado en ${ahora})` : ''}`)
})
