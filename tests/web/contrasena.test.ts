// Con supabase-js de verdad: cambiar la contraseña nunca escribe en la sesión guardada, pase lo que pase entretanto.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { cambiarContrasena, entrar, salir, sesion } from '../../src/lib/sesion.svelte'

const red = vi.hoisted(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://auth.prueba')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'clave-publicable')
  const estado = {
    sinRed: false,
    /** Cuántas peticiones de cada tipo dejar esperando. */
    retener: new Map<string, Promise<void>>(),
    cambios: [] as string[],
    salidas: [] as string[],
    emitidos: 0,
  }
  const json = (cuerpo: unknown) =>
    new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'content-type': 'application/json' } })
  const parte = (datos: object) => Buffer.from(JSON.stringify(datos)).toString('base64url')
  const persona = (acceso: string) => JSON.parse(Buffer.from(acceso.split('.')[1], 'base64url').toString())

  async function esperar(que: string) {
    const espera = estado.retener.get(que)
    estado.retener.delete(que)
    await espera
  }

  vi.stubGlobal('fetch', async (entrada: string | URL, opciones: RequestInit = {}) => {
    if (estado.sinRed) throw new TypeError('Failed to fetch')
    const url = String(entrada)
    const portador = new Headers(opciones.headers).get('authorization')?.replace('Bearer ', '') ?? ''
    if (url.includes('/auth/v1/token')) {
      const quien = JSON.parse(String(opciones.body)).email.split('@')[0]
      await esperar('token')
      const caduca = Math.floor(Date.now() / 1000) + 3600
      const acceso = `${parte({ alg: 'HS256' })}.${parte({ sub: quien, exp: caduca, n: ++estado.emitidos })}.firm`
      return json({
        access_token: acceso, refresh_token: `renovacion-${estado.emitidos}`, token_type: 'bearer',
        expires_in: 3600, expires_at: caduca, user: { id: quien },
      })
    }
    if (url.includes('/auth/v1/user')) {
      const { sub } = persona(portador)
      if (opciones.method === 'PUT') {
        await esperar('cambio')
        estado.cambios.push(portador)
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
  red.sinRed = false
  red.retener.clear()
  await salir()
  red.cambios = []
  red.salidas = []
})

test('el cambio se envía con la sesión guardada, que sigue siendo la misma', async () => {
  await entrar('ana', 'x')
  const antes = guardada()
  await cambiarContrasena('x', 'nueva-123')
  // El servidor cierra todas las sesiones menos la que pide el cambio: tiene que ser la que se queda.
  expect(red.cambios).toEqual([antes.access_token])
  expect(guardada()).toEqual(antes)
  expect(sesion.perfil?.usuario).toBe('ana')
  // Solo se cierra la de la comprobación.
  expect(red.salidas).toHaveLength(1)
  expect(red.salidas[0]).not.toBe(antes.access_token)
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
