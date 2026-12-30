import { beforeEach, describe, expect, test } from 'vitest'
import { crearBd, type Bd } from './bd'

const TODAS = ['ana', 'benat', 'carla', 'dani', 'eva', 'iker', 'jon', 'maite']
const NADIE = '00000000-0000-4000-8000-000000000000'
const PADEL = { p_nombre: 'Pádel', p_categoria: 'deporte', p_tipo: 'compartida', p_puntos: 5 }
const INICIO = '2027-06-01T12:00:00+02:00'
const HORA = 3_600_000
const DIA = 24 * HORA

interface Votacion {
  id: string; tipo: string; nombre: string; categoria: string; tipo_actividad: string
  puntos: number | null; puntos_antes: number | null; autor: string; creada_en: string; vence_en: string
  han_votado: number; activas: number; mi_voto: boolean | null; es_mia: boolean
}
interface Actividad {
  id: string; nombre: string; categoria: string; tipo: string; puntos: number
  puntos_proximo_anio: number; retirada_desde: number | null; aprobada_el: string
}
interface Resultado { nombre: string; tipo: string; aprobada: boolean; si: number; no: number; cerrada_el: string }

let bd: Bd
let reloj: number
beforeEach(async () => {
  bd = await crearBd()
  await ir(INICIO)
})

async function ir(iso: string) {
  reloj = Date.parse(iso)
  await bd.fijarAhora(iso)
}
const pasan = (ms: number) => ir(new Date(reloj + ms).toISOString())

const abiertas = (quien = 'ana') => bd.como(quien).rpc<Votacion[]>('votaciones_abiertas')
const catalogo = (quien = 'ana') => bd.como(quien).rpc<Actividad[]>('catalogo')
const ultimas = (quien = 'ana') => bd.como(quien).rpc<Resultado[]>('ultimas_votaciones')

const proponer = (quien = 'ana', cambios: object = {}) =>
  bd.como(quien).rpc<string>('proponer_alta', { ...PADEL, ...cambios })
const cambiar = (p_actividad: string, p_puntos: number | null, quien = 'ana') =>
  bd.como(quien).rpc<string>('proponer_cambio', { p_actividad, p_puntos })
const retirar = (p_actividad: string, quien = 'ana') =>
  bd.como(quien).rpc<string>('proponer_retirada', { p_actividad })
const votar = (quien: string, p_propuesta: string, p_si: boolean | null) =>
  bd.como(quien).rpc('votar', { p_propuesta, p_si })
const activar = (quien: string, p_activa: boolean) =>
  bd.servicio().rpc('srv_activar', { p_id: bd.id(quien), p_activa })
const corregir = (p_id: string, p_nombre: string | null, p_categoria: string | null = 'deporte', quien = 'ana') =>
  bd.como(quien).rpc('admin_corregir_actividad', { p_id, p_nombre, p_categoria })

/** Votan sí todas menos quien propuso, así que se cierra en el momento. */
async function aprobar(propuesta: string, autor = 'ana') {
  for (const quien of TODAS.filter((q) => q !== autor)) await votar(quien, propuesta, true)
}
/** Deja una actividad aprobada en el momento actual y devuelve su id. */
async function crearActividad(cambios: object = {}) {
  const propuesta = await proponer('ana', cambios)
  await aprobar(propuesta)
  const [{ actividad_id }] = await bd.sql<{ actividad_id: string }>(
    'select actividad_id from privado.propuesta where id = $1', [propuesta])
  return actividad_id
}
async function puntos(actividad: string, anio: number) {
  const [fila] = await bd.sql<{ puntos: number | null }>('select privado.puntos($1, $2) as puntos', [actividad, anio])
  return fila.puntos
}

