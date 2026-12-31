import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const clave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const configurado = Boolean(url && clave)

// Sin configurar, el cliente no llega a usarse: App avisa antes. Los valores de relleno evitan que falle al crearse.
export const supabase = createClient(url || 'http://sin-configurar.invalid', clave || 'sin-configurar', {
  auth: { detectSessionInUrl: false },
})

/**
 * Pide a Auth que cambie la contraseña, firmando con ese token. Va sin auth-js porque updateUser() exige una sesión
 * propia y, si al token le quedan menos de 90 s, la renueva: eso dejaría inservible la guardada, que usa la misma
 * renovación. Devuelve null o el fallo; el estado 0 es que no se ha llegado a Auth, por la red o porque no responde.
 */
export async function enviarContrasena(
  acceso: string,
  contrasena: string,
): Promise<{ status: number; code?: string } | null> {
  const respuesta = await fetch(new URL('/auth/v1/user', url), {
    method: 'PUT',
    headers: { apikey: clave, authorization: `Bearer ${acceso}`, 'content-type': 'application/json' },
    body: JSON.stringify({ password: contrasena }),
  }).catch(() => null)
  if (respuesta?.ok) return null
  if (!respuesta || [502, 503, 504].includes(respuesta.status)) return { status: 0 }
  const cuerpo = (await respuesta.json().catch(() => null)) as { error_code?: string } | null
  return { status: respuesta.status, code: cuerpo?.error_code }
}

let temporales = 0

/** Un cliente de usar y tirar: su sesión vive solo en memoria y no toca la guardada. */
export const clienteTemporal = () =>
  createClient(url || 'http://sin-configurar.invalid', clave || 'sin-configurar', {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      // Uno distinto cada vez: auth-js avisa si dos clientes comparten clave.
      storageKey: `cuadripuntos-temporal-${++temporales}`,
    },
  })
