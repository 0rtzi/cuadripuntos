// scripts/comprobar-secreto.mjs contra el servidor local: con todo en su sitio y con fallos provocados, uno a uno.
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { comprobar, leerEsquema } from '../../scripts/comprobar-secreto.mjs'

const CONTRASENA = 'cuadros-y-puntos'
const TODOS = ['ana', 'benat', 'carla', 'dani', 'eva', 'iker', 'jon', 'maite']

let servidor: ChildProcess
let url: string

async function puertoLibre() {
  const prueba = createServer().listen(0, '127.0.0.1')
  await new Promise((listo) => prueba.once('listening', listo))
  const { port } = prueba.address() as AddressInfo
  await new Promise((listo) => prueba.close(listo))
  return port
}

async function enviar(ruta: string, cuerpo: object, token = '') {
  const respuesta = await fetch(url + ruta, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify(cuerpo),
  })
  const datos: any = await respuesta.json().catch(() => null)
  if (!respuesta.ok) throw new Error(`${ruta}: ${JSON.stringify(datos)}`)
  return datos
}

beforeAll(async () => {
  const puerto = await puertoLibre()
  url = `http://127.0.0.1:${puerto}`
  servidor = spawn(process.execPath, ['scripts/servidor-local.ts'], {
    env: { ...process.env, CUADRIPUNTOS_PUERTO: String(puerto), CUADRIPUNTOS_AHORA: '2027-06-14T12:00:00+02:00' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise((listo) => servidor.stdout!.once('data', listo))

  const tokens: Record<string, string> = {}
  for (const usuario of TODOS) {
    const sesion = await enviar('/auth/v1/token', { email: `${usuario}@cuadripuntos.invalid`, password: CONTRASENA })
    tokens[usuario] = sesion.access_token
  }
  const rpc = (quien: string, funcion: string, args = {}) => enviar(`/rest/v1/rpc/${funcion}`, args, tokens[quien])
  const alta = (nombre: string, tipo: string) =>
    rpc('ana', 'proponer_alta', { p_nombre: nombre, p_categoria: 'planes', p_tipo: tipo, p_puntos: 5 })
  for (const p of [await alta('Mus', 'individual'), await alta('Tenis', 'compartida')]) {
    for (const quien of TODOS.slice(1)) await rpc(quien, 'votar', { p_propuesta: p, p_si: true })
  }
  await alta('Esgrima', 'compartida')
  const [mus, tenis] = await rpc('ana', 'catalogo')
  const personas: { id: string; nombre: string }[] = await rpc('ana', 'personas_activas')
  const id = (nombre: string) => personas.find((p) => p.nombre === nombre)!.id
  for (const dia of ['01', '02', '03', '04', '05']) {
    await rpc('benat', 'registrar', { p_actividad: mus.id, p_fecha: `2027-06-${dia}`, p_con: [] })
  }
  await rpc('carla', 'registrar', { p_actividad: tenis.id, p_fecha: '2027-06-10', p_con: [id('Beñat')] })
}, 60_000)

afterAll(() => {
  servidor.kill()
})

/** Deja pasar todo al servidor local, salvo lo que la prueba quiera estropear. */
async function pasar({ usuario = 'benat', contrasena = CONTRASENA, estropear = (_ruta: string, _datos: any, _opciones: RequestInit): unknown => undefined } = {}) {
  const pedidas: { ruta: string; opciones: RequestInit }[] = []
  const lineas: string[] = []
  const pedir = vi.fn(async (direccion: any, opciones: any) => {
    const ruta = String(direccion).slice(url.length)
    pedidas.push({ ruta, opciones })
    const respuesta = await fetch(direccion, opciones)
    const datos = respuesta.status === 204 ? null : await respuesta.json()
    const otra = estropear(ruta, datos, opciones)
    if (otra instanceof Response) return otra
    return otra === undefined
      ? new Response(respuesta.status === 204 ? null : JSON.stringify(datos), { status: respuesta.status })
      : Response.json(otra)
  })
  const salida = await comprobar({ url, clave: 'clave-local', usuario, contrasena, pedir, decir: (l: string) => lineas.push(l) })
  return { salida, lineas, pedidas, malas: lineas.filter((l) => l.includes('MAL')), dudas: lineas.filter((l) => l.startsWith('?')) }
}

test('con todo en su sitio: bien, sin enseñar datos ni secretos y sin llamar a nada que escriba', async () => {
  const { salida, lineas, pedidas } = await pasar()
  expect(lineas.filter((l) => !/^(✓|\n)/.test(l))).toEqual([])
  expect(salida).toBe(0)
  expect(lineas.join('\n')).not.toMatch(/Beñat|Carla|benat|Tenis|Mus|cuadros|clave-local|eyJ/)

  const enviadas = pedidas.filter((p) => p.opciones.method !== 'GET').map((p) => p.ruta)
  expect([...new Set(enviadas)].sort()).toEqual([
    '/auth/v1/logout?scope=local', '/auth/v1/signup', '/auth/v1/token?grant_type=password',
    ...['catalogo', 'estado_temporada', 'mi_perfil', 'mis_pistas', 'mis_registros', 'pendientes', 'personas_activas',
      'ultimas_votaciones', 'votaciones_abiertas'].map((f) => `/rest/v1/rpc/${f}`),
  ])
})

const fallar = (estado: number, code: string, message = '') => Response.json({ code, message }, { status: estado })
const conSesion = (o: RequestInit) => 'authorization' in (o.headers as object)

describe('detecta', () => {
  test.each<[string, (ruta: string, datos: any, opciones: RequestInit) => unknown, RegExp]>([
    ['una tabla de privado legible, aunque venga vacía', (r, _, o) =>
      r.startsWith('/rest/v1/voto') && (o.headers as any)['accept-profile'] === 'privado' ? [] : undefined, /«privado» se puede leer.*voto/],
    ['una tabla en public', (r, _, o) =>
      r.startsWith('/rest/v1/persona?') && (o.headers as any)['accept-profile'] === 'public' ? fallar(403, '42501', 'permission denied for table persona') : undefined, /«public».*persona/],
    ['una tabla desconocida en el índice', (r) => (r === '/rest/v1/' ? { paths: { '/': {}, '/rpc/votar': {}, '/notas': {} } } : undefined), /índice/],
    ['una función srv_ que se ejecuta', (r) => (r.startsWith('/rest/v1/rpc/srv_cuenta?') ? fallar(400, 'P0001', 'NO_EXISTE') : undefined), /«srv_».*srv_cuenta/],
    ['una función srv_ que intenta escribir', (r) => (r.startsWith('/rest/v1/rpc/srv_activar?') ? fallar(405, '25006') : undefined), /«srv_».*srv_activar/],
    ['una función de privado que contesta', (r) => (r.startsWith('/rest/v1/rpc/puntos?') ? Response.json(5) : undefined), /función de «privado».*puntos/],
    ['una función admin_ sin su comprobación', (r, _, o) => (r.startsWith('/rest/v1/rpc/admin_copia') && conSesion(o) ? { tablas: {} } : undefined), /Con sesión.*«admin_».*admin_copia/],
    ['una función abierta sin sesión', (r, _, o) => (r.startsWith('/rest/v1/rpc/catalogo') && !conSesion(o) ? fallar(400, 'P0001', 'SIN_ACCESO') : undefined), /Sin sesión.*demás.*catalogo/],
    ['un total en las pistas', (r, d) => (r.endsWith('/mis_pistas') ? { ...d, total: 25 } : undefined), /mis_pistas no trae/],
    ['un total en cada registro', (r, d) => (r.endsWith('/mis_registros') ? d.map((x: any) => ({ ...x, total: 25 })) : undefined), /mis_registros no trae/],
    ['un registro individual de otra persona', (r, d) => (r.endsWith('/mis_registros') ? [...d, { ...d.at(-1), id: 'ajeno', es_mio: false }] : undefined), /mis_registros solo/],
    ['registros sin filtrar, repetidos por cada participante', (r, d) => (r.endsWith('/mis_registros') ? [...d, d[0]] : undefined), /mis_registros solo/],
    ['algo pendiente que es de otra persona', (r, d) => (r.endsWith('/pendientes') ? [...d, { ...d[0], registro: 'ajeno' }] : undefined), /pendientes solo/],
  ])('%s', async (_, estropear, linea) => {
    const { salida, malas } = await pasar({ estropear })
    expect(salida).toBe(1)
    expect(malas.length).toBeGreaterThan(0)
    for (const mala of malas) expect(mala).toMatch(linea)
  })

  test('el registro público abierto, y dice qué cuenta hay que borrar', async () => {
    let correo = ''
    const { salida, malas } = await pasar({
      estropear: (ruta, _, opciones) => {
        if (ruta !== '/auth/v1/signup') return undefined
        correo = JSON.parse(String(opciones.body)).email
        return { access_token: 'secreto' }
      },
    })
    expect(salida).toBe(1)
    expect(correo).toMatch(/@cuadripuntos\.invalid$/)
    expect(malas).toEqual([expect.stringContaining(correo)])
    expect(malas[0]).not.toContain('secreto')
  })
})

describe('no da por bueno lo que no se puede comprobar', () => {
  test('si nada contesta', async () => {
    const lineas: string[] = []
    const salida = await comprobar({
      url, clave: 'x', usuario: 'benat', contrasena: 'x', decir: (l: string) => lineas.push(l),
      pedir: async () => { throw new TypeError('fetch failed') },
    })
    expect(salida).toBe(2)
    expect(lineas.join('\n')).not.toMatch(/✓|MAL/)
    expect(lineas.join('\n')).toMatch(/registro público.*comprobacion-.*@cuadripuntos\.invalid/)
  })

  test.each([
    ['una clave rechazada', () => fallar(401, '', 'Invalid API key'), /tabla de «privado»/],
    ['un permiso que falta dentro de la función', (r: string) =>
      r.startsWith('/rest/v1/rpc/srv_cuenta?') ? fallar(403, '42501', 'permission denied for table persona') : undefined, /«srv_».*srv_cuenta/],
    ['una función que la API no encuentra', (r: string) => (r.startsWith('/rest/v1/rpc/srv_cuenta?') ? fallar(404, 'PGRST202') : undefined), /«srv_».*PGRST202/],
    ['un registro rechazado por otro motivo', (r: string) => (r === '/auth/v1/signup' ? fallar(400, 'email_address_invalid') : undefined), /registro público.*otro motivo/],
  ])('%s', async (_, estropear, linea) => {
    const { salida, malas, dudas } = await pasar({ estropear })
    expect(malas).toEqual([])
    expect(salida).toBe(2)
    expect(dudas.join('\n')).toMatch(linea)
  })

  test('una persona sin nada apuntado', async () => {
    const { salida, malas, dudas } = await pasar({ usuario: 'dani' })
    expect([salida, malas]).toEqual([2, []])
    expect(dudas.join('\n')).toMatch(/mis_registros solo.*\n(.*\n)*.*pendientes solo|pendientes solo/)
  })

  test('quien administra, o una contraseña que no es', async () => {
    const admin = await pasar({ usuario: 'ana' })
    expect([admin.salida, admin.malas]).toEqual([2, []])
    expect(admin.dudas.join()).toMatch(/una persona que no administre/)
    const otra = await pasar({ contrasena: 'no-es-esta' })
    expect(otra.salida).toBe(2)
    expect(otra.dudas.join()).toMatch(/no coinciden/)
    expect(otra.lineas.join('\n')).not.toContain('no-es-esta')
  })
})

describe('las migraciones', () => {
  test('salen todas las tablas, vistas y funciones, con sus argumentos', () => {
    const { tablas, publicas, privadas } = leerEsquema(`
      create table privado.a (id int); -- create function public.no() returns int
      create view privado.b as select 1;
      create function public.f(p_uno uuid, p_dos text default null) returns void language sql as $$ $$;
      create or replace function privado.g() returns int language sql as $$ select 1 $$;`)
    expect(tablas).toEqual(['a', 'b'])
    expect(publicas).toEqual([expect.objectContaining({ nombre: 'f', args: { p_uno: expect.stringMatching(/^0/), p_dos: '' } })])
    expect(privadas.map((f) => f.nombre)).toEqual(['g'])
  })

  test('si alguna definición no se entiende, no sigue', () => {
    expect(() => leerEsquema('create table a (id int); create function f(p numeric(3, 1)) returns int')).toThrow(/No entiendo/)
  })

  test('una función nueva que el programa no conoce queda en duda', async () => {
    const lineas: string[] = []
    const esquema = leerEsquema(
      'create table privado.voto (id int); create function public.estado_temporada() returns jsonb;' +
        'create function public.clasificacion(p_anio int) returns jsonb; create function privado.yo() returns uuid',
    )
    await comprobar({ url, clave: 'x', usuario: 'benat', contrasena: CONTRASENA, esquema, decir: (l: string) => lineas.push(l) })
    expect(lineas.join('\n')).toMatch(/Funciones nuevas: este programa aún no conoce clasificacion/)
  })
})