describe('cuándo se cierra y quién gana', () => {
  test.each([
    ['mayoría', ['benat', 'carla'], ['dani'], true],
    ['empate', ['benat'], ['carla', 'dani'], false],
    ['participación insuficiente', ['benat', 'carla'], [], false],
    ['participación justa', ['benat', 'carla', 'dani'], [], true],
  ])('%s: ana propone, votan sí %j y no %j', async (_, sies, noes, aprobada) => {
    const propuesta = await proponer()
    for (const quien of sies) await votar(quien, propuesta, true)
    for (const quien of noes) await votar(quien, propuesta, false)
    await pasan(7 * DIA)
    expect(await abiertas()).toEqual([])
    const [resultado] = await ultimas()
    expect(resultado).toMatchObject({ nombre: 'Pádel', tipo: 'alta', aprobada, si: sies.length + 1, no: noes.length })
    expect(await catalogo()).toHaveLength(aprobada ? 1 : 0)
  })

  test('si votan las 8 se cierra en ese momento', async () => {
    const propuesta = await proponer()
    await pasan(DIA)
    for (const quien of TODAS.slice(1, 7)) await votar(quien, propuesta, true)
    expect(await abiertas()).toHaveLength(1)
    await votar('maite', propuesta, false)
    expect(await abiertas()).toEqual([])
    const [resultado] = await ultimas()
    expect(resultado).toMatchObject({ aprobada: true, si: 7, no: 1 })
    expect(Date.parse(resultado.cerrada_el)).toBe(reloj)
  })

  test('a los 6 días y 23 horas sigue abierta aunque ya tenga los votos', async () => {
    const propuesta = await proponer()
    for (const quien of ['benat', 'carla', 'dani']) await votar(quien, propuesta, true)
    await pasan(7 * DIA - HORA)
    expect(await abiertas()).toHaveLength(1)
    expect(await catalogo()).toEqual([])
  })

  test('una sola persona activa aprueba al proponer', async () => {
    for (const quien of TODAS.slice(1)) await activar(quien, false)
    await proponer()
    expect(await abiertas()).toEqual([])
    expect(await catalogo()).toMatchObject([{ nombre: 'Pádel' }])
  })

  test('lo vencido se cierra con su fecha y en orden de vencimiento, aunque se consulte semanas después', async () => {
    await proponer('ana', { p_nombre: 'Primera' })
    await pasan(DIA)
    await proponer('ana', { p_nombre: 'Segunda' })
    await pasan(40 * DIA)
    const resultados = await ultimas()
    expect(resultados.map((r) => r.nombre)).toEqual(['Segunda', 'Primera'])
    expect(resultados.map((r) => Date.parse(r.cerrada_el))).toEqual(
      [8, 7].map((dias) => Date.parse(INICIO) + dias * DIA))
  })

  test('el resultado se aplica una sola vez', async () => {
    const actividad = await crearActividad()
    await aprobar(await cambiar(actividad, 8))
    const foto = () => bd.sql(`select (select jsonb_agg(a) from privado.actividad a) as actividades,
      (select jsonb_agg(v) from privado.valor v) as valores, (select jsonb_agg(p) from privado.propuesta p) as propuestas`)
    const antes = await foto()
    await pasan(30 * DIA)
    await catalogo()
    await ultimas('benat')
    expect(await foto()).toEqual(antes)
  })
})

