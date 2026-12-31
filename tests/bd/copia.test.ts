import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { textoDeCopia, type Copia } from '../../src/lib/copia'
import { crearBd, type Bd } from './bd'

// Aquí solo se usa cómo se escribe el archivo: no hace falta un cliente de Supabase.
vi.mock('../../src/lib/supabase', () => ({}))

const DOMINIO = '@cuadripuntos.invalid'
const TODAS = ['ana', 'benat', 'carla', 'dani', 'eva', 'iker', 'jon', 'maite']

/** Lo que guarda la versión 1 de la copia. */
const VERSION_1 = {
  persona: ['activa', 'admin', 'color', 'id', 'inicial', 'nombre', 'usuario'],
  actividad: ['aprobada_el', 'categoria', 'clave', 'id', 'nombre', 'retirada_desde', 'tipo'],
  valor: ['actividad_id', 'anio', 'puntos'],
  propuesta: [
    'abierta_el', 'actividad_id', 'aprobada', 'autor', 'categoria', 'cerrada_el', 'id', 'nombre', 'puntos', 'tipo',
    'tipo_actividad', 'vence_en', 'votos_no', 'votos_si',
  ],
  voto: ['persona_id', 'propuesta_id', 'si'],
  registro: ['actividad_id', 'creado_en', 'creado_por', 'fecha', 'id'],
  participacion: ['actividad_id', 'estado', 'fecha', 'persona_id', 'registro_id'],
}

const copiar = (bd: Bd, quien = 'ana') => bd.como(quien).rpc<Copia>('admin_copia')
const restaurar = (bd: Bd, copia: unknown) => bd.sql('select privado.restaurar($1)', [copia])
const vacia = () => crearBd({ personas: [] })

/** Lo que hay en todas las tablas de «privado», leído sin pasar por la copia. */
async function contenido(bd: Bd) {
  const tablas = await bd.sql<{ nombre: string }>(
    `select relname as nombre from pg_class where relnamespace = 'privado'::regnamespace and relkind in ('r', 'p')`)
  const filas: Record<string, unknown> = {}
  for (const { nombre } of tablas)
    filas[nombre] = await bd.sql(`select to_jsonb(t) as fila from privado.${nombre} t order by to_jsonb(t)::text`)
  return filas
}
const estaVacia = async (bd: Bd) => Object.values(await contenido(bd)).every((filas) => (filas as []).length === 0)

