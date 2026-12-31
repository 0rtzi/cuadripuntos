import { beforeEach, describe, expect, test } from 'vitest'
import { crearBd, type Bd } from './bd'

const NADIE = '00000000-0000-4000-8000-000000000000'
const HOY = '2027-06-14'
const MARGEN = '2028-01-03T12:00:00+01:00'
const DESTAPE = '2028-01-06T00:00:00+01:00'

type Estado = 'sin_responder' | 'confirmada' | 'no_estuvo'
interface Persona { id: string; nombre: string; estado: Estado }
interface Registro {
  id: string; actividad: string; nombre: string; categoria: string; puntos: number; fecha: string
  es_mio: boolean; mi_estado: Estado; puntua: boolean; editable: boolean; personas: Persona[]
}
interface Pendiente {
  registro: string; actividad: string; nombre: string; fecha: string; creada_en: string; creado_por: string
  personas: Persona[]
}
/** La actividad y la fecha que se tenían delante al responder. */
interface Vista { actividad: string | null; fecha: string | null }

let bd: Bd
let tenis: string
let correr: string
beforeEach(async () => {
  bd = await crearBd()
  await bd.fijarAhora(`${HOY}T12:00:00+02:00`)
  tenis = await actividad('Tenis')
  correr = await actividad('Correr', { tipo: 'individual', puntos: 2 })
})

/** Una actividad ya aprobada, sin pasar por la votación. */
async function actividad(nombre: string, { tipo = 'compartida', puntos = 5, aprobada = '2027-06-01' } = {}) {
  const [{ id }] = await bd.sql<{ id: string }>(
    `insert into privado.actividad(nombre, clave, categoria, tipo, aprobada_el)
     values ($1::text, privado.clave($1::text), 'deporte', $2, $3) returning id`, [nombre, tipo, aprobada])
  await bd.sql('insert into privado.valor(actividad_id, anio, puntos) values ($1, $2, $3)',
    [id, Number(aprobada.slice(0, 4)), puntos])
  return id
}

const ids = (personas: string[]) => personas.map((p) => bd.id(p))
const registrar = (quien: string, p_actividad: string | null, con: string[] = [], p_fecha: string | null = HOY) =>
  bd.como(quien).rpc<{ id: string; falta: string[] }>('registrar', { p_actividad, p_fecha, p_con: ids(con) })
/** Registra y devuelve solo el id. */
const apuntar = async (...args: Parameters<typeof registrar>) => (await registrar(...args)).id
/** Lo que enseña ahora mismo un registro, como lo vería una pantalla recién cargada. */
async function vistaDe(registro: string): Promise<Vista> {
  const [fila] = await bd.sql<Vista>(
    'select actividad_id as actividad, fecha::text as fecha from privado.registro where id = $1', [registro])
  return fila ?? { actividad: null, fecha: null }
}
/** Responde a lo que hay ahora o, si se indica, a lo que se veía antes. */
async function responder(quien: string, p_registro: string, p_estuve: boolean | null, vista?: Vista) {
  const { actividad, fecha } = vista ?? (await vistaDe(p_registro))
  return bd.como(quien).rpc('responder', { p_registro, p_estuve, p_actividad: actividad, p_fecha: fecha })
}
const editar = (quien: string, p_registro: string, p_actividad: string, con: string[], p_fecha = HOY) =>
  bd.como(quien).rpc('editar_registro', { p_registro, p_actividad, p_fecha, p_con: ids(con) })
const borrar = (quien: string, p_registro: string) => bd.como(quien).rpc('borrar_registro', { p_registro })
const anadir = (quien: string, p_registro: string, con: string[]) =>
  bd.como(quien).rpc('anadir_personas', { p_registro, p_con: ids(con) })
const mios = (quien: string, p_anio = 2027) => bd.como(quien).rpc<Registro[]>('mis_registros', { p_anio })
const pendientes = (quien: string) => bd.como(quien).rpc<Pendiente[]>('pendientes')
const bloquear = (quien: string) => bd.servicio().rpc('srv_activar', { p_id: bd.id(quien), p_activa: false })
const retirarDesde = (id: string, anio: number) =>
  bd.sql('update privado.actividad set retirada_desde = $2 where id = $1', [id, anio])

/** Quién puntúa en un registro. */
async function puntuan(registro: string) {
  const filas = await bd.sql<{ usuario: string }>(
    `select usuario from privado.puntuan join privado.persona on persona.id = persona_id
     where registro_id = $1 order by usuario`, [registro])
  return filas.map((f) => f.usuario)
}
async function estados(registro: string) {
  const filas = await bd.sql<{ usuario: string; estado: Estado }>(
    `select usuario, estado from privado.participacion join privado.persona on persona.id = persona_id
     where registro_id = $1`, [registro])
  return Object.fromEntries(filas.map((f) => [f.usuario, f.estado]))
}
const foto = () => bd.sql(`select (select jsonb_agg(r order by r.id) from privado.registro r) as registros,
  (select jsonb_agg(p order by p.registro_id, p.persona_id) from privado.participacion p) as participaciones`)