describe('bloqueos', () => {
  test('un bloqueo posterior no cambia un resultado ya fijado', async () => {
    const propuesta = await proponer()
    for (const quien of ['benat', 'carla']) await votar(quien, propuesta, true)
    await pasan(7 * DIA)
    // Nadie ha consultado aún: es el propio bloqueo el que cierra lo vencido, con las 8 de entonces.
    await activar('jon', false)
    await activar('maite', false)
    expect(await ultimas()).toMatchObject([{ aprobada: false, si: 3, no: 0 }])
    expect(await catalogo()).toEqual([])
  })

  test('crear a alguien tampoco cambia lo vencido', async () => {
    const propuesta = await proponer()
    for (const quien of ['benat', 'carla', 'dani']) await votar(quien, propuesta, true)
    await pasan(7 * DIA)
    await crearNora()
    expect(await ultimas()).toMatchObject([{ aprobada: true, si: 4, no: 0 }])
  })

  test('quien llega con la votación abierta cuenta para ella', async () => {
    const propuesta = await proponer()
    for (const quien of ['benat', 'carla', 'dani']) await votar(quien, propuesta, true)
    await crearNora()
    expect(await abiertas()).toMatchObject([{ han_votado: 4, activas: 9 }])
    await pasan(7 * DIA)
    expect(await ultimas()).toMatchObject([{ aprobada: false, si: 4 }])
  })

  test('bloquear a la única que falta cierra la votación', async () => {
    const propuesta = await proponer()
    for (const quien of TODAS.slice(1, 7)) await votar(quien, propuesta, true)
    await activar('maite', false)
    const [{ cerradas }] = await bd.sql<{ cerradas: number }>(
      'select count(*)::int as cerradas from privado.propuesta where cerrada_el is not null')
    expect(cerradas).toBe(1)
    expect(await ultimas()).toMatchObject([{ aprobada: true, si: 7, no: 0 }])
  })

  test('los votos de quien está bloqueado no cuentan, y vuelven si se desbloquea a tiempo', async () => {
    const propuesta = await proponer()
    await votar('benat', propuesta, false)
    await votar('carla', propuesta, false)
    await votar('dani', propuesta, true)
    await activar('carla', false)
    expect(await abiertas()).toMatchObject([{ han_votado: 3, activas: 7 }])
    await activar('carla', true)
    expect(await abiertas()).toMatchObject([{ han_votado: 4, activas: 8 }])
    await activar('benat', false)
    await votar('eva', propuesta, true)
    await pasan(7 * DIA)
    expect(await ultimas()).toMatchObject([{ aprobada: true, si: 3, no: 1 }])
  })

  test('una persona bloqueada no puede usar ninguna función', async () => {
    const propuesta = await proponer()
    await activar('dani', false)
    await expect(abiertas('dani')).rejects.toThrow('SIN_ACCESO')
    await expect(votar('dani', propuesta, true)).rejects.toThrow('SIN_ACCESO')
    await expect(proponer('dani', { p_nombre: 'Otra' })).rejects.toThrow('SIN_ACCESO')
  })

  async function crearNora() {
    const p_auth_id = crypto.randomUUID()
    await bd.sql('insert into auth.users(id) values ($1)', [p_auth_id])
    await bd.servicio().rpc('srv_crear_persona', {
      p_auth_id, p_usuario: 'nora', p_nombre: 'Nora', p_inicial: 'N', p_color: '#123456',
    })
  }
})

