import { beforeEach, describe, expect, test } from 'vitest'
import { crearBd, type Bd } from './bd'

let bd: Bd
beforeEach(async () => {
  bd = await crearBd()
})

describe('temporadas', () => {
  test.each([
    ['2027-01-03T12:00:00+01:00', { anio: 2027, proximo_destape: '2028-01-06', dias: 368, margen_anio: null, destapados: [] }],
    ['2027-06-14T12:00:00+02:00', { anio: 2027, proximo_destape: '2028-01-06', dias: 206, margen_anio: null, destapados: [] }],
    ['2028-01-03T12:00:00+01:00', { anio: 2028, proximo_destape: '2028-01-06', dias: 3, margen_anio: 2027, destapados: [] }],
    ['2028-01-05T22:59:59Z', { anio: 2028, proximo_destape: '2028-01-06', dias: 1, margen_anio: 2027, destapados: [] }],
    ['2028-01-05T23:00:00Z', { anio: 2028, proximo_destape: '2029-01-06', dias: 366, margen_anio: null, destapados: [2027] }],
  ])('temporada en %s', async (ahora, esperado) => {
    await bd.fijarAhora(ahora)
    expect(await bd.como('ana').rpc('estado_temporada')).toMatchObject(esperado)
  })

  test('antes de 2027 la temporada en curso ya es la primera', async () => {
    await bd.fijarAhora('2026-12-30T12:00:00+01:00')
    expect(await bd.como('ana').rpc('estado_temporada')).toEqual({
      hoy: '2026-12-30', anio: 2027, proximo_destape: '2028-01-06', dias: 372, margen_anio: null, destapados: [],
    })
  })

  test('el día cambia a medianoche en hora de Madrid', async () => {
    await bd.fijarAhora('2027-06-14T22:00:00Z')
    expect(await bd.como('ana').rpc('estado_temporada')).toMatchObject({ hoy: '2027-06-15' })
  })
})

describe('personas', () => {
  test('mi_perfil devuelve solo lo propio', async () => {
    expect(await bd.como('benat').rpc('mi_perfil')).toEqual({
      id: bd.id('benat'), usuario: 'benat', nombre: 'Beñat', inicial: 'B', color: '#2b48e0', admin: false,
    })
    expect(await bd.como('ana').rpc('mi_perfil')).toMatchObject({ admin: true })
  })

  test('personas_activas no incluye a quien está bloqueado', async () => {
    await bd.sql(`update privado.persona set activa = false where usuario = 'dani'`)
    const personas = await bd.como('benat').rpc<{ nombre: string }[]>('personas_activas')
    expect(personas.map((p) => p.nombre)).toEqual(['Ana', 'Beñat', 'Carla', 'Eva', 'Iker', 'Jon', 'Maite'])
    expect(personas[0]).toEqual({ id: bd.id('ana'), nombre: 'Ana', inicial: 'A', color: '#ff5a38' })
  })

  test('una persona bloqueada pierde el acceso al momento', async () => {
    await bd.sql(`update privado.persona set activa = false where usuario = 'dani'`)
    for (const funcion of ['mi_perfil', 'personas_activas', 'estado_temporada'])
      await expect(bd.como('dani').rpc(funcion)).rejects.toThrow('SIN_ACCESO')
  })

  test('una cuenta borrada deja a la persona sin acceso, pero no la borra', async () => {
    await bd.sql(`delete from auth.users
      where id = (select auth_id from privado.persona where usuario = 'dani')`)
    await expect(bd.como('dani').rpc('mi_perfil')).rejects.toThrow('SIN_ACCESO')
    expect(await bd.sql(`select auth_id from privado.persona where usuario = 'dani'`)).toEqual([{ auth_id: null }])
  })

  test.each(['A', 'a', 'con espacio', 'beñat', 'x'.repeat(21)])('no admite el usuario «%s»', async (usuario) => {
    await expect(
      bd.sql(`insert into privado.persona(usuario, nombre, inicial, color) values ($1, 'X', 'X', '#000000')`, [usuario]),
    ).rejects.toThrow(/check constraint/)
  })

  test('exigir_admin solo deja pasar al administrador', async () => {
    // Ninguna función expuesta lo usa todavía: se prueba con la sesión puesta, como dueño.
    const exigir = async (usuario: string) => {
      await bd.sql(
        `select set_config('request.jwt.claim.sub', auth_id::text, false) from privado.persona where usuario = $1`,
        [usuario],
      )
      await bd.sql('select privado.exigir_admin()')
    }
    await expect(exigir('ana')).resolves.toBeUndefined()
    await expect(exigir('benat')).rejects.toThrow('SOLO_ADMIN')
  })
})