/** El error completo, para mirar también lo que acompaña al código. */
const error = (promesa: Promise<unknown>) =>
  promesa.then(() => { throw new Error('No ha fallado') }, (e: { message: string; detail?: string; hint?: string }) => e)

describe('quién puntúa', () => {
  test('una individual puntúa al momento', async () => {
    const { id, falta } = await registrar('ana', correr)
    expect(falta).toEqual([])
    expect(await bd.sql('select * from privado.puntuan')).toEqual([{
      registro_id: id, persona_id: bd.id('ana'), actividad_id: correr, fecha: expect.any(Date), anio: 2027, puntos: 2,
    }])
  })

  test('una compartida, cuando hay dos personas confirmadas', async () => {
    const { id, falta } = await registrar('ana', tenis, ['benat'])
    expect(falta).toEqual(['Beñat'])
    expect(await puntuan(id)).toEqual([])
    await responder('benat', id, true)
    expect(await puntuan(id)).toEqual(['ana', 'benat'])
  })

  test('de cuatro, solo quienes confirman', async () => {
    const { id, falta } = await registrar('ana', tenis, ['dani', 'carla', 'benat'])
    expect(falta).toEqual(['Beñat', 'Carla', 'Dani'])
    await responder('benat', id, true)
    await responder('dani', id, false)
    expect(await puntuan(id)).toEqual(['ana', 'benat'])
  })

  test.each([false, null])('si baja a una deja de puntuar, y vuelve si vuelve (%s)', async (respuesta) => {
    const id = await apuntar('ana', tenis, ['benat'])
    await responder('benat', id, true)
    await responder('benat', id, respuesta)
    expect(await puntuan(id)).toEqual([])
    await responder('benat', id, true)
    expect(await puntuan(id)).toEqual(['ana', 'benat'])
  })

  test('puntúan dos aunque quien registró se quite', async () => {
    const id = await apuntar('ana', tenis, ['benat', 'carla'])
    await responder('ana', id, false)
    await responder('benat', id, true)
    expect(await puntuan(id)).toEqual([])
    await responder('carla', id, true)
    expect(await puntuan(id)).toEqual(['benat', 'carla'])
  })

  test('el valor es el del año de la fecha', async () => {
    await bd.sql('insert into privado.valor values ($1, 2028, 9)', [correr])
    await bd.fijarAhora(MARGEN)
    await registrar('ana', correr, [], '2027-12-31')
    await registrar('ana', correr, [], '2028-01-01')
    expect(await bd.sql('select anio, puntos from privado.puntuan order by anio')).toEqual([
      { anio: 2027, puntos: 2 }, { anio: 2028, puntos: 9 },
    ])
    expect(await mios('ana', 2027)).toMatchObject([{ fecha: '2027-12-31', puntos: 2, puntua: true }])
    expect(await mios('ana', 2028)).toMatchObject([{ fecha: '2028-01-01', puntos: 9, puntua: true }])
  })
})

