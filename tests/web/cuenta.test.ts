import { fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { ir } from '../../src/lib/ruta.svelte'
import { sesion } from '../../src/lib/sesion.svelte'
import { conSesion, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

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

  test('comprueba la contraseña actual volviendo a entrar y después la cambia', async () => {
    render(App)
    await cambiar()
    expect(await screen.findByText('Contraseña cambiada.')).toBeInTheDocument()
    expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'ana@cuadripuntos.invalid',
      password: 'la-de-antes',
    })
    expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'la-nueva-1' })
    expect(supabase.auth.signInWithPassword.mock.invocationCallOrder[0]).toBeLessThan(
      supabase.auth.updateUser.mock.invocationCallOrder[0],
    )
    expect(screen.getByLabelText('Contraseña actual')).toHaveValue('')
    expect(screen.getByLabelText('Contraseña nueva')).toHaveValue('')
  })

  test('si la actual no coincide no cambia nada y conserva lo escrito', async () => {
    supabase.auth.signInWithPassword.mockResolvedValue({ data: {}, error: { code: 'invalid_credentials', status: 400 } })
    render(App)
    await cambiar()
    expect(await screen.findByRole('alert')).toHaveTextContent('La contraseña actual no coincide.')
    expect(supabase.auth.updateUser).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Contraseña nueva')).toHaveValue('la-nueva-1')
  })

  test('una nueva de menos de 8 caracteres no se envía', async () => {
    render(App)
    await cambiar('la-de-antes', 'siete77')
    expect(await screen.findByRole('alert')).toHaveTextContent('al menos 8 caracteres')
    expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  test.each([
    [{ code: 'same_password', status: 422 }, 'distinta de la actual'],
    [{ name: 'AuthRetryableFetchError', status: 0 }, 'No hay conexión.'],
  ])('si Auth responde %o lo explica y deja reintentar', async (error, texto) => {
    supabase.auth.updateUser.mockResolvedValue({ data: {}, error })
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
    expect(supabase.auth.updateUser).toHaveBeenCalledTimes(1)
  })

  test('salir mientras se comprueba la contraseña no vuelve a dejar una sesión guardada', async () => {
    let contestar!: (valor: unknown) => void
    supabase.auth.signInWithPassword.mockReturnValue(new Promise((resolver) => (contestar = resolver)))
    render(App)
    await cambiar()
    await fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    supabase.auth.signOut.mockClear()
    contestar({ data: {}, error: null })
    await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }))
    expect(supabase.auth.updateUser).not.toHaveBeenCalled()
  })
})
