// Supabase de mentira para probar la web en el navegador. SOLO DESARROLLO: datos inventados y en memoria, tokens sin
// firmar y únicamente lo que usa supabase-js aquí. Arranca con las migraciones reales: `npm run servidor`.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { DOMINIO_INTERNO } from '../src/lib/correo.ts'
import { crearBd } from '../tests/bd/bd.ts'

const PUERTO = 54321
// La misma para todas las personas inventadas. No sirve para nada fuera de este servidor.
const CONTRASENA_LOCAL = 'cuadros-y-puntos'
const SEGUNDOS = 3600

const bd = await crearBd()
const ahora = process.env.CUADRIPUNTOS_AHORA
if (ahora) await bd.fijarAhora(ahora)

const contrasenas = new Map<string, string>()
const accesos = new Map<string, { usuario: string; caduca: number }>()
const renovaciones = new Map<string, string>()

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

function existe(usuario: string): boolean {
  try {
    bd.id(usuario)
    return true
  } catch {
    return false
  }
}

const datosDe = (usuario: string) => ({
  id: bd.id(usuario),
  aud: 'authenticated',
  role: 'authenticated',
  email: `${usuario}@${DOMINIO_INTERNO}`,
  app_metadata: {},
  user_metadata: {},
  created_at: '2027-01-01T00:00:00Z',
})

function abrirSesion(usuario: string) {
  const caduca = Math.floor(Date.now() / 1000) + SEGUNDOS
  const parte = (datos: object) => Buffer.from(JSON.stringify(datos)).toString('base64url')
  const acceso = [
    parte({ alg: 'HS256', typ: 'JWT' }),
    parte({ sub: bd.id(usuario), role: 'authenticated', exp: caduca, jti: crypto.randomUUID() }),
    'sin-firma',
  ].join('.')
  const renovacion = crypto.randomUUID()
  accesos.set(acceso, { usuario, caduca })
  renovaciones.set(renovacion, usuario)
  return {
    access_token: acceso,
    token_type: 'bearer',
    expires_in: SEGUNDOS,
    expires_at: caduca,
    refresh_token: renovacion,
    user: datosDe(usuario),
  }
}

const portador = (peticion: IncomingMessage) => peticion.headers.authorization?.replace(/^Bearer /, '') ?? ''

/** Quién firma la petición: una persona, o nadie si solo trae la clave publicable. */
function quien(peticion: IncomingMessage): string | null {
  const token = portador(peticion)
  if (!token.includes('.')) return null
  const sesion = accesos.get(token)
  if (!sesion || sesion.caduca < Date.now() / 1000) {
    throw new Fallo(401, { code: 'PGRST301', message: 'JWT expired', details: null, hint: null })
  }
  return sesion.usuario
}

function quienObligado(peticion: IncomingMessage): string {
  const usuario = quien(peticion)
  if (!usuario) throw falloAuth(401, 'no_authorization', 'Falta la sesión')
  return usuario
}

async function llamarFuncion(peticion: IncomingMessage, funcion: string, args: Record<string, unknown>) {
  const usuario = quien(peticion)
  // Los nombres acaban dentro del SQL: solo identificadores.
  if (![funcion, ...Object.keys(args)].every((nombre) => /^[a-z_][a-z0-9_]*$/.test(nombre))) {
    throw new Fallo(404, { code: 'PGRST202', message: 'Función desconocida', details: null, hint: null })
  }
  try {
    return await bd.como(usuario).rpc(funcion, args)
  } catch (error) {
    const { code, message, detail, hint } = error as { code?: string; message: string; detail?: string; hint?: string }
    const estado = code === '42501' ? (usuario ? 403 : 401) : code === '42883' ? 404 : 400
    throw new Fallo(estado, { code, message, details: detail ?? null, hint: hint ?? null })
  }
}

// Devuelve el cuerpo de la respuesta; `undefined` es «sin contenido».
async function atender(peticion: IncomingMessage, url: URL, cuerpo: Record<string, unknown>): Promise<unknown> {
  const ruta = `${peticion.method} ${url.pathname}`

  if (ruta === 'POST /auth/v1/token') {
    if (url.searchParams.get('grant_type') === 'refresh_token') {
      const usuario = renovaciones.get(String(cuerpo.refresh_token))
      if (!usuario) throw falloAuth(400, 'refresh_token_not_found', 'Invalid Refresh Token')
      renovaciones.delete(String(cuerpo.refresh_token))
      return abrirSesion(usuario)
    }
    const [usuario, dominio] = String(cuerpo.email).split('@')
    const contrasena = contrasenas.get(usuario) ?? CONTRASENA_LOCAL
    if (dominio !== DOMINIO_INTERNO || !existe(usuario) || cuerpo.password !== contrasena) {
      throw falloAuth(400, 'invalid_credentials', 'Invalid login credentials')
    }
    return abrirSesion(usuario)
  }

  if (ruta === 'GET /auth/v1/user') return datosDe(quienObligado(peticion))

  if (ruta === 'PUT /auth/v1/user') {
    const usuario = quienObligado(peticion)
    if (typeof cuerpo.password === 'string') contrasenas.set(usuario, cuerpo.password)
    return datosDe(usuario)
  }

  if (ruta === 'POST /auth/v1/logout') {
    const usuario = quienObligado(peticion)
    // «local» cierra solo esta sesión; el resto de alcances, todas las de la persona.
    if (url.searchParams.get('scope') === 'local') accesos.delete(portador(peticion))
    else {
      for (const [token, sesion] of accesos) if (sesion.usuario === usuario) accesos.delete(token)
      for (const [token, persona] of renovaciones) if (persona === usuario) renovaciones.delete(token)
    }
    return undefined
  }

  const funcion = /^POST \/rest\/v1\/rpc\/([^/]+)$/.exec(ruta)?.[1]
  if (funcion) return llamarFuncion(peticion, funcion, cuerpo)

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
