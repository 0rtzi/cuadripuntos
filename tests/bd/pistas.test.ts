import { beforeEach, describe, expect, test } from 'vitest'
import { crearBd, type Bd } from './bd'

const HOY = '2027-06-14T12:00:00+02:00'
const MARGEN = '2028-01-03T12:00:00+01:00'
const DESTAPE = '2028-01-06T00:00:00+01:00'

let bd: Bd
beforeEach(async () => {
  bd = await crearBd()
  await bd.fijarAhora(HOY)
})

/** Una actividad ya aprobada, sin pasar por la votación. */
async function actividad(nombre: string, categoria: string, puntos: number, tipo = 'compartida') {
  const [{ id }] = await bd.sql<{ id: string }>(
    `insert into privado.actividad(nombre, clave, categoria, tipo, aprobada_el)
     values ($1::text, privado.clave($1::text), $2, $3, '2027-01-01') returning id`, [nombre, categoria, tipo])
  await bd.sql('insert into privado.valor(actividad_id, anio, puntos) values ($1, 2027, $2)', [id, puntos])
  return id
}

/** Registra y confirman todas las personas indicadas. */
async function hecho(quien: string, p_actividad: string, p_fecha: string, con: string[] = [], confirman = con) {
  const { id } = await bd.como(quien).rpc<{ id: string }>('registrar', {
    p_actividad, p_fecha, p_con: con.map((c) => bd.id(c)),
  })
  for (const otra of confirman)
    await bd.como(otra).rpc('responder', { p_registro: id, p_estuve: true, p_actividad, p_fecha })
  return id
}

const pistas = (quien: string, p_anio: number | null = 2027) => bd.como(quien).rpc<any>('mis_pistas', { p_anio })

/** `veces` registros individuales de `puntos` puntos, en días seguidos. */
async function individuales(quien: string, categoria: string, puntos: number, dias: string[]) {
  const id = await actividad(`${categoria} ${puntos} ${dias[0]}`, categoria, puntos, 'individual')
  for (const dia of dias) await hecho(quien, id, dia)
}

/** El ejemplo del plan: tenis ×2 y cena en marzo, museo ×2 en enero. Ana suma 20. */
async function ejemplo() {
  const tenis = await actividad('Tenis', 'deporte', 5)
  const cena = await actividad('Cena', 'comida', 6)
  const museo = await actividad('Museo', 'planes', 2, 'individual')
  await hecho('ana', tenis, '2027-03-01', ['benat'])
  await hecho('ana', tenis, '2027-03-08', ['benat'])
  await hecho('ana', cena, '2027-03-09', ['carla'])
  await hecho('ana', museo, '2027-01-02')
  await hecho('ana', museo, '2027-01-03')
}