/** Una base con todos los casos, escritos por las funciones de verdad. */
async function llenar(bd: Bd) {
  const rpc = <T>(quien: string, funcion: string, args?: Record<string, unknown>) => bd.como(quien).rpc<T>(funcion, args)
  const con = (...quienes: string[]) => quienes.map((q) => bd.id(q))
  const votar = async (p_propuesta: string, p_si: boolean, quienes = TODAS.slice(1)) => {
    for (const q of quienes) await rpc(q, 'votar', { p_propuesta, p_si })
  }
  const alta = (p_nombre: string, p_tipo: string, p_categoria: string, p_puntos: number) =>
    rpc<string>('ana', 'proponer_alta', { p_nombre, p_categoria, p_tipo, p_puntos })
  const idDe = async (nombre: string) =>
    (await bd.sql<{ id: string }>('select id from privado.actividad where nombre = $1', [nombre]))[0].id
  const registrar = (quien: string, p_actividad: string, p_fecha: string, ...quienes: string[]) =>
    rpc<{ id: string }>(quien, 'registrar', { p_actividad, p_fecha, p_con: con(...quienes) }).then((r) => r.id)
  const responder = (quien: string, p_registro: string, p_estuve: boolean, p_actividad: string, p_fecha: string) =>
    rpc(quien, 'responder', { p_registro, p_estuve, p_actividad, p_fecha })

  // Aprobadas, rechazada, vencida sin votos y retirada por quien la propuso. Con lo que más estorba en un texto.
  await bd.fijarAhora('2027-03-28T01:59:59.123+01:00')
  await votar(await alta('Pádel «a 2»', 'compartida', 'deporte', 5), true)
  await votar(await alta(`$copia$'); \\ "ñ" 🎾 --`, 'compartida', 'planes', 3), true)
  await votar(await alta('Leer', 'individual', 'retos', 2), true)
  await votar(await alta('Siesta', 'individual', 'retos', 10), false)
  await alta('Caduca', 'individual', 'viajes', 1)
  await rpc('ana', 'retirar_propuesta', { p_propuesta: await alta('Nada', 'individual', 'viajes', 1) })
  const [padel, raro, leer] = [await idDe('Pádel «a 2»'), await idDe(`$copia$'); \\ "ñ" 🎾 --`), await idDe('Leer')]

  await bd.fijarAhora('2027-06-14T12:00:00.654+02:00')
  // Confirmada por todas, por algunas, sin responder, «no estuve» y con quien registró fuera.
  for (const dia of ['2027-06-01', '2027-06-02', '2027-06-03']) {
    const id = await registrar('ana', padel, dia, 'benat', 'carla', 'dani')
    await responder('benat', id, true, padel, dia)
    await responder('carla', id, false, padel, dia)
  }
  await registrar('eva', padel, '2027-06-04', 'iker')
  const sinAutor = await registrar('jon', raro, '2027-05-31', 'maite', 'ana')
  await responder('maite', sinAutor, true, raro, '2027-05-31')
  await responder('ana', sinAutor, true, raro, '2027-05-31')
  await responder('jon', sinAutor, false, raro, '2027-05-31')
  for (const dia of ['2027-02-01', '2027-02-02', '2027-02-03']) await registrar('ana', leer, dia)
  for (const dia of ['2027-04-01', '2027-04-02', '2027-04-03', '2027-04-04', '2027-04-05'])
    await registrar('benat', leer, dia)

  // Cambio de puntos y retirada para 2028, y una votación abierta a medio votar.
  await votar(await rpc('ana', 'proponer_cambio', { p_actividad: leer, p_puntos: 9 }), true)
  await votar(await rpc('ana', 'proponer_retirada', { p_actividad: raro }), true)
  await bd.fijarAhora('2028-01-03T12:00:00+01:00')
  await registrar('ana', leer, '2027-12-31')
  await registrar('ana', leer, '2028-01-01')
  await votar(await alta('Bolos', 'compartida', 'planes', 4), false, ['benat', 'carla'])
  await bd.servicio().rpc('srv_activar', { p_id: bd.id('dani'), p_activa: false })
  await bd.sql(`update privado.persona set auth_id = null where usuario = 'eva'`)
  // El reloj de verdad llega a los microsegundos.
  await bd.sql(`update privado.registro set creado_en = creado_en + interval '321 microseconds'`)
}

let original: Bd
let copia: Copia
beforeAll(async () => {
  original = await crearBd()
  await llenar(original)
  copia = await copiar(original)
})

/** Los bloques de SQL del README, tal como están escritos, por el principio de su contenido. */
const README = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
function delReadme(principio: string) {
  const bloques = [...README.matchAll(/```sql\n([\s\S]*?)```/g)].map(([, sql]) => sql.replaceAll(/^ {3}/gm, ''))
  const encontrados = bloques.filter((sql) => sql.startsWith(principio))
  expect(encontrados, principio).toHaveLength(1)
  return encontrados[0]
}
/** Cambia lo que el README pide cambiar; falla si ya no está escrito así. */
function rellenar(sql: string, cambios: [string, string][]) {
  for (const [hueco, valor] of cambios) {
    expect(sql).toContain(hueco)
    sql = sql.replaceAll(hueco, () => valor)
  }
  return sql
}

/** Una cuenta creada a mano en Authentication. */
async function cuentaNueva(bd: Bd, usuario: string) {
  const id = crypto.randomUUID()
  await bd.sql('insert into auth.users(id, email) values ($1, $2)', [id, usuario + DOMINIO])
  return id
}

