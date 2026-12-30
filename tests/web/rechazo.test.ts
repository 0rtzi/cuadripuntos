// Con supabase-js de verdad: Auth rechaza la sesión guardada al abrir la web (revocada o cuenta bloqueada).
import { render, screen } from '@testing-library/svelte'
import { afterAll, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'

const red = vi.hoisted(() => {
  let contestar!: () => void
  const montada = new Promise<void>((resolver) => (contestar = resolver))
  vi.stubEnv('VITE_SUPABASE_URL', 'http://auth.prueba')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'clave-publicable')
  localStorage.setItem(
    'sb-auth-auth-token',
    JSON.stringify({
      access_token: 'caducado',
      refresh_token: 'revocado',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) - 10,
      user: { id: '1' },
    }),
  )
  // Contesta cuando la web ya está montada: en el navegador la red nunca llega antes.
  vi.stubGlobal('fetch', async () => {
    await montada
    return new Response(JSON.stringify({ code: 400, error_code: 'user_banned', msg: 'User is banned' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    })
  })
  return { contestar }
})

afterAll(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  localStorage.clear()
})

test('Entrar explica por qué se ha cerrado la sesión guardada', async () => {
  render(App)
  red.contestar()
  expect(await screen.findByText('Tu sesión se ha cerrado. Vuelve a entrar.')).toBeInTheDocument()
  expect(screen.getByLabelText('Usuario')).toBeInTheDocument()
})