describe('nombres', () => {
  test.each([
    ['Pádel', 'padel'], ['  PADEL ', 'padel'], ['Pa\u0301del', 'padel'], ['Cena  de\u00a0 Navidad', 'cena de navidad'],
    ['Peña', 'peña'], ['PEN\u0303A', 'peña'], ['Pena', 'pena'], ['Plaça', 'plaça'], ['Pingüino', 'pinguino'],
  ])('la clave de «%s» es «%s»', async (nombre, clave) => {
    expect(await bd.sql('select privado.clave($1) as clave', [nombre])).toEqual([{ clave }])
  })

  test.each(['padel ', 'PADEL', '  Pádel'])('con «Pádel» vigente no se admite «%s»', async (p_nombre) => {
    await crearActividad()
    await expect(proponer('benat', { p_nombre })).rejects.toThrow('NOMBRE_REPETIDO')
  })

  test('tampoco si solo está propuesta; si se rechaza, se puede volver a proponer', async () => {
    await proponer()
    await expect(proponer('benat', { p_nombre: 'PADEL' })).rejects.toThrow('NOMBRE_REPETIDO')
    await pasan(7 * DIA)
    await proponer('benat', { p_nombre: 'PADEL' })
    expect(await abiertas()).toMatchObject([{ nombre: 'PADEL', autor: 'Beñat' }])
  })

  test('el nombre de una actividad retirada queda libre el 1 de enero, no antes', async () => {
    const vieja = await crearActividad()
    await aprobar(await retirar(vieja))
    await ir('2027-12-31T23:59:59+01:00')
    await expect(proponer()).rejects.toThrow('NOMBRE_REPETIDO')
    await ir('2028-01-01T00:00:00+01:00')
    const nueva = await crearActividad({ p_puntos: 7 })
    expect(nueva).not.toBe(vieja)
    // Hasta el destape siguen las dos: la vieja, solo para lo que falte de diciembre.
    expect(await catalogo()).toMatchObject([{ id: nueva, puntos: 7 }, { id: vieja, puntos: 5 }])
    expect(await puntos(vieja, 2027)).toBe(5)
  })

  test('se guarda recortado y con espacios simples', async () => {
    await proponer('ana', { p_nombre: '  Cena   de  Navidad ' })
    expect(await abiertas()).toMatchObject([{ nombre: 'Cena de Navidad' }])
  })
})

describe('proponer', () => {
  test.each([
    [{ p_puntos: 0 }, 'PUNTOS_NO_VALIDOS'], [{ p_puntos: 11 }, 'PUNTOS_NO_VALIDOS'], [{ p_puntos: null }, 'PUNTOS_NO_VALIDOS'],
    [{ p_nombre: '   ' }, 'DATOS_NO_VALIDOS'], [{ p_nombre: null }, 'DATOS_NO_VALIDOS'],
    [{ p_nombre: 'x'.repeat(41) }, 'DATOS_NO_VALIDOS'],
    [{ p_categoria: 'otra' }, 'DATOS_NO_VALIDOS'], [{ p_categoria: null }, 'DATOS_NO_VALIDOS'],
    [{ p_tipo: 'otro' }, 'DATOS_NO_VALIDOS'], [{ p_tipo: null }, 'DATOS_NO_VALIDOS'],
  ])('un alta con %o da %s', async (cambios, codigo) => {
    await expect(proponer('ana', cambios)).rejects.toThrow(codigo)
    expect(await abiertas()).toEqual([])
  })

  test.each([{ p_nombre: 'x'.repeat(40) }, { p_puntos: 1 }, { p_puntos: 10 }])('admite %o', async (cambios) => {
    await proponer('ana', cambios)
    expect(await abiertas()).toHaveLength(1)
  })

  test('un cambio necesita puntos del 1 al 10 y distintos de los que ya va a tener', async () => {
    const actividad = await crearActividad()
    for (const p of [0, 11, null]) await expect(cambiar(actividad, p)).rejects.toThrow('PUNTOS_NO_VALIDOS')
    await expect(cambiar(actividad, 5)).rejects.toThrow('PUNTOS_IGUALES')
    await aprobar(await cambiar(actividad, 8))
    // En 2027 sigue valiendo 5, pero desde 2028 ya valdrá 8.
    await expect(cambiar(actividad, 8)).rejects.toThrow('PUNTOS_IGUALES')
    await cambiar(actividad, 5)
    expect(await abiertas()).toMatchObject([{ puntos: 5, puntos_antes: 8 }])
  })

  test('una sola propuesta abierta por actividad', async () => {
    const actividad = await crearActividad()
    await cambiar(actividad, 8)
    await expect(cambiar(actividad, 9, 'benat')).rejects.toThrow('YA_HAY_PROPUESTA')
    await expect(retirar(actividad, 'benat')).rejects.toThrow('YA_HAY_PROPUESTA')
    await pasan(7 * DIA)
    await expect(retirar(actividad, 'benat')).resolves.toEqual(expect.any(String))
  })

  test('nada sobre una actividad retirada, a punto de retirarse o que no existe', async () => {
    const actividad = await crearActividad()
    await aprobar(await retirar(actividad))
    for (const momento of [INICIO, '2028-02-01T12:00:00+01:00']) {
      await ir(momento)
      await expect(cambiar(actividad, 8)).rejects.toThrow('NO_DISPONIBLE')
      await expect(retirar(actividad)).rejects.toThrow('NO_DISPONIBLE')
    }
    await expect(cambiar(NADIE, 8)).rejects.toThrow('NO_EXISTE')
    await expect(retirar(NADIE)).rejects.toThrow('NO_EXISTE')
  })
})