describe('una vez por persona y día', () => {
  test('repetir el mismo día da YA_CUENTA; otro día u otra actividad, no', async () => {
    await registrar('ana', tenis, ['benat'])
    await expect(registrar('ana', tenis, ['carla'])).rejects.toThrow('YA_CUENTA')
    await registrar('ana', tenis, ['benat'], '2027-06-13')
    await registrar('ana', correr)
    await expect(registrar('ana', correr)).rejects.toThrow('YA_CUENTA')
    expect(await mios('ana')).toHaveLength(3)
  })

  test('de dos peticiones iguales a la vez solo entra una', async () => {
    // Con una sola conexión van una detrás de otra: esto no demuestra qué pasa si coinciden de verdad.
    const resultados = await Promise.allSettled([registrar('ana', tenis, ['benat']), registrar('ana', tenis, ['benat'])])
    expect(resultados.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(resultados.find((r) => r.status === 'rejected')!.reason.message).toBe('YA_CUENTA')
    expect(await pendientes('benat')).toHaveLength(1)
  })

  test('el índice lo garantiza por sí solo', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    const otro = await apuntar('carla', tenis, ['ana'])
    await expect(bd.sql(`update privado.participacion set estado = 'confirmada' where registro_id = $1`, [otro]))
      .rejects.toThrow(/participacion_una_al_dia/)
    expect(await estados(id)).toEqual({ ana: 'confirmada', benat: 'sin_responder' })
  })

  test('lo que ya está pendiente de confirmar no se duplica', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    expect(await error(registrar('benat', tenis, ['ana']))).toMatchObject({ message: 'YA_PENDIENTE', detail: id })
    expect(await bd.sql('select id from privado.registro')).toEqual([{ id }])
    // Si no era lo mismo, dice que no estuvo y entonces sí puede.
    await responder('benat', id, false)
    await registrar('benat', tenis, ['carla'])
  })

  test('si ya le cuenta, da YA_CUENTA aunque además tenga otra pendiente', async () => {
    await registrar('benat', tenis, ['carla'])
    await registrar('ana', tenis, ['benat'])
    await expect(registrar('benat', tenis, ['dani'])).rejects.toThrow('YA_CUENTA')
  })

  test('registrar con alguien que ya tiene otra ese día no lo delata: se entera solo esa persona', async () => {
    await registrar('ana', tenis, ['benat'])
    const [{ registro }] = await pendientes('benat')
    await responder('benat', registro, true)
    // Lo mismo que si benat no hubiera hecho nada: eva sirve para comparar.
    const conBenat = await registrar('carla', tenis, ['benat'])
    const conEva = await registrar('dani', tenis, ['eva'])
    expect([conBenat.falta, conEva.falta]).toEqual([['Beñat'], ['Eva']])
    expect(await mios('carla')).toMatchObject([{ puntua: false, personas: [{ nombre: 'Beñat', estado: 'sin_responder' }] }])

    const fallo = await error(responder('benat', conBenat.id, true))
    expect(fallo).toMatchObject({ message: 'YA_CUENTA' })
    expect([fallo.detail, fallo.hint]).toEqual([undefined, undefined])
    await responder('benat', conBenat.id, false)
  })
})

describe('fechas', () => {
  test.each([
    ['2027-06-15', 'FECHA_FUTURA'], ['2031-01-01', 'FECHA_FUTURA'], ['infinity', 'FECHA_FUTURA'],
    ['2026-12-31', 'FECHA_NO_VALIDA'], ['2020-02-01', 'FECHA_NO_VALIDA'], ['-infinity', 'FECHA_NO_VALIDA'],
    [null, 'FECHA_NO_VALIDA'],
  ])('el %s da %s', async (fecha, codigo) => {
    await expect(registrar('ana', correr, [], fecha)).rejects.toThrow(codigo)
    await expect(registrar('ana', tenis, ['benat'], fecha)).rejects.toThrow(codigo)
  })

  test('antes de 2027 no vale ninguna: 2026 no es temporada y 2027 no ha llegado', async () => {
    await bd.fijarAhora('2026-12-31T23:59:59+01:00')
    await expect(registrar('ana', correr, [], '2026-12-31')).rejects.toThrow('FECHA_NO_VALIDA')
    await expect(registrar('ana', correr, [], '2027-01-01')).rejects.toThrow('FECHA_FUTURA')
  })

  test('hoy es el día de Madrid', async () => {
    await bd.fijarAhora('2027-06-14T22:00:00Z')
    await registrar('ana', correr, [], '2027-06-15')
    await bd.fijarAhora('2027-06-15T21:59:59Z')
    await expect(registrar('ana', correr, [], '2027-06-16')).rejects.toThrow('FECHA_FUTURA')
  })

  test('lo aprobado en 2027 o antes vale desde el 1 de enero de 2027', async () => {
    await registrar('ana', correr, [], '2027-01-01')
    await registrar('ana', tenis, ['benat'], '2027-02-10')
    const previa = await actividad('Mus', { aprobada: '2026-12-30' })
    await expect(registrar('ana', previa, ['benat'], '2027-01-01')).resolves.toMatchObject({ falta: ['Beñat'] })
  })

  test('lo aprobado después, solo desde ese día', async () => {
    const padel = await actividad('Pádel', { aprobada: '2028-06-10' })
    await bd.fijarAhora('2028-06-20T12:00:00+02:00')
    await expect(registrar('ana', padel, ['benat'], '2028-05-31')).rejects.toThrow('ANTES_DE_APROBARSE')
    await expect(registrar('ana', padel, ['benat'], '2028-06-09')).rejects.toThrow('ANTES_DE_APROBARSE')
    await registrar('ana', padel, ['benat'], '2028-06-10')
  })

  test('lo aprobado en enero no sirve para diciembre', async () => {
    const padel = await actividad('Pádel', { aprobada: '2028-01-02' })
    await bd.fijarAhora(MARGEN)
    await expect(registrar('ana', padel, ['benat'], '2027-12-31')).rejects.toThrow('ANTES_DE_APROBARSE')
  })

  test('una actividad retirada admite diciembre hasta el destape, pero nada del año nuevo', async () => {
    await retirarDesde(tenis, 2028)
    await bd.fijarAhora(MARGEN)
    await expect(registrar('ana', tenis, ['benat'], '2028-01-02')).rejects.toThrow('NO_DISPONIBLE')
    const id = await apuntar('ana', tenis, ['benat'], '2027-12-31')
    await responder('benat', id, true)
    expect(await puntuan(id)).toEqual(['ana', 'benat'])
  })

  test('hasta el último segundo del 5 de enero se corrige todo lo del año anterior', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    await bd.fijarAhora('2028-01-05T23:59:59+01:00')
    await editar('ana', id, tenis, ['benat', 'carla'], '2027-12-31')
    await anadir('ana', id, ['dani'])
    await responder('benat', id, true)
    await responder('benat', id, null)
    await borrar('ana', id)
    expect(await mios('ana')).toEqual([])
  })

  test('con el año destapado no se toca nada', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    const suelto = await apuntar('ana', correr)
    await bd.fijarAhora(DESTAPE)
    const antes = await foto()
    await expect(registrar('ana', correr, [], '2027-12-31')).rejects.toThrow('ANIO_CERRADO')
    for (const respuesta of [true, false, null]) await expect(responder('benat', id, respuesta)).rejects.toThrow('ANIO_CERRADO')
    await expect(editar('ana', id, tenis, ['benat'])).rejects.toThrow('ANIO_CERRADO')
    await expect(editar('ana', id, tenis, ['benat'], '2028-01-06')).rejects.toThrow('ANIO_CERRADO')
    await expect(anadir('ana', id, ['carla'])).rejects.toThrow('ANIO_CERRADO')
    await expect(borrar('ana', id)).rejects.toThrow('ANIO_CERRADO')
    await expect(borrar('ana', suelto)).rejects.toThrow('ANIO_CERRADO')
    // Tampoco se mueve al año cerrado algo del nuevo.
    const nuevo = await apuntar('ana', correr, [], '2028-01-06')
    await expect(editar('ana', nuevo, correr, [], '2027-12-31')).rejects.toThrow('ANIO_CERRADO')
    await borrar('ana', nuevo)
    expect(await foto()).toEqual(antes)
  })
})