describe('admin_copia', () => {
  test('solo para quien administra', async () => {
    await expect(copiar(original, 'benat')).rejects.toThrow('SOLO_ADMIN')
    await expect(original.como(null).rpc('admin_copia')).rejects.toThrow(/permission denied/)
    await expect(original.servicio().rpc('admin_copia')).rejects.toThrow(/permission denied/)
  })

  test('lleva todas las tablas de «privado» con todas sus columnas, salvo la cuenta', async () => {
    const tablas = await original.sql<{ tabla: string; columnas: string[] }>(`
      select relname as tabla, array_agg(attname::text order by attname::text collate "C") as columnas
      from pg_class join pg_attribute on attrelid = pg_class.oid
      where relnamespace = 'privado'::regnamespace and relkind in ('r', 'p') and attnum > 0 and not attisdropped
        and (relname, attname) <> ('persona', 'auth_id')
      group by relname`)
    const enLaBase = Object.fromEntries(tablas.map((t) => [t.tabla, t.columnas]))
    const enLaCopia = Object.fromEntries(Object.entries(copia.tablas)
      .map(([tabla, filas]) => [tabla, [...new Set(filas.flatMap(Object.keys))].sort()]))
    expect(enLaCopia).toEqual(enLaBase)
    // Si esto falla es que una migración ha cambiado las tablas: sube la versión de la copia y enseña a
    // privado.restaurar() a leer también las de antes, que pueden ser las únicas que haya.
    expect(enLaBase).toEqual(VERSION_1)
  })

  test('las tablas van tal cual, sin nada calculado', async () => {
    expect(Object.keys(copia).sort()).toEqual(['creada_en', 'huella', 'tablas', 'version'])
    expect(copia.version).toBe(1)
    expect(new Date(copia.creada_en).toISOString()).toBe('2028-01-03T11:00:00.000Z')
    for (const [tabla, filas] of Object.entries(copia.tablas)) {
      const [{ n }] = await original.sql<{ n: number }>(`select count(*)::int as n from privado.${tabla}`)
      expect(filas.length, tabla).toBe(n)
      expect(n, tabla).toBeGreaterThan(0)
    }
    const cuentas = await original.sql<{ id: string }>('select id from auth.users')
    for (const { id } of cuentas) expect(JSON.stringify(copia)).not.toContain(id)
  })

  test('es una sola foto y no escribe: ni siquiera cierra las votaciones vencidas', async () => {
    // Una función «stable» ve durante toda la llamada lo que había al empezar.
    expect(await original.sql(`select proname, provolatile from pg_proc
      where proname in ('admin_copia', 'contenido_de_la_copia') order by 1`)).toEqual([
      { proname: 'admin_copia', provolatile: 's' }, { proname: 'contenido_de_la_copia', provolatile: 's' },
    ])
    const antes = await contenido(original)
    expect((await copiar(original)).tablas).toEqual(copia.tablas)
    expect(await contenido(original)).toEqual(antes)
  })

  test('sale igual en cualquier zona horaria', async () => {
    const bd = await vacia()
    await restaurar(bd, copia)
    await bd.sql(`set timezone = 'America/New_York'`)
    const [{ tablas }] = await bd.sql<{ tablas: unknown }>('select privado.contenido_de_la_copia() as tablas')
    expect(tablas).toEqual(copia.tablas)
  })
})