describe('desde cuándo se aplica', () => {
  test('un alta vale desde el año de su cierre, con su fecha en Madrid', async () => {
    const actividad = await crearActividad()
    expect(await catalogo('benat')).toEqual([{
      id: actividad, nombre: 'Pádel', categoria: 'deporte', tipo: 'compartida', puntos: 5, puntos_proximo_anio: 5,
      retirada_desde: null, aprobada_el: '2027-06-01',
    }])
    expect(await puntos(actividad, 2026)).toBeNull()
    expect(await puntos(actividad, 2027)).toBe(5)
    expect(await puntos(actividad, 2040)).toBe(5)
  })

  test('un alta que vence el 1 de enero en Madrid es del año nuevo, aunque en UTC aún sea el viejo', async () => {
    await ir('2027-12-25T00:30:00+01:00')
    const propuesta = await proponer()
    for (const quien of ['benat', 'carla', 'dani']) await votar(quien, propuesta, true)
    await ir('2028-03-01T12:00:00+01:00')
    const [actividad] = await catalogo()
    expect(actividad.aprobada_el).toBe('2028-01-01')
    expect(await puntos(actividad.id, 2027)).toBeNull()
    expect(await puntos(actividad.id, 2028)).toBe(5)
  })

  test('lo aprobado antes de 2027 vale desde 2027', async () => {
    await ir('2026-12-30T12:00:00+01:00')
    const actividad = await crearActividad()
    expect(await catalogo()).toMatchObject([{ puntos: 5, aprobada_el: '2026-12-30' }])
    expect(await puntos(actividad, 2026)).toBeNull()
    expect(await puntos(actividad, 2027)).toBe(5)
  })

  test('un cambio de puntos se aplica el año siguiente', async () => {
    const actividad = await crearActividad()
    await aprobar(await cambiar(actividad, 8))
    expect(await puntos(actividad, 2027)).toBe(5)
    expect(await puntos(actividad, 2028)).toBe(8)
    expect(await catalogo()).toMatchObject([{ puntos: 5, puntos_proximo_anio: 8 }])
    await ir('2028-01-01T00:00:00+01:00')
    expect(await catalogo()).toMatchObject([{ puntos: 8, puntos_proximo_anio: 8 }])
  })

  test('dos cambios el mismo año: vale el último', async () => {
    const actividad = await crearActividad()
    await aprobar(await cambiar(actividad, 8))
    await aprobar(await cambiar(actividad, 3))
    expect(await puntos(actividad, 2027)).toBe(5)
    expect(await puntos(actividad, 2028)).toBe(3)
  })

  test('un cambio abierto el 28 de diciembre que cierra el 4 de enero espera un año más', async () => {
    const actividad = await crearActividad()
    await ir('2027-12-28T12:00:00+01:00')
    const propuesta = await cambiar(actividad, 8)
    for (const quien of ['benat', 'carla', 'dani']) await votar(quien, propuesta, true)
    await ir('2028-02-01T12:00:00+01:00')
    expect(await catalogo()).toMatchObject([{ puntos: 5, puntos_proximo_anio: 8 }])
    expect(await puntos(actividad, 2028)).toBe(5)
    expect(await puntos(actividad, 2029)).toBe(8)
  })

  test('una actividad retirada sigue en el catálogo hasta el destape, para poder registrar diciembre', async () => {
    const actividad = await crearActividad()
    // En enero solo sirve para diciembre, así que enseña lo que valía entonces y no el cambio que ya no llegó a usarse.
    await aprobar(await cambiar(actividad, 8))
    await aprobar(await retirar(actividad))
    for (const momento of ['2027-12-31T23:59:59+01:00', '2028-01-01T00:00:00+01:00', '2028-01-05T23:59:59+01:00']) {
      await ir(momento)
      expect(await catalogo(), momento).toMatchObject([{ id: actividad, retirada_desde: 2028, puntos: 5 }])
    }
    await ir('2028-01-06T00:00:00+01:00')
    expect(await catalogo()).toEqual([])
    expect(await puntos(actividad, 2027)).toBe(5)
  })

  test('el margen de enero solo recupera lo retirado ese mismo año, y en 2027 nada', async () => {
    await ir('2026-12-01T12:00:00+01:00')
    await aprobar(await retirar(await crearActividad()))
    await ir('2027-01-03T12:00:00+01:00')
    // Lo retirado desde 2027 no se puede registrar nunca: diciembre de 2026 no es de ninguna temporada.
    expect(await catalogo()).toEqual([])
    const cena = await crearActividad({ p_nombre: 'Cena' })
    await aprobar(await retirar(cena))
    await ir('2029-01-03T12:00:00+01:00')
    expect(await catalogo()).toEqual([])
  })

  test('lo rechazado no cambia nada', async () => {
    const actividad = await crearActividad()
    await cambiar(actividad, 8)
    await pasan(7 * DIA)
    await retirar(actividad)
    await pasan(7 * DIA)
    expect(await catalogo()).toMatchObject([{ puntos: 5, puntos_proximo_anio: 5, retirada_desde: null }])
  })
})

