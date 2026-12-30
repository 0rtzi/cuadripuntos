// Con supabase-js de verdad y un «fetch» de mentira: qué pasa cuando no se puede renovar un token caducado.
import { fireEvent, render, screen } from '@testing-library/svelte'
import { afterAll, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { llamar } from '../../src/lib/api'
import { PERFIL } from './supabase-falso'

const red = vi.hoisted(() => {
  const CLAVE = 'sb-auth-auth-token'
  const ahora = () => Math.floor(Date.now() / 1000)
  const sesion = (acceso: string, caduca: number) => ({
    access_token: acceso,
    refresh_token: 'renovacion',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: caduca,
    user: { id: '1' },
  })
  const json = (estado: number, cuerpo: unknown) =>
    new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'content-type': 'application/json' } })

  const estado = { caido: true, emitidos: 0, portadores: [] as string[], salidas: 0 }

  vi.useFakeTimers()
  vi.stubEnv('VITE_SUPABASE_URL', 'http://auth.prueba')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'clave-publicable')
  localStorage.setItem(CLAVE, JSON.stringify(sesion('caducado', ahora() - 10)))
  vi.stubGlobal('fetch', async (entrada: string | URL, opciones?: RequestInit) => {
    const url = String(entrada)
    if (url.includes('/auth/v1/token')) {
      if (estado.caido) return json(503, { msg: 'Service Unavailable' })
      return json(200, sesion(`nuevo-${++estado.emitidos}`, ahora() + 3600))
    }
    if (url.includes('/auth/v1/logout')) {
      estado.salidas++
      return json(200, {})
    }
    const portador = new Headers(opciones?.headers).get('authorization') ?? ''
    estado.portadores.push(portador)
    // Como la base de datos: sin sesión no hay permiso para ejecutar nada.
    if (!portador.startsWith('Bearer nuevo-')) return json(401, { code: '42501', message: 'permission denied' })
    return json(200, PERFIL)
  })

  return { estado, guardada: () => localStorage.getItem(CLAVE) }
})

// Deja pasar los reintentos de supabase-js (menos de 30 s) sin llegar al minuto que recuerda el fallo.
const pasar = () => vi.advanceTimersByTimeAsync(30_000)

afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  localStorage.clear()
})

test('al abrir sin poder renovar conserva la sesión y «Reintentar» entra en cuanto Auth vuelve', async () => {
  render(App)
  await pasar()
  expect(screen.getByRole('alert')).toHaveTextContent('No hay conexión.')
  expect(red.guardada()).toContain('renovacion')
  expect(red.estado.portadores).toEqual([])

  red.estado.caido = false
  await fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
  await vi.advanceTimersByTimeAsync(100)
  expect(screen.getByRole('link', { name: 'Tu cuenta' })).toBeInTheDocument()
  // Después del perfil, Inicio pide lo suyo.
  expect(new Set(red.estado.portadores)).toEqual(new Set(['Bearer nuevo-1']))
})

test('con la web abierta, una renovación que falla no cierra la sesión ni envía la llamada', async () => {
  render(App)
  await vi.advanceTimersByTimeAsync(100)
  expect(screen.getByRole('link', { name: 'Tu cuenta' })).toBeInTheDocument()

  vi.setSystemTime(Date.now() + 2 * 3600 * 1000)
  red.estado.caido = true
  red.estado.portadores = []

  const fallida = expect(llamar('mi_perfil')).rejects.toMatchObject({ codigo: 'SIN_CONEXION' })
  await pasar()
  await fallida
  expect(red.estado.portadores).toEqual([])
  expect(red.estado.salidas).toBe(0)
  expect(red.guardada()).toContain('renovacion')
  expect(screen.getByRole('link', { name: 'Tu cuenta' })).toBeInTheDocument()

  red.estado.caido = false
  await expect(llamar('mi_perfil')).resolves.toEqual(PERFIL)
  expect(red.estado.portadores).toEqual(['Bearer nuevo-2'])
})
