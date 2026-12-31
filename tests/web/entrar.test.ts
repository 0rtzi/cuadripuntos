import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { llamar } from '../../src/lib/api'
import { correoInterno } from '../../src/lib/correo'
import { ir } from '../../src/lib/ruta.svelte'
import { salir, sesion } from '../../src/lib/sesion.svelte'
import { conSesion, emitir, fallo, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

const CERRADA = 'Tu sesión se ha cerrado. Vuelve a entrar.'
const SIN_CONEXION = 'No hay conexión. Lo que has escrito sigue aquí.'

beforeEach(() => {
  reiniciar()
  sesion.perfil = null
  sesion.aviso = null
  ir('#/')
})

async function rellenarYEntrar(usuario = 'ana', contrasena = 'secreta') {
  await fireEvent.input(await screen.findByLabelText('Usuario'), { target: { value: usuario } })
  await fireEvent.input(screen.getByLabelText('Contraseña'), { target: { value: contrasena } })
  await fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
}

test('acepta el id con mayúsculas y espacios', () => {
  expect(correoInterno('  Ana ')).toBe('ana@cuadripuntos.invalid')
})

describe('Entrar', () => {
  test('envía el correo interno y la contraseña tal cual, y muestra la aplicación', async () => {
    render(App)
    await rellenarYEntrar(' Ana ', ' con espacios ')
    expect(await screen.findByRole('heading', { name: 'Inicio' })).toBeInTheDocument()
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'ana@cuadripuntos.invalid',
      password: ' con espacios ',
    })
  })

  test('el campo de usuario no pone mayúsculas y hay ayuda para la contraseña', async () => {
    render(App)
    const usuario = await screen.findByLabelText('Usuario')
    expect(usuario).toHaveAttribute('autocapitalize', 'none')
    expect(usuario).toHaveAttribute('autocomplete', 'username')
    expect(screen.getByText('¿No recuerdas la contraseña? Pídesela al administrador')).toBeInTheDocument()
  })

  test('el error no aclara qué dato falla', async () => {
    supabase.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' },
    })
    render(App)
    await rellenarYEntrar()
    expect(await screen.findByRole('alert')).toHaveTextContent('El usuario o la contraseña no coinciden.')
    expect(screen.getByLabelText('Usuario')).toHaveValue('ana')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('secreta')
  })

  test('sin conexión lo dice, conserva lo escrito y deja reintentar', async () => {
    supabase.auth.signInWithPassword.mockResolvedValueOnce({
      data: {},
      error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' },
    })
    render(App)
    await rellenarYEntrar()
    expect(await screen.findByRole('alert')).toHaveTextContent(SIN_CONEXION)
    expect(screen.getByLabelText('Usuario')).toHaveValue('ana')
    await fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('heading', { name: 'Inicio' })).toBeInTheDocument()
  })
})

describe('sesión guardada', () => {
  test('mientras se lee no aparece Entrar', async () => {
    supabase.auth.getSession.mockReturnValue(new Promise(() => {}))
    render(App)
    expect(screen.getByRole('status')).toHaveTextContent('Cargando')
    expect(screen.queryByLabelText('Usuario')).not.toBeInTheDocument()
  })

  test('si vale, entra directamente', async () => {
    conSesion()
    render(App)
    expect(await screen.findByRole('link', { name: 'Tu cuenta' })).toHaveAttribute('href', '#/cuenta')
    expect(supabase.rpc).toHaveBeenCalledWith('mi_perfil', undefined)
  })

  test('sin conexión ofrece reintentar en vez de pedir la contraseña', async () => {
    conSesion()
    supabase.rpc.mockResolvedValueOnce(fallo('TypeError: Failed to fetch', 0))
    render(App)
    expect(await screen.findByRole('alert')).toHaveTextContent(SIN_CONEXION)
    expect(screen.queryByLabelText('Usuario')).not.toBeInTheDocument()
    await fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('link', { name: 'Tu cuenta' })).toBeInTheDocument()
  })

  test('si no se puede renovar por falta de red, también ofrece reintentar', async () => {
    supabase.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    })
    render(App)
    expect(await screen.findByRole('alert')).toHaveTextContent(SIN_CONEXION)
    expect(screen.queryByLabelText('Usuario')).not.toBeInTheDocument()
  })

  test('SIN_ACCESO cierra la sesión y lo explica en Entrar', async () => {
    conSesion()
    supabase.rpc.mockResolvedValue(fallo('SIN_ACCESO'))
    render(App)
    expect(await screen.findByText(CERRADA)).toBeInTheDocument()
    expect(screen.getByLabelText('Usuario')).toBeInTheDocument()
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  test('un 401 con la web abierta vuelve a Entrar con el aviso', async () => {
    conSesion()
    render(App)
    await screen.findByRole('link', { name: 'Tu cuenta' })
    supabase.rpc.mockResolvedValue(fallo('JWT expired', 401))
    await expect(llamar('estado_temporada')).rejects.toMatchObject({ codigo: 'SIN_ACCESO' })
    expect(await screen.findByText(CERRADA)).toBeInTheDocument()
  })

  test('si Supabase cierra la sesión por su cuenta, también', async () => {
    conSesion()
    render(App)
    await screen.findByRole('link', { name: 'Tu cuenta' })
    emitir('SIGNED_OUT')
    expect(await screen.findByText(CERRADA)).toBeInTheDocument()
  })

  test('salir a propósito no muestra el aviso', async () => {
    conSesion()
    supabase.auth.signOut.mockImplementation(async () => {
      emitir('SIGNED_OUT')
      return { error: null }
    })
    render(App)
    await screen.findByRole('link', { name: 'Tu cuenta' })
    await salir()
    await waitFor(() => expect(screen.getByLabelText('Usuario')).toBeInTheDocument())
    expect(screen.queryByText(CERRADA)).not.toBeInTheDocument()
  })
})

test('llamar devuelve los datos y conserva el detalle de los errores', async () => {
  supabase.rpc.mockResolvedValueOnce(respuesta(PERFIL))
  await expect(llamar('mi_perfil')).resolves.toEqual(PERFIL)
  supabase.rpc.mockResolvedValueOnce(fallo('SOLO_ADMIN', 400, 'dato'))
  await expect(llamar('x', { a: 1 })).rejects.toMatchObject({
    codigo: 'SOLO_ADMIN',
    mensaje: 'Esto solo puede hacerlo quien administra.',
    detalle: 'dato',
  })
  expect(supabase.rpc).toHaveBeenLastCalledWith('x', { a: 1 })
})