describe('votar y retirar', () => {
  test('el voto se cambia y se quita mientras siga abierta', async () => {
    const propuesta = await proponer()
    const vista = async () => {
      const [{ mi_voto, han_votado }] = await abiertas('benat')
      return [mi_voto, han_votado]
    }
    expect(await vista()).toEqual([null, 1])
    await votar('benat', propuesta, true)
    expect(await vista()).toEqual([true, 2])
    await votar('benat', propuesta, false)
    expect(await vista()).toEqual([false, 2])
    await votar('benat', propuesta, null)
    await votar('benat', propuesta, null)
    expect(await vista()).toEqual([null, 1])
  })

  test('en lo cerrado no se vota ni se retira', async () => {
    const vencida = await proponer()
    await pasan(7 * DIA)
    for (const voto of [true, false, null]) await expect(votar('benat', vencida, voto)).rejects.toThrow('VOTACION_CERRADA')
    await expect(bd.como('ana').rpc('retirar_propuesta', { p_propuesta: vencida })).rejects.toThrow('VOTACION_CERRADA')
    expect(await ultimas()).toMatchObject([{ aprobada: false, si: 1, no: 0 }])
  })

  test('solo quien propone retira su propuesta, y entonces desaparece', async () => {
    const propuesta = await proponer()
    await votar('carla', propuesta, true)
    await expect(bd.como('benat').rpc('retirar_propuesta', { p_propuesta: propuesta })).rejects.toThrow('NO_ES_TUYA')
    await bd.como('ana').rpc('retirar_propuesta', { p_propuesta: propuesta })
    expect(await abiertas()).toEqual([])
    expect(await ultimas()).toEqual([])
    await expect(votar('dani', propuesta, true)).rejects.toThrow('NO_EXISTE')
    await expect(bd.como('ana').rpc('retirar_propuesta', { p_propuesta: propuesta })).rejects.toThrow('NO_EXISTE')
    // Tampoco quien administra retira lo ajeno.
    const ajena = await proponer('benat')
    await expect(bd.como('ana').rpc('retirar_propuesta', { p_propuesta: ajena })).rejects.toThrow('NO_ES_TUYA')
  })
})

