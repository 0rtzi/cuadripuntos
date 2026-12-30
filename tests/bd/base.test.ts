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
      ['estado_temporada', 'mi_perfil', 'personas_activas'].map((nombre) => ({
        nombre, definer: true, ajustes: ['search_path=""'], autenticado: true, anonimo: false, servicio: false,
      })),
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