describe('actividad y personas', () => {
  test('una compartida necesita a alguien más, sin contar a quien registra', async () => {
    await expect(registrar('ana', tenis, [])).rejects.toThrow('FALTA_GENTE')
    await expect(registrar('ana', tenis, ['ana', 'ana'])).rejects.toThrow('FALTA_GENTE')
    await expect(bd.como('ana').rpc('registrar', { p_actividad: tenis, p_fecha: HOY, p_con: null })).rejects.toThrow('FALTA_GENTE')
  })

  test('repetir a alguien o incluirse no cambia nada', async () => {
    const id = await apuntar('ana', tenis, ['benat', 'ana', 'benat'])
    expect(await estados(id)).toEqual({ ana: 'confirmada', benat: 'sin_responder' })
  })

  test('una individual no lleva a nadie más', async () => {
    await expect(registrar('ana', correr, ['benat'])).rejects.toThrow('DATOS_NO_VALIDOS')
    await registrar('ana', correr, ['ana'])
  })

  test('no se registra con alguien bloqueado o que no existe', async () => {
    await bloquear('dani')
    await expect(registrar('ana', tenis, ['benat', 'dani'])).rejects.toThrow('PERSONA_NO_VALIDA')
    for (const p_con of [[NADIE], [bd.id('benat'), null]])
      await expect(bd.como('ana').rpc('registrar', { p_actividad: tenis, p_fecha: HOY, p_con })).rejects.toThrow('PERSONA_NO_VALIDA')
    expect(await mios('ana')).toEqual([])
  })

  test('la actividad tiene que existir', async () => {
    await expect(registrar('ana', NADIE)).rejects.toThrow('NO_EXISTE')
    await expect(registrar('ana', null)).rejects.toThrow('NO_EXISTE')
  })

  test('una votación vencida que nadie había cerrado ya cuenta', async () => {
    const p_propuesta = await bd.como('ana').rpc<string>('proponer_alta',
      { p_nombre: 'Museo', p_categoria: 'planes', p_tipo: 'individual', p_puntos: 4 })
    for (const quien of ['benat', 'carla', 'dani']) await bd.como(quien).rpc('votar', { p_propuesta, p_si: true })
    const retirada = await bd.como('ana').rpc<string>('proponer_retirada', { p_actividad: tenis })
    for (const quien of ['benat', 'carla', 'dani']) await bd.como(quien).rpc('votar', { p_propuesta: retirada, p_si: true })
    await bd.fijarAhora('2028-02-01T12:00:00+01:00')
    await expect(registrar('ana', tenis, ['benat'], '2028-02-01')).rejects.toThrow('NO_DISPONIBLE')
    await mios('ana', 2028)
    const [museo] = await bd.sql<{ id: string }>(`select id from privado.actividad where clave = 'museo'`)
    await registrar('ana', museo.id, [], '2028-02-01')
    expect(await mios('ana', 2028)).toMatchObject([{ nombre: 'Museo', categoria: 'planes', puntos: 4 }])
  })
})