describe('administrar personas', () => {
  const NUEVA = { p_usuario: 'nora', p_nombre: 'Nora', p_inicial: 'N', p_color: '#123456' }

  async function cuentaNueva() {
    const authId = crypto.randomUUID()
    await bd.sql('insert into auth.users(id) values ($1)', [authId])
    return authId
  }

  test('admin_personas enseña a todas, también bloqueadas y sin cuenta, y solo lo necesario', async () => {
    await bd.sql(`update privado.persona set activa = false where usuario = 'dani'`)
    await bd.sql(`update privado.persona set auth_id = null where usuario = 'eva'`)
    const personas = await bd.como('ana').rpc<{ usuario: string }[]>('admin_personas')
    expect(personas).toHaveLength(8)
    expect(personas.find((p) => p.usuario === 'ana')).toEqual({
      id: bd.id('ana'), usuario: 'ana', nombre: 'Ana', inicial: 'A', color: '#ff5a38',
      activa: true, admin: true, con_acceso: true,
    })
    expect(personas.find((p) => p.usuario === 'dani')).toMatchObject({ activa: false, con_acceso: true })
    expect(personas.find((p) => p.usuario === 'eva')).toMatchObject({ activa: true, con_acceso: false })
  })

  test('solo quien administra lista y edita', async () => {
    await expect(bd.como('benat').rpc('admin_personas')).rejects.toThrow('SOLO_ADMIN')
    const cambio = { p_id: bd.id('carla'), p_nombre: 'X', p_inicial: 'X', p_color: '#000000' }
    await expect(bd.como('benat').rpc('admin_editar_persona', cambio)).rejects.toThrow('SOLO_ADMIN')
    await expect(bd.como(null).rpc('admin_personas')).rejects.toThrow(/permission denied/)
    expect(await bd.como('carla').rpc('mi_perfil')).toMatchObject({ nombre: 'Carla' })
  })

  test('un administrador bloqueado ya no administra', async () => {
    await bd.sql(`update privado.persona set activa = false where usuario = 'ana'`)
    await expect(bd.como('ana').rpc('admin_personas')).rejects.toThrow('SIN_ACCESO')
  })

  test('editar recorta los espacios y normaliza inicial y color', async () => {
    await bd.como('ana').rpc('admin_editar_persona', {
      p_id: bd.id('carla'), p_nombre: '  Carlota ', p_inicial: ' ñ ', p_color: ' #ABCDEF ',
    })
    expect(await bd.como('carla').rpc('mi_perfil')).toMatchObject({
      usuario: 'carla', nombre: 'Carlota', inicial: 'Ñ', color: '#abcdef',
    })
  })

  test.each([
    [{ p_nombre: '   ' }, 'DATOS_NO_VALIDOS'],
    [{ p_nombre: 'x'.repeat(31) }, 'DATOS_NO_VALIDOS'],
    [{ p_nombre: null }, 'DATOS_NO_VALIDOS'],
    [{ p_inicial: 'AB' }, 'DATOS_NO_VALIDOS'],
    [{ p_inicial: '' }, 'DATOS_NO_VALIDOS'],
    [{ p_color: 'red' }, 'DATOS_NO_VALIDOS'],
    [{ p_color: '#FF5A38' }, 'COLOR_OCUPADO'],
    [{ p_id: '00000000-0000-4000-8000-000000000000' }, 'NO_EXISTE'],
  ])('editar con %o da %s', async (cambio, codigo) => {
    const datos = { p_id: bd.id('carla'), p_nombre: 'Carla', p_inicial: 'C', p_color: '#ffc72e', ...cambio }
    await expect(bd.como('ana').rpc('admin_editar_persona', datos)).rejects.toThrow(codigo)
  })

  test('las funciones del servicio no se llaman desde la web, ni siendo administrador', async () => {
    const authId = await cuentaNueva()
    for (const quien of ['ana', 'benat', null]) {
      const sesion = bd.como(quien)
      await expect(sesion.rpc('srv_cuenta_sin_persona', { p_auth_id: authId })).rejects.toThrow(/permission denied/)
      await expect(sesion.rpc('srv_cuenta', { p_id: bd.id('dani') })).rejects.toThrow(/permission denied/)
      await expect(sesion.rpc('srv_activar', { p_id: bd.id('dani'), p_activa: false })).rejects.toThrow(/permission denied/)
      await expect(sesion.rpc('srv_vincular', { p_id: bd.id('dani'), p_auth_id: authId })).rejects.toThrow(/permission denied/)
      await expect(sesion.rpc('srv_crear_persona', { p_auth_id: authId, ...NUEVA })).rejects.toThrow(/permission denied/)
    }
  })

  test('el rol de servicio no lee tablas', async () => {
    await expect(bd.servicio().sql('select * from privado.persona')).rejects.toThrow(/permission denied/)
  })

  test('srv_crear_persona crea a alguien que ya puede entrar', async () => {
    const authId = await cuentaNueva()
    const id = await bd.servicio().rpc('srv_crear_persona', { p_auth_id: authId, ...NUEVA })
    expect(await bd.cuenta(authId).rpc('mi_perfil')).toEqual({
      id, usuario: 'nora', nombre: 'Nora', inicial: 'N', color: '#123456', admin: false,
    })
  })

  test.each([
    [{ p_usuario: 'ana' }, 'USUARIO_OCUPADO'],
    [{ p_color: '#ff5a38' }, 'COLOR_OCUPADO'],
    [{ p_usuario: 'con espacio' }, 'DATOS_NO_VALIDOS'],
    [{ p_nombre: '' }, 'DATOS_NO_VALIDOS'],
  ])('srv_crear_persona con %o da %s', async (cambio, codigo) => {
    const p_auth_id = await cuentaNueva()
    await expect(bd.servicio().rpc('srv_crear_persona', { p_auth_id, ...NUEVA, ...cambio })).rejects.toThrow(codigo)
  })

  test('srv_vincular solo da cuenta a quien no la tiene', async () => {
    const authId = await cuentaNueva()
    await expect(bd.servicio().rpc('srv_vincular', { p_id: bd.id('eva'), p_auth_id: authId })).rejects.toThrow('YA_TIENE_ACCESO')
    await bd.sql(`update privado.persona set auth_id = null where usuario = 'eva'`)
    await bd.servicio().rpc('srv_vincular', { p_id: bd.id('eva'), p_auth_id: authId })
    expect(await bd.cuenta(authId).rpc('mi_perfil')).toMatchObject({ usuario: 'eva' })
    const nadie = '00000000-0000-4000-8000-000000000000'
    await expect(bd.servicio().rpc('srv_vincular', { p_id: nadie, p_auth_id: authId })).rejects.toThrow('NO_EXISTE')
  })

  test('srv_cuenta_sin_persona solo dice que sí cuando nadie la tiene, tampoco alguien bloqueado', async () => {
    const sinPersona = (p_auth_id: string | null) => bd.servicio().rpc('srv_cuenta_sin_persona', { p_auth_id })
    const [{ auth_id }] = await bd.sql<{ auth_id: string }>(`select auth_id from privado.persona where usuario = 'dani'`)
    await bd.sql(`update privado.persona set activa = false where usuario = 'dani'`)
    expect(await sinPersona(auth_id)).toBe(false)
    expect(await sinPersona(await cuentaNueva())).toBe(true)
    expect(await sinPersona(null)).toBe(false)
  })

  test('srv_cuenta dice la cuenta de cada persona sin cambiar nada', async () => {
    const [{ auth_id }] = await bd.sql<{ auth_id: string }>(`select auth_id from privado.persona where usuario = 'dani'`)
    await bd.sql(`update privado.persona set activa = false where usuario = 'dani'`)
    await bd.sql(`update privado.persona set auth_id = null where usuario = 'eva'`)
    expect(await bd.servicio().rpc('srv_cuenta', { p_id: bd.id('dani') })).toBe(auth_id)
    expect(await bd.servicio().rpc('srv_cuenta', { p_id: bd.id('eva') })).toBeNull()
    expect(await bd.sql(`select usuario from privado.persona where not activa`)).toEqual([{ usuario: 'dani' }])
    // «stable»: Postgres no le deja escribir.
    expect(await bd.sql(`select provolatile as tipo from pg_proc where proname = 'srv_cuenta'`)).toEqual([{ tipo: 's' }])
    const nadie = '00000000-0000-4000-8000-000000000000'
    await expect(bd.servicio().rpc('srv_cuenta', { p_id: nadie })).rejects.toThrow('NO_EXISTE')
  })

  test('srv_activar bloquea al momento, desbloquea y devuelve la cuenta', async () => {
    const [{ auth_id }] = await bd.sql<{ auth_id: string }>(`select auth_id from privado.persona where usuario = 'dani'`)
    expect(await bd.servicio().rpc('srv_activar', { p_id: bd.id('dani'), p_activa: false })).toBe(auth_id)
    await expect(bd.como('dani').rpc('mi_perfil')).rejects.toThrow('SIN_ACCESO')
    expect(await bd.servicio().rpc('srv_activar', { p_id: bd.id('dani'), p_activa: true })).toBe(auth_id)
    await expect(bd.como('dani').rpc('mi_perfil')).resolves.toMatchObject({ usuario: 'dani' })
    const nadie = '00000000-0000-4000-8000-000000000000'
    await expect(bd.servicio().rpc('srv_activar', { p_id: nadie, p_activa: false })).rejects.toThrow('NO_EXISTE')
  })
})