describe('restaurar', () => {
  test('en una base vacía deja lo mismo, y con las cuentas vinculadas las pistas son iguales', async () => {
    const bd = await vacia()
    await bd.fijarAhora('2028-01-03T12:00:00+01:00')
    // Como se hace de verdad: el archivo que escribe la web, pegado en el SQL del README.
    const pegar = rellenar(delReadme('select privado.restaurar($copia$'), [
      ['PEGA AQUÍ EL CONTENIDO DEL ARCHIVO', textoDeCopia(copia)],
    ])
    await bd.editor(pegar)
    expect(await bd.sql('select from privado.persona where auth_id is not null')).toEqual([])

    const deAna = await cuentaNueva(bd, 'ana')
    expect(await bd.editor(delReadme('update privado.persona'))).toEqual([{ usuario: 'ana', nombre: 'Ana' }])
    // El resto, con «Dar acceso».
    const cuentas = new Map([['ana', deAna]])
    for (const usuario of TODAS.slice(1)) {
      cuentas.set(usuario, await cuentaNueva(bd, usuario))
      await bd.servicio().rpc('srv_vincular', { p_id: original.id(usuario), p_auth_id: cuentas.get(usuario) })
    }

    expect((await bd.cuenta(deAna).rpc<Copia>('admin_copia')).tablas).toEqual(copia.tablas)
    let conPistas = 0
    for (const usuario of TODAS.filter((u) => u !== 'dani' && u !== 'eva')) {
      for (const p_anio of [2027, 2028]) {
        const pistas = await bd.cuenta(cuentas.get(usuario)!).rpc<{ faltan: number }>('mis_pistas', { p_anio })
        expect(pistas, `${usuario} ${p_anio}`).toEqual(await original.como(usuario).rpc('mis_pistas', { p_anio }))
        if (pistas.faltan === 0) conPistas++
      }
    }
    expect(conPistas).toBeGreaterThan(1)
    // Quien estaba bloqueado sigue estándolo, y lo que estaba a medio votar se puede seguir votando.
    await expect(bd.cuenta(cuentas.get('dani')!).rpc('mi_perfil')).rejects.toThrow('SIN_ACCESO')
    expect(await bd.cuenta(deAna).rpc('votaciones_abiertas')).toEqual(await original.como('ana').rpc('votaciones_abiertas'))
  })

  test('por trozos, como explica el README, también', async () => {
    const bd = await vacia()
    await bd.editor(delReadme('create table privado.trozo'))
    const lineas = textoDeCopia(copia).split('\n')
    const trozos = [lineas.slice(0, 9), lineas.slice(9, 40), lineas.slice(40)].map((t) => t.join('\n'))
    const guardar = (numero: number, texto: string) =>
      bd.editor(rellenar(delReadme('insert into privado.trozo'), [['(1,', `(${numero},`], ['PEGA AQUÍ UN TROZO', texto]]))
    const unir = () => bd.editor(delReadme('select privado.restaurar((select'))

    await guardar(1, trozos[0])
    await guardar(3, trozos[2])
    // Falta el segundo, que son líneas enteras: el texto que queda se puede leer, pero no es la copia.
    await expect(unir()).rejects.toThrow('COPIA_DANADA')
    await expect(guardar(3, trozos[1])).rejects.toThrow(/duplicate key/)
    await guardar(2, trozos[1])
    await unir()
    const [{ tablas }] = await bd.sql<{ tablas: unknown }>('select privado.contenido_de_la_copia() as tablas')
    expect(tablas).toEqual(copia.tablas)
    expect(await bd.sql(`select to_regclass('privado.trozo') as tabla`)).toEqual([{ tabla: null }])
  })

  const cambiada = (cambiar: (c: Copia) => void) => {
    const otra = structuredClone(copia)
    cambiar(otra)
    return otra
  }
  type Fila = Record<string, unknown>
  const fila = (c: Copia, tabla: string, n = 0) => c.tablas[tabla][n] as Fila

  test.each<[string, string, (c: Copia) => void]>([
    ['otra versión', 'VERSION_NO_VALIDA', (c) => Object.assign(c, { version: 2 })],
    ['sin versión', 'VERSION_NO_VALIDA', (c) => Reflect.deleteProperty(c, 'version')],
    ['sin huella', 'COPIA_DANADA', (c) => Reflect.deleteProperty(c, 'huella')],
    ['sin tablas', 'COPIA_DANADA', (c) => Reflect.deleteProperty(c, 'tablas')],
    ['falta una tabla', 'COPIA_DANADA', (c) => Reflect.deleteProperty(c.tablas, 'voto')],
    ['falta una participación', 'COPIA_DANADA', (c) => c.tablas.participacion.pop()],
    ['otros puntos', 'COPIA_DANADA', (c) => Object.assign(fila(c, 'valor'), { puntos: 10 })],
    ['falta una columna que puede ir vacía', 'COPIA_DANADA', (c) => Reflect.deleteProperty(fila(c, 'actividad'), 'retirada_desde')],
    ['alguien más administra', 'COPIA_DANADA', (c) => c.tablas.persona.forEach((p) => Object.assign(p, { admin: true }))],
  ])('%s: %s y no escribe nada', async (_, codigo, cambiar) => {
    const bd = await vacia()
    await expect(restaurar(bd, cambiada(cambiar))).rejects.toThrow(codigo)
    expect(await estaVacia(bd)).toBe(true)
  })

  // Con la huella rehecha: lo que pasaría con una copia de una base con otras tablas.
  test.each<[string, string | RegExp, (c: Copia) => void]>([
    ['una columna de menos', 'ESTRUCTURA_DISTINTA', (c) => Reflect.deleteProperty(fila(c, 'actividad'), 'retirada_desde')],
    ['una columna de más', 'ESTRUCTURA_DISTINTA', (c) => Object.assign(fila(c, 'registro'), { nota: 'x' })],
    ['una cuenta', 'ESTRUCTURA_DISTINTA', (c) => Object.assign(fila(c, 'persona'), { auth_id: null })],
    ['una tabla de más', 'ESTRUCTURA_DISTINTA', (c) => Object.assign(c.tablas, { foto: [] })],
    ['una tabla de menos', 'ESTRUCTURA_DISTINTA', (c) => Reflect.deleteProperty(c.tablas, 'voto')],
    ['un fallo en la última tabla', /foreign key/, (c) => Object.assign(c.tablas.participacion.at(-1)!, { fecha: '2027-01-01' })],
  ])('%s: tampoco deja nada a medias', async (_, codigo, cambiar) => {
    const bd = await vacia()
    const otra = cambiada(cambiar)
    const [{ huella }] = await bd.sql<{ huella: string }>('select privado.huella($1) as huella', [otra.tablas])
    await expect(restaurar(bd, { ...otra, huella })).rejects.toThrow(codigo)
    expect(await estaVacia(bd)).toBe(true)
  })

  test.each([null, 'null', '[]', '3', '"x"', '{}'])('%s no es una copia', async (texto) => {
    const bd = await vacia()
    await expect(bd.sql('select privado.restaurar($1::text::jsonb)', [texto])).rejects.toThrow('VERSION_NO_VALIDA')
  })

  test('un archivo cortado falla en cualquier punto y no escribe nada', async () => {
    const bd = await vacia()
    const texto = textoDeCopia(copia)
    const sql = delReadme('select privado.restaurar($copia$')
    for (const parte of [0, 0.1, 0.5, 0.9, 0.999]) {
      const cortado = texto.slice(0, Math.floor(texto.length * parte))
      await expect(bd.editor(rellenar(sql, [['PEGA AQUÍ EL CONTENIDO DEL ARCHIVO', cortado]]))).rejects.toThrow(
        /invalid input syntax for type json/,
      )
    }
    expect(await estaVacia(bd)).toBe(true)
  })

  test('si ya hay algo, NO_VACIA y no cambia nada', async () => {
    const antes = await contenido(original)
    await expect(restaurar(original, copia)).rejects.toThrow('NO_VACIA')
    expect(await contenido(original)).toEqual(antes)

    // Basta una persona: el primer arranque, por ejemplo.
    const conUna = await crearBd({ personas: [['nora', 'Nora', 'N', '#123456']] })
    await expect(restaurar(conUna, copia)).rejects.toThrow('NO_VACIA')
    expect(await conUna.sql('select usuario from privado.persona')).toEqual([{ usuario: 'nora' }])
  })

  test('solo la puede ejecutar el dueño, y no está en public', async () => {
    expect(await original.sql(`
      select n.nspname as esquema, prosecdef as definer, array(
        select rol from unnest(array['anon', 'authenticated', 'service_role']) as rol
        where has_function_privilege(rol, p.oid, 'execute')
      ) as roles
      from pg_proc p join pg_namespace n on n.oid = pronamespace where proname = 'restaurar'`,
    )).toEqual([{ esquema: 'privado', definer: false, roles: [] }])
    for (const quien of [original.como('ana'), original.como(null), original.servicio()])
      await expect(quien.sql(`select privado.restaurar('{}')`)).rejects.toThrow(/permission denied/)
  })

  test('una copia antigua, guardada como archivo, se sigue pudiendo restaurar', async () => {
    const bd = await vacia()
    const guardada = JSON.parse(readFileSync(new URL('./copia-v1.json', import.meta.url), 'utf8')) as Copia
    await restaurar(bd, guardada)
    const [{ tablas }] = await bd.sql<{ tablas: unknown }>('select privado.contenido_de_la_copia() as tablas')
    expect(tablas).toEqual(guardada.tablas)
  })
})

