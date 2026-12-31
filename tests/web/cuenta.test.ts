import { fireEvent, render, screen } from '@testing-library/svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { ir } from '../../src/lib/ruta.svelte'
import { sesion } from '../../src/lib/sesion.svelte'
import { conSesion, enviarContrasena, reiniciar, respuesta, supabase, temporal, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

beforeEach(() => {
  reiniciar()
  conSesion()
  sesion.perfil = null
  sesion.aviso = null
  ir('#/cuenta')
})

async function cambiar(actual = 'la-de-antes', nueva = 'la-nueva-1') {
  await fireEvent.input(await screen.findByLabelText('Contraseña actual'), { target: { value: actual } })
  await fireEvent.input(screen.getByLabelText('Contraseña nueva'), { target: { value: nueva } })
  await fireEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }))
}

describe('Tu cuenta', () => {
  test('cierra la sesión y vuelve a Entrar sin aviso', async () => {
    render(App)
    await fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    expect(await screen.findByLabelText('Usuario')).toBeInTheDocument()
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(screen.queryByText(/Tu sesión se ha cerrado/)).not.toBeInTheDocument()
    expect(location.hash).toBe('#/')
  })

  test('solo quien administra ve el paso a Administración', async () => {
    const { unmount } = render(App)
    await screen.findByRole('heading', { name: 'Tu cuenta' })
    expect(screen.queryByRole('link', { name: 'Administración' })).not.toBeInTheDocument()
    unmount()
    supabase.rpc.mockResolvedValue(respuesta({ ...PERFIL, admin: true }))
    render(App)
    expect(await screen.findByRole('link', { name: 'Administración' })).toHaveAttribute('href', '#/administracion')
  })

  test('comprueba la contraseña actual entrando aparte y después la cambia', async () => {
    render(App)
    await cambiar()
    expect(await screen.findByText('Contraseña cambiada.')).toBeInTheDocument()
    expect(temporal.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'ana@cuadripuntos.invalid',
      password: 'la-de-antes',
    })
    expect(enviarContrasena).toHaveBeenCalledWith('acceso', 'la-nueva-1')
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Contraseña actual')).toHaveValue('')
    expect(screen.getByLabelText('Contraseña nueva')).toHaveValue('')
  })

  test('si la actual no coincide no cambia nada y conserva lo escrito', async () => {
    temporal.auth.signInWithPassword.mockResolvedValue({ data: {}, error: { code: 'invalid_credentials', status: 400 } })
    render(App)
    await cambiar()
    expect(await screen.findByRole('alert')).toHaveTextContent('La contraseña actual no coincide.')
    expect(enviarContrasena).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Contraseña nueva')).toHaveValue('la-nueva-1')
  })

  test('una nueva de menos de 8 caracteres no se envía', async () => {
    render(App)
    await cambiar('la-de-antes', 'siete77')
    expect(await screen.findByRole('alert')).toHaveTextContent('al menos 8 caracteres')
    expect(temporal.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  test('la nueva no pasa de 72 caracteres, y se dice', async () => {
    render(App)
    const nueva = await screen.findByLabelText('Contraseña nueva')
    expect(nueva).toHaveAttribute('maxlength', '72')
    expect(nueva).toHaveAccessibleDescription('Entre 8 y 72 caracteres.')
  })

  test.each([
    [{ code: 'same_password', status: 422 }, 'distinta de la actual'],
    [{ name: 'AuthRetryableFetchError', status: 0 }, 'No hay conexión.'],
  ])('si Auth responde %o lo explica y deja reintentar', async (error, texto) => {
    enviarContrasena.mockResolvedValue(error)
    render(App)
    await cambiar()
    expect(await screen.findByRole('alert')).toHaveTextContent(texto)
    expect(screen.getByLabelText('Contraseña nueva')).toHaveValue('la-nueva-1')
  })

  test('dos toques seguidos cambian una sola vez', async () => {
    render(App)
    await cambiar()
    await fireEvent.click(screen.getByRole('button', { name: /Cambia/ }))
    await screen.findByText('Contraseña cambiada.')
    expect(enviarContrasena).toHaveBeenCalledTimes(1)
  })

  test('si Auth ya no reconoce la sesión, vuelve a Entrar con el aviso', async () => {
    enviarContrasena.mockResolvedValue({ code: 'session_not_found', status: 403 })
    render(App)
    await cambiar()
    expect(await screen.findByText('Tu sesión se ha cerrado. Vuelve a entrar.')).toBeInTheDocument()
  })
})