describe('responder', () => {
  test('solo quien está en el registro; lo ajeno y lo que no existe dan lo mismo', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    for (const registro of [id, NADIE]) {
      const fallo = await error(responder('dani', registro, true))
      expect([fallo.message, fallo.detail, fallo.hint]).toEqual(['NO_PARTICIPAS', undefined, undefined])
    }
    // También cuando el año ya está cerrado: ni eso se puede averiguar.
    await bd.fijarAhora(DESTAPE)
    await expect(responder('dani', id, true)).rejects.toThrow('NO_PARTICIPAS')
  })

  test('cada cual cambia solo su respuesta', async () => {
    const id = await apuntar('ana', tenis, ['benat', 'carla'])
    await responder('benat', id, true)
    expect(await estados(id)).toEqual({ ana: 'confirmada', benat: 'confirmada', carla: 'sin_responder' })
    await responder('benat', id, null)
    expect(await estados(id)).toEqual({ ana: 'confirmada', benat: 'sin_responder', carla: 'sin_responder' })
    expect(await pendientes('benat')).toHaveLength(1)
  })

  test.each([
    ['la fecha', 'Tenis', '2027-02-01'], ['la actividad', 'Viaje', HOY], ['las dos', 'Viaje', '2027-02-01'],
  ])('una tarjeta antigua no responde a lo nuevo: cambia %s', async (_, nombre, fecha) => {
    const viaje = await actividad('Viaje', { puntos: 10 })
    const id = await apuntar('ana', tenis, ['benat'])
    const [antigua] = await pendientes('benat')
    // Dijo que no, así que ana aún puede editar y él aún tiene «Deshacer» delante.
    await responder('benat', id, false, antigua)
    await editar('ana', id, nombre === 'Viaje' ? viaje : tenis, ['benat'], fecha)
    const antes = await foto()
    for (const respuesta of [true, false, null]) {
      const fallo = await error(responder('benat', id, respuesta, antigua))
      expect([fallo.message, fallo.detail, fallo.hint]).toEqual(['HA_CAMBIADO', undefined, undefined])
    }
    expect(await foto()).toEqual(antes)
    // Al recargar ve lo nuevo y ya puede contestar.
    const [nueva] = await pendientes('benat')
    expect(nueva).toMatchObject({ registro: id, nombre, fecha })
    await responder('benat', id, true, nueva)
    expect(await puntuan(id)).toEqual(['ana', 'benat'])
  })

  test('no decir qué se estaba viendo cuenta como verlo cambiado', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    for (const vista of [{ actividad: null, fecha: HOY }, { actividad: tenis, fecha: null }, { actividad: null, fecha: null }])
      await expect(responder('benat', id, true, vista)).rejects.toThrow('HA_CAMBIADO')
    expect(await estados(id)).toEqual({ ana: 'confirmada', benat: 'sin_responder' })
  })

  test('si solo cambian las personas, la tarjeta antigua sigue valiendo', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    const [antigua] = await pendientes('benat')
    await editar('ana', id, tenis, ['benat', 'carla'])
    await responder('benat', id, true, antigua)
    expect(await puntuan(id)).toEqual(['ana', 'benat'])
  })

  test('HA_CAMBIADO no delata nada a quien no participa ni reabre un año cerrado', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    const otra = { actividad: correr, fecha: '2027-02-01' }
    for (const vista of [otra, { actividad: null, fecha: null }])
      await expect(responder('dani', id, true, vista)).rejects.toThrow('NO_PARTICIPAS')
    await bd.fijarAhora(DESTAPE)
    await expect(responder('benat', id, true, otra)).rejects.toThrow('ANIO_CERRADO')
  })

  test('de una individual no se quita nadie: se borra', async () => {
    const id = await apuntar('ana', correr)
    for (const respuesta of [true, false, null]) await expect(responder('ana', id, respuesta)).rejects.toThrow('DATOS_NO_VALIDOS')
    await borrar('ana', id)
    expect(await mios('ana')).toEqual([])
  })

  test('quien se quitó y registró otra no puede volver a la primera', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    await responder('ana', id, false)
    await registrar('ana', tenis, ['carla'])
    await expect(responder('ana', id, true)).rejects.toThrow('YA_CUENTA')
  })
})