describe('qué se ve', () => {
  test('una votación abierta enseña cuántos han votado y mi voto, nada más', async () => {
    const propuesta = await proponer()
    await votar('benat', propuesta, true)
    await votar('carla', propuesta, false)
    const comun = {
      id: propuesta, tipo: 'alta', nombre: 'Pádel', categoria: 'deporte', tipo_actividad: 'compartida', puntos: 5,
      puntos_antes: null, autor: 'Ana', creada_en: expect.any(String), vence_en: expect.any(String), han_votado: 3,
      activas: 8,
    }
    // Igualdad exacta: ningún campo de más. Tampoco para ana, que administra.
    expect(await abiertas('ana')).toEqual([{ ...comun, mi_voto: true, es_mia: true }])
    expect(await abiertas('carla')).toEqual([{ ...comun, mi_voto: false, es_mia: false }])
    expect(await abiertas('dani')).toEqual([{ ...comun, mi_voto: null, es_mia: false }])
    const [{ creada_en, vence_en }] = await abiertas()
    expect(new Date(creada_en)).toEqual(new Date(INICIO))
    expect(Date.parse(vence_en)).toBe(reloj + 7 * DIA)
  })

  test('el sentido de los votos no cambia nada de lo que ven los demás', async () => {
    const una = await proponer('ana', { p_nombre: 'Una' })
    await pasan(HORA)
    const otra = await proponer('ana', { p_nombre: 'Otra' })
    const vistas: unknown[] = []
    for (const [a, b] of [[true, false], [false, true]]) {
      for (const quien of ['benat', 'carla', 'dani']) {
        await votar(quien, una, a)
        await votar(quien, otra, b)
      }
      vistas.push([await abiertas('eva'), await ultimas('eva'), await catalogo('eva')])
    }
    expect(vistas[0]).toEqual(vistas[1])
    expect((await abiertas()).map((v) => v.nombre)).toEqual(['Una', 'Otra'])
  })

  test('cambios y retiradas enseñan la actividad y su valor anterior', async () => {
    const padel = await crearActividad()
    const cena = await crearActividad({ p_nombre: 'Cena', p_categoria: 'comida', p_puntos: 3 })
    await cambiar(padel, 8, 'benat')
    await pasan(HORA)
    await retirar(cena, 'benat')
    expect(await abiertas()).toMatchObject([
      { tipo: 'cambio', nombre: 'Pádel', categoria: 'deporte', tipo_actividad: 'compartida', puntos: 8, puntos_antes: 5 },
      { tipo: 'retirada', nombre: 'Cena', categoria: 'comida', tipo_actividad: 'compartida', puntos: null, puntos_antes: 3 },
    ])
  })

  test('las últimas votaciones son 10, de la más reciente a la más antigua, sin decir quién votó', async () => {
    for (let i = 1; i <= 11; i++) {
      await proponer('ana', { p_nombre: `Plan ${i}` })
      await pasan(HORA)
    }
    await pasan(7 * DIA)
    const resultados = await ultimas('benat')
    expect(resultados.map((r) => r.nombre)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((i) => `Plan ${i}`))
    expect(Object.keys(resultados[0]).sort()).toEqual(['aprobada', 'cerrada_el', 'no', 'nombre', 'si', 'tipo'])
  })

  test('sin nada que enseñar, listas vacías', async () => {
    expect([await abiertas(), await catalogo(), await ultimas()]).toEqual([[], [], []])
  })
})