describe('las pistas', () => {
  test('reparto en diez cuadros, meses en cuatro tamaños, mejor mes y con quién', async () => {
    await ejemplo()
    expect(await pistas('ana')).toEqual({
      faltan: 0,
      categorias: [
        { categoria: 'deporte', decimos: 5 },
        { categoria: 'comida', decimos: 3 },
        { categoria: 'planes', decimos: 2 },
      ],
      meses: [1, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      mejor_mes: 3,
      companero: { id: bd.id('benat'), nombre: 'Beñat' },
    })
  })

  test('con 3 registros que puntúan solo dice que faltan 2', async () => {
    const tenis = await actividad('Tenis', 'deporte', 5)
    await individuales('ana', 'planes', 2, ['2027-01-02', '2027-01-03'])
    await hecho('ana', tenis, '2027-03-01', ['benat'])
    // Sin confirmar no puntúa, así que no cuenta.
    await hecho('ana', tenis, '2027-03-08', ['benat'], [])
    expect(await pistas('ana')).toEqual({ faltan: 2 })
    expect(await pistas('benat')).toEqual({ faltan: 4 })
    expect(await pistas('carla')).toEqual({ faltan: 5 })
  })

  test('tres categorías iguales suman diez cuadros, y el que sobra es de la primera', async () => {
    await individuales('ana', 'retos', 3, ['2027-02-01', '2027-02-02'])
    await individuales('ana', 'comida', 3, ['2027-02-01', '2027-02-02'])
    await individuales('ana', 'viajes', 3, ['2027-02-01', '2027-02-02'])
    expect((await pistas('ana')).categorias).toEqual([
      { categoria: 'comida', decimos: 4 },
      { categoria: 'viajes', decimos: 3 },
      { categoria: 'retos', decimos: 3 },
    ])
  })

  test('los cuadros que sobran van a los restos mayores, y lo que no llega a uno no sale', async () => {
    // 31, 33, 35 y 1 de 100: 3,1 + 3,3 + 3,5 + 0,1.
    const dias = (n: number) => Array.from({ length: n }, (_, i) => `2027-02-${String(i + 1).padStart(2, '0')}`)
    await individuales('ana', 'deporte', 10, dias(3))
    await individuales('ana', 'deporte', 1, dias(1))
    await individuales('ana', 'comida', 10, dias(3))
    await individuales('ana', 'comida', 3, dias(1))
    await individuales('ana', 'planes', 10, dias(3))
    await individuales('ana', 'planes', 5, dias(1))
    await individuales('ana', 'retos', 1, dias(1))
    expect((await pistas('ana')).categorias).toEqual([
      { categoria: 'deporte', decimos: 3 },
      { categoria: 'comida', decimos: 3 },
      { categoria: 'planes', decimos: 4 },
    ])
  })

  test('cada mes, respecto al mejor: por poco que sea, un punto pequeño', async () => {
    await individuales('ana', 'retos', 8, ['2027-01-01'])
    await individuales('ana', 'retos', 6, ['2027-02-01'])
    await individuales('ana', 'retos', 4, ['2027-03-01'])
    await individuales('ana', 'retos', 5, ['2027-04-01'])
    await individuales('ana', 'retos', 1, ['2027-05-01'])
    expect((await pistas('ana')).meses).toEqual([4, 3, 2, 3, 1, 0, 0, 0, 0, 0, 0, 0])
  })

  test('de dos meses o dos personas empatadas, lo más reciente', async () => {
    const tenis = await actividad('Tenis', 'deporte', 5)
    const cena = await actividad('Cena', 'comida', 5)
    await hecho('ana', tenis, '2027-05-01', ['carla'])
    await hecho('ana', tenis, '2027-02-01', ['benat'])
    await hecho('ana', cena, '2027-02-02', ['benat'])
    await hecho('ana', cena, '2027-05-02', ['carla'])
    await individuales('ana', 'planes', 1, ['2027-01-01'])
    expect(await pistas('ana')).toMatchObject({ mejor_mes: 5, companero: { nombre: 'Carla' } })
  })

  test('con quien más: solo cuenta quien confirma, y en lo que puntúa para mí', async () => {
    const tenis = await actividad('Tenis', 'deporte', 5)
    for (const dia of ['2027-03-01', '2027-03-02', '2027-03-03'])
      await hecho('ana', tenis, dia, ['benat', 'carla'], ['carla'])
    // Aquí Ana no confirma: puntúa para Beñat y Dani, no para ella.
    for (const dia of ['2027-04-01', '2027-04-02', '2027-04-03', '2027-04-04'])
      await hecho('benat', tenis, dia, ['ana', 'dani'], ['dani'])
    await individuales('ana', 'planes', 1, ['2027-01-01', '2027-01-02'])
    expect((await pistas('ana')).companero).toEqual({ id: bd.id('carla'), nombre: 'Carla' })
  })

  test('sin quedadas no hay compañero', async () => {
    await individuales('ana', 'retos', 1, ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'])
    expect((await pistas('ana')).companero).toBeNull()
  })

  test('lo que hacen los demás no cambia mis pistas', async () => {
    await ejemplo()
    const antes = await pistas('ana')
    await individuales('benat', 'viajes', 10, ['2027-04-01', '2027-04-02', '2027-04-03'])
    expect(await pistas('ana')).toEqual(antes)
  })

  test('usa el valor de cada año y no mezcla temporadas', async () => {
    await individuales('ana', 'retos', 2, ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'])
    await bd.fijarAhora(MARGEN)
    expect(await pistas('ana', 2028)).toEqual({ faltan: 5 })
    expect(await pistas('ana', 2027)).toMatchObject({ faltan: 0, mejor_mes: 1 })
    await bd.fijarAhora(DESTAPE)
    expect(await pistas('ana', 2027)).toMatchObject({ faltan: 0 })
  })

  test('una votación vencida que nadie había cerrado ya cuenta', async () => {
    const mus = await actividad('Mus', 'planes', 5, 'individual')
    await bd.como('ana').rpc('proponer_cambio', { p_actividad: mus, p_puntos: 9 })
    await bd.fijarAhora('2027-06-30T12:00:00+02:00')
    await pistas('benat')
    expect(await bd.sql('select from privado.propuesta where cerrada_el is null')).toEqual([])
  })
})

describe('qué años', () => {
  test.each([null, 2026, 2028])('en 2027, %s no vale', async (anio) => {
    await expect(pistas('ana', anio)).rejects.toThrow('DATOS_NO_VALIDOS')
  })

  test('antes de 2027 la temporada ya es la primera', async () => {
    await bd.fijarAhora('2026-12-30T12:00:00+01:00')
    expect(await pistas('ana')).toEqual({ faltan: 5 })
  })
})

test('solo para quien tiene acceso', async () => {
  await expect(bd.como(null).rpc('mis_pistas', { p_anio: 2027 })).rejects.toThrow(/permission denied/)
  await bd.servicio().rpc('srv_activar', { p_id: bd.id('dani'), p_activa: false })
  await expect(pistas('dani')).rejects.toThrow('SIN_ACCESO')
})

test('ninguna función expuesta devuelve totales', async () => {
  await ejemplo()
  // Con esto Ana suma 47 y Beñat 37: ningún valor de una actividad llega a tanto.
  await individuales('ana', 'viajes', 9, ['2027-05-01', '2027-05-02', '2027-05-03'])
  await individuales('benat', 'viajes', 9, ['2027-05-05', '2027-05-06', '2027-05-07'])
  const [{ actividad_id: id }] = await bd.sql<{ actividad_id: string }>('select actividad_id from privado.registro limit 1')
  const nueva = { p_nombre: 'Mus', p_categoria: 'planes', p_tipo: 'compartida', p_puntos: 3 }
  const p_propuesta = await bd.como('carla').rpc('proponer_alta', { ...nueva, p_nombre: 'Yoga' })
  const p_registro = await hecho('carla', await actividad('Cine', 'planes', 1), '2027-06-01', ['ana', 'benat'], [])
  const cine = { p_actividad: (await bd.sql<{ id: string }>(`select id from privado.actividad where nombre = 'Cine'`))[0].id }

  /** Con qué se llama a cada una. Las que no salen aquí no llevan parámetros. */
  const argumentos: Record<string, Record<string, unknown>> = {
    admin_corregir_actividad: { p_id: id, p_nombre: 'Tenis de mesa', p_categoria: 'deporte' },
    admin_editar_persona: { p_id: bd.id('carla'), p_nombre: 'Carla', p_inicial: 'C', p_color: '#ffc72e' },
    anadir_personas: { p_registro, p_con: [bd.id('dani')] },
    borrar_registro: { p_registro },
    editar_registro: { p_registro, ...cine, p_fecha: '2027-06-02', p_con: [bd.id('dani')] },
    mis_pistas: { p_anio: 2027 },
    mis_registros: { p_anio: 2027 },
    proponer_alta: nueva,
    proponer_cambio: { p_actividad: id, p_puntos: 7 },
    proponer_retirada: cine,
    registrar: { ...cine, p_fecha: '2027-06-03', p_con: [bd.id('dani')] },
    responder: { p_registro, p_estuve: true, ...cine, p_fecha: '2027-06-01' },
    retirar_propuesta: { p_propuesta },
    votar: { p_propuesta, p_si: true },
  }
  const funciones = await bd.sql<{ nombre: string; parametros: number }>(`
    select proname as nombre, pronargs as parametros from pg_proc
    where pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', oid, 'execute')
    order by proname`)
  expect(funciones.map((f) => f.nombre)).toContain('mis_pistas')
  // Si se expone otra con parámetros, hay que añadirla aquí.
  expect(funciones.filter((f) => f.parametros > 0).map((f) => f.nombre)).toEqual(Object.keys(argumentos))

  const claves: string[] = []
  const numeros: number[] = []
  const mirar = (valor: unknown) => {
    if (typeof valor === 'number') numeros.push(valor)
    if (valor === null || typeof valor !== 'object') return
    if (!Array.isArray(valor)) claves.push(...Object.keys(valor))
    Object.values(valor).forEach(mirar)
  }
  const leidas = new Set<string>()
  for (const quien of ['ana', 'benat']) {
    for (const { nombre } of funciones) {
      // Las que cambian algo pueden negarse; lo que importa es que, contesten lo que contesten, no haya totales.
      await bd.como(quien).rpc(nombre, argumentos[nombre]).then(
        (valor) => {
          leidas.add(nombre)
          mirar(valor)
        },
        (e: { message: string }) => expect(e.message).toMatch(/^[A-Z_]+$/),
      )
    }
  }
  expect(leidas).toContain('mis_pistas')
  expect(leidas).toContain('mis_registros')
  expect(claves.filter((c) => /total|suma|puesto|clasificacion/i.test(c))).toEqual([])
  expect(numeros).not.toContain(47)
  expect(numeros).not.toContain(37)
})