describe('editar, borrar y añadir', () => {
  test('cuando alguien más ha confirmado, ni se edita ni se borra', async () => {
    const id = await apuntar('ana', tenis, ['benat', 'carla'])
    await responder('benat', id, true)
    const antes = await foto()
    await expect(editar('ana', id, tenis, ['benat'], '2027-06-13')).rejects.toThrow('YA_CONFIRMADO')
    await expect(editar('ana', id, tenis, ['benat', 'carla'])).rejects.toThrow('YA_CONFIRMADO')
    await expect(borrar('ana', id)).rejects.toThrow('YA_CONFIRMADO')
    expect(await foto()).toEqual(antes)
    // Pero sí puede quitarse y añadir a alguien.
    await responder('ana', id, false)
    await anadir('ana', id, ['dani'])
    expect(await estados(id)).toEqual({ ana: 'no_estuvo', benat: 'confirmada', carla: 'sin_responder', dani: 'sin_responder' })
    // Y si quien confirmó se echa atrás, se vuelve a poder.
    await responder('benat', id, false)
    await borrar('ana', id)
  })

  test('al cambiar la fecha o la actividad, las respuestas vuelven a empezar', async () => {
    const padel = await actividad('Pádel')
    const id = await apuntar('ana', tenis, ['benat', 'carla'])
    for (const [cual, fecha] of [[tenis, '2027-06-13'], [padel, '2027-06-13']]) {
      await responder('carla', id, false)
      await editar('ana', id, cual, ['benat', 'carla'], fecha)
      expect(await estados(id)).toEqual({ ana: 'confirmada', benat: 'sin_responder', carla: 'sin_responder' })
      expect(await pendientes('carla')).toMatchObject([{ registro: id, fecha }])
    }
    // El día y la actividad de antes quedan libres.
    await registrar('ana', tenis, ['benat'])
    expect(await mios('ana')).toMatchObject([{ fecha: HOY }, { id, actividad: padel, fecha: '2027-06-13' }])
  })

  test('al cambiar solo las personas, las respuestas dadas se conservan', async () => {
    const id = await apuntar('ana', tenis, ['benat', 'carla'])
    await responder('carla', id, false)
    await editar('ana', id, tenis, ['carla', 'dani'])
    expect(await estados(id)).toEqual({ ana: 'confirmada', carla: 'no_estuvo', dani: 'sin_responder' })
    expect(await pendientes('benat')).toEqual([])
    expect(await mios('benat')).toEqual([])
    await expect(responder('benat', id, true)).rejects.toThrow('NO_PARTICIPAS')
  })

  test('quien se quitó sigue fuera al cambiar personas, y vuelve a estar si cambia la fecha', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    await responder('ana', id, false)
    await editar('ana', id, tenis, ['benat', 'carla'])
    expect(await estados(id)).toMatchObject({ ana: 'no_estuvo' })
    await editar('ana', id, tenis, ['benat', 'carla'], '2027-06-13')
    expect(await estados(id)).toMatchObject({ ana: 'confirmada' })
  })

  test('de compartida a individual y al revés', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    await expect(editar('ana', id, correr, ['benat'])).rejects.toThrow('DATOS_NO_VALIDOS')
    await editar('ana', id, correr, [])
    expect(await puntuan(id)).toEqual(['ana'])
    await expect(editar('ana', id, tenis, [])).rejects.toThrow('FALTA_GENTE')
    await editar('ana', id, tenis, ['carla'])
    expect(await puntuan(id)).toEqual([])
    expect(await estados(id)).toEqual({ ana: 'confirmada', carla: 'sin_responder' })
  })

  test('editar no deja repetir lo que ya cuenta ni lo que está pendiente', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    await registrar('ana', tenis, ['carla'], '2027-06-13')
    const deEva = await apuntar('eva', tenis, ['ana'], '2027-06-12')
    const antes = await foto()
    await expect(editar('ana', id, tenis, ['benat'], '2027-06-13')).rejects.toThrow('YA_CUENTA')
    expect(await error(editar('ana', id, tenis, ['benat'], '2027-06-12'))).toMatchObject({ message: 'YA_PENDIENTE', detail: deEva })
    expect(await foto()).toEqual(antes)
  })

  test('editar comprueba lo mismo que registrar y, si falla, no cambia nada', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    await retirarDesde(correr, 2027)
    const antes = await foto()
    await expect(editar('ana', id, tenis, ['benat'], '2027-06-15')).rejects.toThrow('FECHA_FUTURA')
    await expect(editar('ana', id, tenis, ['benat'], '2026-12-31')).rejects.toThrow('FECHA_NO_VALIDA')
    await expect(editar('ana', id, NADIE, ['benat'])).rejects.toThrow('NO_EXISTE')
    await expect(editar('ana', id, correr, [])).rejects.toThrow('NO_DISPONIBLE')
    await expect(bd.como('ana').rpc('editar_registro', {
      p_registro: id, p_actividad: tenis, p_fecha: '2027-06-13', p_con: [NADIE] })).rejects.toThrow('PERSONA_NO_VALIDA')
    expect(await foto()).toEqual(antes)
  })

  test('quien ya estaba puede quedarse aunque le hayan bloqueado; añadir a alguien bloqueado, no', async () => {
    const id = await apuntar('ana', tenis, ['benat', 'carla'])
    await bloquear('carla')
    await bloquear('dani')
    await editar('ana', id, tenis, ['benat', 'carla'], '2027-06-13')
    expect(await estados(id)).toEqual({ ana: 'confirmada', benat: 'sin_responder', carla: 'sin_responder' })
    await anadir('ana', id, ['carla', 'eva'])
    await expect(editar('ana', id, tenis, ['benat', 'dani'])).rejects.toThrow('PERSONA_NO_VALIDA')
    await expect(anadir('ana', id, ['dani'])).rejects.toThrow('PERSONA_NO_VALIDA')
    // Al sacar a alguien bloqueado, ya no se le puede volver a meter.
    await editar('ana', id, tenis, ['benat'])
    await expect(anadir('ana', id, ['carla'])).rejects.toThrow('PERSONA_NO_VALIDA')
  })

  test('añadir a quien ya está no toca su respuesta', async () => {
    const id = await apuntar('ana', tenis, ['benat', 'carla'])
    await responder('benat', id, true)
    await responder('carla', id, false)
    await anadir('ana', id, ['ana', 'benat', 'carla', 'dani', 'dani'])
    await anadir('ana', id, ['dani'])
    expect(await estados(id)).toEqual({ ana: 'confirmada', benat: 'confirmada', carla: 'no_estuvo', dani: 'sin_responder' })
    await expect(anadir('ana', id, [])).rejects.toThrow('FALTA_GENTE')
  })

  test('a una individual no se añade a nadie', async () => {
    const id = await apuntar('ana', correr)
    await expect(anadir('ana', id, ['benat'])).rejects.toThrow('DATOS_NO_VALIDOS')
  })

  test('solo quien lo creó, y sin distinguir lo ajeno de lo que no existe', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    const suelto = await apuntar('ana', correr)
    const antes = await foto()
    // benat participa, dani no; en los dos casos, y con un id inventado, la respuesta es la misma.
    for (const quien of ['benat', 'dani']) {
      for (const registro of [id, suelto, NADIE]) {
        for (const intento of [editar(quien, registro, tenis, ['carla']), borrar(quien, registro), anadir(quien, registro, ['carla'])]) {
          const fallo = await error(intento)
          expect([fallo.message, fallo.detail, fallo.hint]).toEqual(['NO_PARTICIPAS', undefined, undefined])
        }
      }
    }
    expect(await foto()).toEqual(antes)
  })
})

