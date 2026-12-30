import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const clave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const configurado = Boolean(url && clave)

// Sin configurar, el cliente no llega a usarse: App avisa antes. Los valores de relleno evitan que falle al crearse.
export const supabase = createClient(url || 'http://sin-configurar.invalid', clave || 'sin-configurar', {
  auth: { detectSessionInUrl: false },
})
