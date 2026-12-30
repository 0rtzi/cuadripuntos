import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const clave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const configurado = Boolean(url && clave)

// Sin configurar, el cliente no llega a usarse: App avisa antes. Los valores de relleno evitan que falle al crearse.
export const supabase = createClient(url || 'http://sin-configurar.invalid', clave || 'sin-configurar', {
  auth: { detectSessionInUrl: false },
})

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