describe('qué se ve', () => {
  test('mis_registros: lo mío, del más reciente al más antiguo y sin campos de más', async () => {
    const viejo = await apuntar('benat', tenis, ['ana', 'carla'], '2027-06-01')
    await responder('ana', viejo, true)
    const nuevo = await apuntar('ana', correr)
    // Igualdad exacta: ni sumas, ni totales, ni recuentos. Ana administra y ve lo mismo que cualquiera.
    expect(await mios('ana')).toEqual([
      {
        id: nuevo, actividad: correr, nombre: 'Correr', categoria: 'deporte', puntos: 2, fecha: HOY,
        es_mio: true, mi_estado: 'confirmada', puntua: true, editable: true, personas: [],
      },
      {
        id: viejo, actividad: tenis, nombre: 'Tenis', categoria: 'deporte', puntos: 5, fecha: '2027-06-01',
        es_mio: false, mi_estado: 'confirmada', puntua: true, editable: false,
        personas: [
          { id: bd.id('benat'), nombre: 'Beñat', estado: 'confirmada' },
          { id: bd.id('carla'), nombre: 'Carla', estado: 'sin_responder' },
        ],
      },
    ])
    expect(await mios('benat')).toMatchObject([{ id: viejo, es_mio: true, editable: false }])
    expect(await mios('carla')).toMatchObject([{ mi_estado: 'sin_responder', puntua: false }])
    for (const anio of [2026, 2028]) expect(await mios('ana', anio)).toEqual([])
  })

  test('editable deja de serlo si alguien confirma o se destapa el año', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    const editable = async () => (await mios('ana'))[0].editable
    expect(await editable()).toBe(true)
    await responder('benat', id, true)
    expect(await editable()).toBe(false)
    await responder('benat', id, false)
    expect(await editable()).toBe(true)
    await bd.fijarAhora(DESTAPE)
    expect(await editable()).toBe(false)
  })

  test('pendientes: del más antiguo al más reciente, solo lo que falta por responder', async () => {
    const nuevo = await apuntar('ana', tenis, ['benat', 'carla'])
    const viejo = await apuntar('carla', tenis, ['benat'], '2027-06-01')
    expect(await pendientes('benat')).toEqual([
      {
        registro: viejo, actividad: tenis, nombre: 'Tenis', fecha: '2027-06-01', creada_en: expect.any(String),
        creado_por: 'Carla',
        personas: [{ id: bd.id('carla'), nombre: 'Carla', estado: 'confirmada' }],
      },
      {
        registro: nuevo, actividad: tenis, nombre: 'Tenis', fecha: HOY, creada_en: expect.any(String),
        creado_por: 'Ana',
        personas: [
          { id: bd.id('ana'), nombre: 'Ana', estado: 'confirmada' },
          { id: bd.id('carla'), nombre: 'Carla', estado: 'sin_responder' },
        ],
      },
    ])
    // Cuándo se apuntó, no cuándo se hizo.
    const [{ creada_en }] = await pendientes('benat')
    expect(new Date(creada_en)).toEqual(new Date(`${HOY}T12:00:00+02:00`))
    await responder('benat', viejo, false)
    await responder('benat', nuevo, true)
    expect(await pendientes('benat')).toEqual([])
    expect(await pendientes('ana')).toEqual([])
  })

  test('pendientes no enseña lo de un año destapado', async () => {
    await registrar('ana', tenis, ['benat'], '2027-06-01')
    await bd.fijarAhora('2028-01-05T23:59:59+01:00')
    expect(await pendientes('benat')).toHaveLength(1)
    await bd.fijarAhora(DESTAPE)
    expect(await pendientes('benat')).toEqual([])
  })

  test('quien no participa no nota nada de lo que hacen los demás, tampoco quien administra', async () => {
    const vista = async (quien: string) => {
      const lecturas = ['pendientes', 'catalogo', 'votaciones_abiertas', 'ultimas_votaciones', 'personas_activas',
        'estado_temporada', 'mi_perfil']
      return [await mios(quien), ...(await Promise.all(lecturas.map((f) => bd.como(quien).rpc(f))))]
    }
    const antes = [await vista('dani'), await vista('ana')]
    const id = await apuntar('benat', tenis, ['carla'])
    await responder('carla', id, true)
    await registrar('benat', correr)
    expect([await vista('dani'), await vista('ana')]).toEqual(antes)
    expect(await mios('dani')).toEqual([])
    expect(await pendientes('dani')).toEqual([])
  })

  test('nadie lee las tablas ni la vista, y sin haber entrado no se llama a nada', async () => {
    for (const tabla of ['registro', 'participacion', 'puntuan'])
      for (const quien of ['ana', 'benat', null])
        await expect(bd.como(quien).sql(`select * from privado.${tabla}`)).rejects.toThrow(/permission denied/)
    await expect(bd.como(null).rpc('pendientes')).rejects.toThrow(/permission denied/)
    await expect(bd.como(null).rpc('mis_registros', { p_anio: 2027 })).rejects.toThrow(/permission denied/)
  })
})