describe('corregir erratas', () => {
  test('cambia nombre y categoría, nunca puntos ni tipo', async () => {
    const actividad = await crearActividad({ p_nombre: 'Padle' })
    await corregir(actividad, '  Pádel ', 'retos')
    expect(await catalogo()).toMatchObject([
      { id: actividad, nombre: 'Pádel', categoria: 'retos', tipo: 'compartida', puntos: 5, puntos_proximo_anio: 5 },
    ])
    expect(await ultimas()).toMatchObject([{ nombre: 'Pádel' }])
    await expect(proponer('benat', { p_nombre: 'padel' })).rejects.toThrow('NOMBRE_REPETIDO')
    await corregir(actividad, 'PADEL')
  })

  test('respeta los nombres vigentes y propuestos', async () => {
    const actividad = await crearActividad()
    const porRetirar = await crearActividad({ p_nombre: 'Cena' })
    await aprobar(await retirar(porRetirar))
    await proponer('benat', { p_nombre: 'Museo' })
    await expect(corregir(actividad, 'cena')).rejects.toThrow('NOMBRE_REPETIDO')
    await expect(corregir(actividad, 'MUSEO')).rejects.toThrow('NOMBRE_REPETIDO')
    await expect(corregir(porRetirar, 'padel')).rejects.toThrow('NOMBRE_REPETIDO')
  })

  test('una actividad ya retirada se corrige aunque otra lleve su nombre', async () => {
    const vieja = await crearActividad()
    await aprobar(await retirar(vieja))
    await ir('2028-02-01T12:00:00+01:00')
    await crearActividad()
    await corregir(vieja, 'Pádel', 'retos')
    expect(await bd.sql('select categoria from privado.actividad where id = $1', [vieja])).toEqual([{ categoria: 'retos' }])
  })

  test('solo quien administra, y con datos válidos', async () => {
    const actividad = await crearActividad()
    await expect(corregir(actividad, 'Otro', 'deporte', 'benat')).rejects.toThrow('SOLO_ADMIN')
    await expect(corregir(NADIE, 'Otro')).rejects.toThrow('NO_EXISTE')
    for (const [nombre, categoria] of [['', 'deporte'], [null, 'deporte'], ['x'.repeat(41), 'deporte'], ['Otro', 'otra'], ['Otro', null]])
      await expect(corregir(actividad, nombre, categoria)).rejects.toThrow('DATOS_NO_VALIDOS')
    expect(await catalogo()).toMatchObject([{ nombre: 'Pádel', categoria: 'deporte' }])
  })
})

test('a quien bloquean mientras espera su turno no se le deja pasar', async () => {
  // Con una sola conexión no se puede esperar de verdad: el bloqueo llega justo cuando se obtiene el cerrojo.
  const propuesta = await proponer()
  await bd.sql(`create or replace function privado.cerrar_propuestas() returns void language sql set search_path = ''
    as 'update privado.persona set activa = false'`)
  const llamadas: [string, object?][] = [
    ['proponer_alta', { ...PADEL, p_nombre: 'Otra' }], ['proponer_cambio', { p_actividad: NADIE, p_puntos: 1 }],
    ['proponer_retirada', { p_actividad: NADIE }], ['retirar_propuesta', { p_propuesta: propuesta }],
    ['votar', { p_propuesta: propuesta, p_si: true }], ['votaciones_abiertas'], ['catalogo'], ['ultimas_votaciones'],
    ['admin_corregir_actividad', { p_id: NADIE, p_nombre: 'X', p_categoria: 'retos' }],
  ]
  for (const [funcion, args] of llamadas)
    await expect(bd.como('ana').rpc(funcion, args as Record<string, unknown>), funcion).rejects.toThrow('SIN_ACCESO')
})

test('sin haber entrado no se llama a nada, y nadie lee las tablas', async () => {
  for (const funcion of ['votaciones_abiertas', 'catalogo', 'ultimas_votaciones'])
    await expect(bd.como(null).rpc(funcion)).rejects.toThrow(/permission denied/)
  for (const tabla of ['actividad', 'valor', 'propuesta', 'voto'])
    await expect(bd.como('ana').sql(`select * from privado.${tabla}`)).rejects.toThrow(/permission denied/)
})
