// Doble de supabase-js: cada prueba decide qué contestan la sesión y las funciones.
import { vi } from 'vitest'

export const PERFIL = { id: '1', usuario: 'ana', nombre: 'Ana', inicial: 'A', color: '#ff5a38', admin: false }

let avisar: (evento: string) => void = () => {}

export const supabase = {
  auth: {
    getSession: vi.fn(),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
    onAuthStateChange: vi.fn((oyente: (evento: string) => void) => {
      avisar = oyente
      return { data: { subscription: { unsubscribe() {} } } }
    }),
  },
  rpc: vi.fn(),
  functions: { invoke: vi.fn() },
}

export const configurado = true

/** El cliente de usar y tirar con el que se cambia la contraseña. */
export const temporal = {
  auth: { signInWithPassword: vi.fn(), signOut: vi.fn(), setSession: vi.fn(), updateUser: vi.fn() },
}

export const clienteTemporal = () => temporal

export const emitir = (evento: string) => avisar(evento)

const SESION = { access_token: 'acceso', refresh_token: 'renovacion', expires_at: 4_000_000_000, user: { id: '1' } }

export const conSesion = () =>
  supabase.auth.getSession.mockResolvedValue({ data: { session: SESION }, error: null })

export const respuesta = (data: unknown) => ({ data, error: null, status: 200 })

export const fallo = (message: string, status = 400, details = '') => ({
  data: null,
  error: { message, details, hint: '', code: 'P0001' },
  status,
})

/** Sin sesión guardada y con todo lo demás funcionando. */
export function reiniciar() {
  supabase.auth.getSession.mockReset().mockResolvedValue({ data: { session: null }, error: null })
  supabase.auth.signInWithPassword.mockReset().mockResolvedValue({ data: {}, error: null })
  supabase.auth.signOut.mockReset().mockResolvedValue({ error: null })
  temporal.auth.signInWithPassword.mockReset().mockResolvedValue({ data: { user: { id: '1' } }, error: null })
  temporal.auth.signOut.mockReset().mockResolvedValue({ error: null })
  temporal.auth.setSession.mockReset().mockResolvedValue({ data: {}, error: null })
  temporal.auth.updateUser.mockReset().mockResolvedValue({ data: {}, error: null })
  supabase.rpc.mockReset().mockResolvedValue(respuesta(PERFIL))
  supabase.functions.invoke.mockReset().mockResolvedValue({ data: { ok: true }, error: null })
}
