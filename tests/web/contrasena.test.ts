// Con supabase-js de verdad: cambiar la contraseña nunca escribe en la sesión guardada, pase lo que pase entretanto.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { cambiarContrasena, entrar, salir, sesion } from '../../src/lib/sesion.svelte'

const red = vi.hoisted(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://auth.prueba')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'clave-publicable')
  const estado = {
    sinRed: false,
    /** Se corta al enviar el cambio. */
    cortar: false,
    /** Cuántas peticiones de cada tipo dejar esperando. */
    retener: new Map<string, Promise<void>>(),
    cambios: [] as string[],
    nuevas: [] as unknown[],
    salidas: [] as string[],
    renovaciones: 0,
    emitidos: 0,
    /** Cuánto duran los tokens y cuánto tarda cada petición, en segundos. */
    duran: 3600,
    tarda: 0,
    /** Lo que contesta Auth al cambio, si no lo acepta. */
    rechazo: null as [number, unknown] | null,
  }
  const json = (cuerpo: unknown, status = 200) =>
    new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } })
  const parte = (datos: object) => Buffer.from(JSON.stringify(datos)).toString('base64url')
  const persona = (acceso: string) => JSON.parse(Buffer.from(acceso.split('.')[1], 'base64url').toString())

  async function esperar(que: string) {
    const espera = estado.retener.get(que)
    estado.retener.delete(que)
    await espera
  }

  vi.stubGlobal('fetch', async (entrada: string | URL, opciones: RequestInit = {}) => {
    if (estado.sinRed) throw new TypeError('Failed to fetch')
    if (estado.tarda) vi.setSystemTime(Date.now() + estado.tarda * 1000)
    const url = String(entrada)
    const portador = new Headers(opciones.headers).get('authorization')?.replace('Bearer ', '') ?? ''
    if (url.includes('/auth/v1/token')) {
      if (url.includes('grant_type=refresh_token')) {
        estado.renovaciones++
        return json({ error_code: 'refresh_token_not_found' }, 400)
      }
      const quien = JSON.parse(String(opciones.body)).email.split('@')[0]
      await esperar('token')
      const caduca = Math.floor(Date.now() / 1000) + estado.duran
      const acceso = `${parte({ alg: 'HS256' })}.${parte({ sub: quien, exp: caduca, n: ++estado.emitidos })}.firm`
      return json({
        access_token: acceso, refresh_token: `renovacion-${estado.emitidos}`, token_type: 'bearer',
        expires_in: estado.duran, expires_at: caduca, user: { id: quien },
      })
    }
    if (url.includes('/auth/v1/user')) {
      const { sub } = persona(portador)
      if (opciones.method === 'PUT') {
        await esperar('cambio')
        if (estado.cortar) throw new TypeError('Failed to fetch')
        if (estado.rechazo) return json(estado.rechazo[1], estado.rechazo[0])
        estado.cambios.push(portador)
        estado.nuevas.push(JSON.parse(String(opciones.body)))
      }
      return json({ id: sub })
    }
    if (url.includes('/auth/v1/logout')) {
      estado.salidas.push(portador)
      return new Response(null, { status: 204 })
    }
    await esperar('perfil')
    const { sub } = persona(portador)
    return json({ id: sub, usuario: sub, nombre: sub })
  })
  return estado
})

function guardada() {
  const clave = Object.keys(localStorage).find((nombre) => nombre.endsWith('auth-token'))
  return clave ? JSON.parse(localStorage.getItem(clave)!) : null
}

function retener(que: string) {
  let soltar!: () => void
  red.retener.set(que, new Promise<void>((resolver) => (soltar = resolver)))
  return soltar
}

const enCurso = (que: string) => vi.waitFor(() => expect(red.retener.has(que)).toBe(false))

beforeEach(async () => {
  vi.useRealTimers()
  red.sinRed = false
  red.cortar = false
  red.duran = 3600
  red.tarda = 0
  red.rechazo = null
  red.retener.clear()
  await salir()
  red.cambios = []
  red.nuevas = []
  red.salidas = []
  red.renovaciones = 0
})

test('el cambio se envía con la sesión guardada, que sigue siendo la misma', async () => {
  await entrar('ana', 'x')
  const antes = guardada()
  await cambiarContrasena('x', 'nueva-123')
  // El servidor cierra todas las sesiones menos la que pide el cambio: tiene que ser la que se queda.
  expect(red.cambios).toEqual([antes.access_token])
  expect(red.nuevas).toEqual([{ password: 'nueva-123' }])
  expect(guardada()).toEqual(antes)
  expect(sesion.perfil?.usuario).toBe('ana')
  // Solo se cierra la de la comprobación.
  expect(red.salidas).toHaveLength(1)
  expect(red.salidas[0]).not.toBe(antes.access_token)
})