describe('permisos', () => {
  test('nadie lee tablas ni usa funciones internas', async () => {
    for (const quien of ['ana', 'benat', null]) {
      await expect(bd.como(quien).sql('select * from privado.persona')).rejects.toThrow(/permission denied/)
      await expect(bd.como(quien).sql('select privado.destapado(2027)')).rejects.toThrow(/permission denied/)
    }
    await expect(bd.como(null).rpc('mi_perfil')).rejects.toThrow(/permission denied/)
  })

  test('las funciones expuestas son seguras y solo para quien ha entrado', async () => {
    const funciones = await bd.sql(`
      select proname as nombre, prosecdef as definer, proconfig as ajustes,
        has_function_privilege('authenticated', oid, 'execute') as autenticado,
        has_function_privilege('anon', oid, 'execute') as anonimo,
        has_function_privilege('service_role', oid, 'execute') as servicio
      from pg_proc where pronamespace = 'public'::regnamespace order by proname`)
    expect(funciones).toEqual(
      [
        ...[
          'admin_copia', 'admin_corregir_actividad', 'admin_editar_persona', 'admin_personas', 'anadir_personas', 'borrar_registro',
          'catalogo', 'editar_registro', 'estado_temporada', 'mi_perfil', 'mis_pistas', 'mis_registros', 'pendientes',
          'personas_activas', 'proponer_alta', 'proponer_cambio', 'proponer_retirada', 'registrar', 'responder',
          'retirar_propuesta', 'ultimas_votaciones', 'votaciones_abiertas', 'votar',
        ].map((nombre) => ({ nombre, autenticado: true, servicio: false })),
        // Solo para la Edge Function.
        ...['srv_activar', 'srv_crear_persona', 'srv_cuenta', 'srv_cuenta_sin_persona', 'srv_vincular'].map((nombre) => ({
          nombre, autenticado: false, servicio: true,
        })),
      ]
        .sort((a, b) => a.nombre.localeCompare(b.nombre))
        .map((funcion) => ({ ...funcion, definer: true, ajustes: ['search_path=""'], anonimo: false })),
    )
  })

  test('ningún rol de la web ni el de servicio ejecuta funciones internas', async () => {
    const funciones = await bd.sql<{ nombre: string; concedida: boolean }>(`
      select p.proname as nombre, bool_or(has_function_privilege(rol, p.oid, 'execute')) as concedida
      from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) as rol
      where p.pronamespace = 'privado'::regnamespace
      group by p.oid, p.proname`)
    expect(funciones.length).toBeGreaterThan(0)
    expect(funciones.filter((f) => f.concedida)).toEqual([])
  })

  test('lo que se cree después en public nace sin permisos', async () => {
    await bd.sql('create table public.nueva(id serial)')
    await bd.sql(`create function public.nueva_funcion() returns int language sql as 'select 1'`)
    for (const rol of ['anon', 'authenticated', 'service_role']) {
      const [permisos] = await bd.sql(
        `select has_table_privilege($1, 'public.nueva', 'select') as tabla,
           has_sequence_privilege($1, 'public.nueva_id_seq', 'usage') as secuencia,
           has_function_privilege($1, 'public.nueva_funcion()', 'execute') as funcion`,
        [rol],
      )
      expect(permisos, rol).toEqual({ tabla: false, secuencia: false, funcion: false })
    }
  })

  test('no hay tablas en public y todas las de privado tienen RLS', async () => {
    const tablas = await bd.sql<{ esquema: string; rls: boolean }>(`
      select relnamespace::regnamespace::text as esquema, relrowsecurity as rls
      from pg_class
      where relkind in ('r', 'p') and relnamespace::regnamespace::text in ('public', 'privado')`)
    expect(tablas.filter((t) => t.esquema === 'public')).toEqual([])
    const privadas = tablas.filter((t) => t.esquema === 'privado')
    expect(privadas.length).toBeGreaterThan(0)
    expect(privadas.filter((t) => !t.rls)).toEqual([])
  })
})
