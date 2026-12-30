// Cuentas de las personas. Es la única pieza que usa la clave secreta; las decisiones están en logica.ts.
// La plataforma comprueba el JWT antes de llegar aquí (verify_jwt, activo por defecto) y withSupabase lo vuelve a
// comprobar y responde a las peticiones OPTIONS.
import { withSupabase } from 'npm:@supabase/server@1'
import { manejar, type Accion, type Deps } from './logica.ts'

type Respuesta = { data: unknown; error: { message: string; code?: string } | null }

/** El mensaje de los errores de la base de datos es su código. */
async function rpc<T>(llamada: PromiseLike<Respuesta>): Promise<T> {
  const { data, error } = await llamada
  if (error) throw new Error(error.message)
  return data as T
}

/** De los errores de Auth solo pasa un código: su mensaje puede llevar el correo interno. */
async function auth<R extends { data: unknown; error: { code?: string } | null }>(llamada: PromiseLike<R>) {
  const { data, error } = await llamada
  if (!error) return data as R['data']
  if (error.code === 'email_exists') throw new Error('USUARIO_OCUPADO')
  if (error.code === 'weak_password') throw new Error('CONTRASENA_DEBIL')
  throw new Error('AUTH')
}

export default {
  fetch: withSupabase({ auth: 'user' }, async (peticion, { supabase, supabaseAdmin }) => {
    if (peticion.method !== 'POST') return Response.json({ error: 'ACCION_NO_VALIDA' }, { status: 405 })

    const cuentas = supabaseAdmin.auth.admin
    const deps: Deps = {
      quienLlama: () => rpc(supabase.rpc('mi_perfil')),
      personas: () => rpc(supabase.rpc('admin_personas')),
      crearCuenta: async (correo, contrasena) => {
        const { user } = await auth(cuentas.createUser({ email: correo, password: contrasena, email_confirm: true }))
        return user!.id
      },
      borrarCuenta: async (id) => void (await auth(cuentas.deleteUser(id))),
      // Auth no busca por correo: con un grupo tan pequeño basta una página.
      buscarCuenta: async (correo) => {
        const { users } = await auth(cuentas.listUsers({ page: 1, perPage: 1000 }))
        return users.find((u) => u.email === correo)?.id ?? null
      },
      sinPersona: (authId) => rpc(supabaseAdmin.rpc('srv_cuenta_sin_persona', { p_auth_id: authId })),
      cambiarContrasena: async (id, password) => void (await auth(cuentas.updateUserById(id, { password }))),
      bloquearCuenta: async (id, bloqueada) =>
        void (await auth(cuentas.updateUserById(id, { ban_duration: bloqueada ? '876000h' : 'none' }))),
      crearPersona: (authId, datos) =>
        rpc(
          supabaseAdmin.rpc('srv_crear_persona', {
            p_auth_id: authId,
            p_usuario: datos.usuario,
            p_nombre: datos.nombre,
            p_inicial: datos.inicial,
            p_color: datos.color,
          }),
        ),
      vincular: (id, authId) => rpc(supabaseAdmin.rpc('srv_vincular', { p_id: id, p_auth_id: authId })),
      cuentaDe: (id) => rpc(supabaseAdmin.rpc('srv_cuenta', { p_id: id })),
      activar: (id, activa) => rpc(supabaseAdmin.rpc('srv_activar', { p_id: id, p_activa: activa })),
    }

    const accion = await peticion.json().catch(() => null)
    const { estado, cuerpo } = await manejar(accion as Accion, deps)
    return Response.json(cuerpo, { status: estado })
  }),
}