describe('primer arranque', () => {
  const DATOS: [string, string][] = [['tu-usuario', 'nora'], ['Tu nombre', 'Nora'], ["'T'", "'N'"], ['#ff5a38', '#123456']]

  test('el SQL del README crea a quien administra y la vincula a su cuenta', async () => {
    const bd = await vacia()
    const cuenta = await cuentaNueva(bd, 'nora')
    const sql = rellenar(delReadme('insert into privado.persona'), DATOS)
    expect(await bd.editor(sql)).toEqual([{ usuario: 'nora', nombre: 'Nora' }])
    expect(await bd.cuenta(cuenta).rpc('mi_perfil')).toMatchObject({
      usuario: 'nora', nombre: 'Nora', inicial: 'N', color: '#123456', admin: true,
    })
    await expect(bd.editor(sql)).rejects.toThrow(/duplicate key/)
  })

  test('sin la cuenta no hace nada, tampoco al vincular tras restaurar', async () => {
    const bd = await vacia()
    await cuentaNueva(bd, 'otra')
    expect(await bd.editor(rellenar(delReadme('insert into privado.persona'), DATOS))).toEqual([])
    await restaurar(bd, copia)
    expect(await bd.editor(delReadme('update privado.persona'))).toEqual([])
    // Para ese caso, el README dice cómo averiguar el usuario.
    expect(await bd.editor(delReadme('select usuario from'))).toEqual([{ usuario: 'ana' }])
    // Ni vincula a quien no administra.
    await cuentaNueva(bd, 'benat')
    expect(await bd.editor(delReadme('update privado.persona'))).toEqual([])
  })
})