describe('bloqueos', () => {
  test('a quien está bloqueado, o bloquean mientras espera su turno, no se le deja pasar', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    const llamadas: [string, Record<string, unknown>?][] = [
      ['registrar', { p_actividad: correr, p_fecha: HOY, p_con: [] }],
      ['responder', { p_registro: id, p_estuve: false, p_actividad: tenis, p_fecha: HOY }],
      ['editar_registro', { p_registro: id, p_actividad: correr, p_fecha: HOY, p_con: [] }],
      ['borrar_registro', { p_registro: id }],
      ['anadir_personas', { p_registro: id, p_con: [bd.id('carla')] }],
      ['mis_registros', { p_anio: 2027 }],
      ['pendientes'],
    ]
    const nadiePasa = async () => {
      for (const [funcion, args] of llamadas)
        await expect(bd.como('ana').rpc(funcion, args), funcion).rejects.toThrow('SIN_ACCESO')
    }
    // Con una sola conexión no se puede esperar de verdad: el bloqueo llega justo cuando se obtiene el cerrojo.
    await bd.sql(`create or replace function privado.cerrar_propuestas() returns void language sql set search_path = ''
      as 'update privado.persona set activa = false'`)
    await nadiePasa()
    await bd.sql(`update privado.persona set activa = false where usuario = 'ana'`)
    await nadiePasa()
  })

  test('lo ya confirmado por alguien bloqueado sigue puntuando', async () => {
    const id = await apuntar('ana', tenis, ['benat'])
    await responder('benat', id, true)
    await bloquear('benat')
    expect(await puntuan(id)).toEqual(['ana', 'benat'])
    await expect(borrar('ana', id)).rejects.toThrow('YA_CONFIRMADO')
  })
})