test('con el token a punto de caducar tampoco se renueva: dejaría inservible el de la sesión guardada', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  red.duran = 101
  await entrar('ana', 'x')
  const antes = guardada()
  // Al leer la sesión quedan 91 s, uno más del margen con el que auth-js renueva; con otra petición, menos.
  red.tarda = 5
  await cambiarContrasena('x', 'nueva-123')
  expect(red.renovaciones).toBe(0)
  expect(red.cambios).toEqual([antes.access_token])
  expect(guardada()).toEqual(antes)
})

test.each([
  [422, { code: 422, error_code: 'same_password', msg: 'x' }, 'CONTRASENA_IGUAL'],
  [422, { code: 422, error_code: 'weak_password', msg: 'x' }, 'CONTRASENA_DEBIL'],
  [400, { code: 400, msg: 'x' }, 'DESCONOCIDO'],
  [500, {}, 'DESCONOCIDO'],
  [502, {}, 'SIN_CONEXION'],
  [503, {}, 'SIN_CONEXION'],
  [504, {}, 'SIN_CONEXION'],
])('si Auth contesta %i %o, la sesión sigue y el fallo es %s', async (estado, cuerpo, codigo) => {
  await entrar('ana', 'x')
  const antes = guardada()
  red.rechazo = [estado, cuerpo]
  await expect(cambiarContrasena('x', 'nueva-123')).rejects.toMatchObject({ codigo })
  expect(guardada()).toEqual(antes)
  expect(sesion.perfil?.usuario).toBe('ana')
})

test('si se corta al enviar el cambio, lo dice y la sesión sigue', async () => {
  await entrar('ana', 'x')
  const antes = guardada()
  const soltar = retener('cambio')
  red.cortar = true
  const cambio = cambiarContrasena('x', 'nueva-123').catch((fallo) => fallo.codigo)
  await enCurso('cambio')
  soltar()
  expect(await cambio).toBe('SIN_CONEXION')
  expect(guardada()).toEqual(antes)
})

test('si la sesión ya no existe en Auth, se cierra aquí también', async () => {
  await entrar('ana', 'x')
  red.rechazo = [403, { code: 403, error_code: 'session_not_found', msg: 'x' }]
  await expect(cambiarContrasena('x', 'nueva-123')).rejects.toMatchObject({ codigo: 'SIN_ACCESO' })
  expect(sesion.perfil).toBeNull()
})

describe.each(['token', 'cambio'])('saliendo mientras espera «%s»', (espera) => {
  async function empezar() {
    await entrar('ana', 'x')
    const soltar = retener(espera)
    const cambio = cambiarContrasena('x', 'nueva-123').catch((fallo) => fallo.codigo)
    await enCurso(espera)
    return { soltar, cambio }
  }

  test('no vuelve a quedar una sesión guardada', async () => {
    const { soltar, cambio } = await empezar()
    await salir()
    expect(guardada()).toBeNull()
    soltar()
    await cambio
    expect(guardada()).toBeNull()
    expect(sesion.perfil).toBeNull()
  })

  test('si entra otra persona, su sesión no se toca', async () => {
    const { soltar, cambio } = await empezar()
    await salir()
    await entrar('benat', 'y')
    const deBenat = guardada()
    soltar()
    await cambio
    expect(guardada()).toEqual(deBenat)
    expect(sesion.perfil?.usuario).toBe('benat')
  })

  test('salir es inmediato también sin red', async () => {
    const { soltar, cambio } = await empezar()
    red.sinRed = true
    await salir()
    expect(guardada()).toBeNull()
    expect(sesion.perfil).toBeNull()
    soltar()
    await cambio
    expect(guardada()).toBeNull()
  })
})

test('con el perfil de quien entra después todavía en camino, su sesión sigue', async () => {
  await entrar('ana', 'x')
  const soltar = retener('token')
  const cambio = cambiarContrasena('x', 'nueva-123').catch((fallo) => fallo.codigo)
  await enCurso('token')
  await salir()
  const soltarPerfil = retener('perfil')
  const entrando = entrar('benat', 'y')
  await enCurso('perfil')
  const deBenat = guardada()
  soltar()
  await cambio
  soltarPerfil()
  await entrando
  expect(guardada()).toEqual(deBenat)
  expect(red.cambios).toEqual([])
})

test('si la sesión guardada es ya de otra persona (otra pestaña), no le cambia la contraseña', async () => {
  await entrar('benat', 'y')
  const deBenat = guardada()
  await entrar('ana', 'x')
  localStorage.setItem(Object.keys(localStorage).find((n) => n.endsWith('auth-token'))!, JSON.stringify(deBenat))
  await expect(cambiarContrasena('x', 'nueva-123')).rejects.toMatchObject({ codigo: 'SIN_ACCESO' })
  expect(red.cambios).toEqual([])
})
