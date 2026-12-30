import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { ir } from '../../src/lib/ruta.svelte'
import { sesion } from '../../src/lib/sesion.svelte'
import { conSesion, fallo, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

const benat = (estado: string) => ({ id: 'b', nombre: 'Beñat', estado })
const registro = (id: string, extra = {}) => ({
  id, actividad: 'tenis', nombre: 'Tenis', categoria: 'deporte', puntos: 5, fecha: '2027-06-12', es_mio: true,
  mi_estado: 'confirmada', puntua: false, editable: true, personas: [benat('sin_responder')], ...extra,
})
const persona = (id: string, nombre: string) => ({ id, nombre, inicial: nombre[0], color: '#9fd4ff' })

/** Lo que contesta el servidor; cada prueba lo cambia. */
let temporada: { hoy: string; anio: number; margen_anio: number | null }
let registros: Record<number, ReturnType<typeof registro>[]>
let acciones: Record<string, (args: any) => unknown>

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  reiniciar()
  conSesion()
  temporada = { hoy: '2027-06-14', anio: 2027, margen_anio: null }
  registros = { 2027: [registro('r1')] }
  acciones = {}
  supabase.rpc.mockImplementation(async (funcion: string, args: any) => {
    if (acciones[funcion]) return acciones[funcion](args)
    const datos: Record<string, unknown> = {
      mi_perfil: PERFIL,
      estado_temporada: temporada,
      personas_activas: [persona('c', 'Carla'), persona('1', 'Ana'), persona('b', 'Beñat')],
      mis_registros: registros[args?.p_anio] ?? [],
    }
    return respuesta(datos[funcion] ?? null)
  })
  sesion.perfil = null
  sesion.aviso = null
  ir('#/mis-registros')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const llamadas = (funcion: string) => supabase.rpc.mock.calls.filter(([f]) => f === funcion).map(([, args]) => args)
const fila = async (nombre = 'Tenis') => within(await screen.findByRole('listitem', { name: nombre }))
/** Los toques justo después de cambiar los botones de sitio no cuentan. */
const reposar = () => vi.advanceTimersByTimeAsync(700)
async function abrir(nombre?: string) {
  render(App)
  const f = await fila(nombre)
  await reposar()
  return f
}
const botones = (f: Awaited<ReturnType<typeof fila>>) => f.queryAllByRole('button').map((b) => b.textContent?.trim())
const pulsar = (f: Awaited<ReturnType<typeof fila>>, nombre: string) =>
  fireEvent.click(f.getByRole('button', { name: nombre }))

describe('la lista', () => {
  test('va por meses y muestra el valor de cada registro y ninguna suma', async () => {
    registros[2027] = [
      registro('a', { nombre: 'Mus', puntua: true, puntos: 3, personas: [benat('confirmada')], editable: false }),
      registro('b', { nombre: 'Cena', puntos: 1 }),
      registro('c', { nombre: 'Ruta', fecha: '2027-05-02', mi_estado: 'no_estuvo' }),
      registro('d', { nombre: 'Cine', fecha: '2027-05-01', mi_estado: 'sin_responder', es_mio: false, editable: false }),
    ]
    render(App)
    const mus = await fila('Mus')
    expect(mus.getByText('✓ Puntúa')).toBeInTheDocument()
    expect(mus.getByText(/3 puntos/)).toHaveTextContent('Sábado 12 de junio')
    expect((await fila('Cena')).getByText(/1 punto$/)).toBeInTheDocument()
    expect((await fila('Cena')).getByText('… Falta otra confirmación')).toBeInTheDocument()
    expect((await fila('Ruta')).getByText('✗ No estuviste')).toBeInTheDocument()
    expect((await fila('Cine')).getByText('? Falta tu respuesta')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Junio', 'Mayo'])
    const texto = screen.getByRole('main').textContent!.replaceAll('\u00a0', ' ')
    expect(texto).not.toMatch(/total|suma|\b(13|14) puntos/i)
    expect(texto.match(/\d+ puntos?/g)).toEqual(['3 puntos', '1 punto', '5 puntos', '5 puntos'])
  })

  test('vacía invita a registrar', async () => {
    registros = {}
    render(App)
    expect(await screen.findByText(/Todavía no has apuntado nada en 2027/)).toBeInTheDocument()
  })

  test('fuera del margen no se puede ir a otro año', async () => {
    render(App)
    await fila()
    expect(screen.queryByRole('button', { name: '2027' })).not.toBeInTheDocument()
  })

  test('del 1 al 5 de enero se llega también al año anterior', async () => {
    temporada = { hoy: '2028-01-03', anio: 2028, margen_anio: 2027 }
    render(App)
    expect(await screen.findByText(/Todavía no has apuntado nada en 2028/)).toBeInTheDocument()
    await fireEvent.click(screen.getByRole('button', { name: '2027' }))
    expect(await fila()).toBeTruthy()
  })
})

describe('qué se puede hacer con cada registro', () => {
  test.each([
    ['individual', { personas: [], puntua: true }, ['Editar', 'Borrar']],
    ['propio sin confirmar', {}, ['No estuve', 'Editar', 'Borrar']],
    ['propio ya confirmado', { editable: false, puntua: true, personas: [benat('confirmada')] }, ['No estuve', 'Añadir a alguien']],
    ['ajeno sin responder', { es_mio: false, editable: false, mi_estado: 'sin_responder' }, ['Estuve', 'No estuve']],
    ['ajeno en el que no estuve', { es_mio: false, editable: false, mi_estado: 'no_estuvo' }, ['Sí estuve']],
  ])('%s', async (_, extra, esperados) => {
    registros[2027] = [registro('r1', extra)]
    render(App)
    const f = await fila()
    const enlaces = f.queryAllByRole('link').map((e) => e.textContent?.trim())
    expect([...botones(f), ...enlaces].sort()).toEqual([...esperados].sort())
  })

  test('cambiar la respuesta dice qué se estaba viendo; un doble toque no la devuelve', async () => {
    acciones.responder = ({ p_estuve }) => {
      registros[2027] = [registro('r1', { mi_estado: p_estuve ? 'confirmada' : 'no_estuvo' })]
      return respuesta(null)
    }
    const f = await abrir()
    const boton = f.getByRole('button', { name: 'No estuve' })
    await fireEvent.click(boton)
    await fireEvent.click(boton)
    expect(await f.findByText('✗ No estuviste')).toBeInTheDocument()
    await pulsar(f, 'Sí estuve')
    expect(llamadas('responder')).toEqual([
      { p_registro: 'r1', p_estuve: false, p_actividad: 'tenis', p_fecha: '2027-06-12' },
    ])
    expect(f.getByRole('button', { name: 'Sí estuve' })).toHaveFocus()
  })

  test('si ha cambiado entretanto, enseña cómo ha quedado y no da por buena la respuesta', async () => {
    registros[2027] = [registro('r1', { es_mio: false, editable: false, mi_estado: 'sin_responder' })]
    acciones.responder = () => {
      registros[2027] = [registro('r1', { es_mio: false, editable: false, mi_estado: 'sin_responder', nombre: 'Pádel', actividad: 'padel' })]
      return fallo('HA_CAMBIADO')
    }
    const f = await abrir()
    await pulsar(f, 'Estuve')
    const nueva = await fila('Pádel')
    expect(await nueva.findByRole('alert')).toHaveTextContent(/ha cambiado/)
    expect(nueva.getByRole('button', { name: 'Estuve' })).toBeInTheDocument()
  })

  test('si ya no participa, desaparece y se explica arriba', async () => {
    acciones.responder = () => {
      registros[2027] = []
      return fallo('NO_PARTICIPAS')
    }
    const f = await abrir()
    await pulsar(f, 'No estuve')
    expect(await screen.findByText(/ya no está|ya no estás/)).toHaveFocus()
    expect(screen.queryByRole('listitem', { name: 'Tenis' })).not.toBeInTheDocument()
  })

  test('añadir ofrece solo a quien falta', async () => {
    registros[2027] = [registro('r1', { editable: false, personas: [benat('confirmada')] })]
    const f = await abrir()
    await pulsar(f, 'Añadir a alguien')
    expect(f.getAllByRole('checkbox').map((c) => (c as HTMLInputElement).value)).toEqual(['c'])
    await reposar()
    await pulsar(f, 'Añadir')
    expect(f.getByRole('alert')).toHaveTextContent('Elige a alguien')
    await fireEvent.click(f.getByRole('checkbox', { name: 'Carla' }))
    await pulsar(f, 'Añadir')
    await vi.waitFor(() => expect(llamadas('anadir_personas')).toEqual([{ p_registro: 'r1', p_con: ['c'] }]))
    await vi.waitFor(() => expect(f.queryByRole('checkbox')).not.toBeInTheDocument())
  })
})

describe('borrar', () => {
  test('espera 6 segundos antes de enviarse, y solo entonces dice que está borrado', async () => {
    const f = await abrir()
    await pulsar(f, 'Borrar')
    expect(f.getByText(/Se borrará en 6 segundos\. Si sales antes, no se borra\./)).toBeInTheDocument()
    expect(f.getByRole('button', { name: 'Deshacer' })).toHaveFocus()
    await vi.advanceTimersByTimeAsync(5_900)
    expect(llamadas('borrar_registro')).toEqual([])
    expect(f.queryByText(/Borrado/)).not.toBeInTheDocument()
    await vi.advanceTimersByTimeAsync(200)
    expect(llamadas('borrar_registro')).toEqual([{ p_registro: 'r1' }])
    expect(await f.findByText('Borrado.')).toHaveFocus()
    expect(botones(f)).toEqual([])
  })

  test('«Deshacer» lo deja como estaba, y un doble toque no lo vuelve a borrar', async () => {
    const f = await abrir()
    await pulsar(f, 'Borrar')
    // El segundo toque de «Borrar» no lo deshace.
    await pulsar(f, 'Deshacer')
    expect(f.getByRole('button', { name: 'Deshacer' })).toBeInTheDocument()
    await reposar()
    await pulsar(f, 'Deshacer')
    await pulsar(f, 'Borrar')
    expect(f.getByRole('button', { name: 'Borrar' })).toHaveFocus()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(llamadas('borrar_registro')).toEqual([])
  })

  test('si alguien lo confirma en ese rato, no se borra y se explica', async () => {
    acciones.borrar_registro = () => {
      registros[2027] = [registro('r1', { editable: false, puntua: true, personas: [benat('confirmada')] })]
      return fallo('YA_CONFIRMADO')
    }
    const f = await abrir()
    await pulsar(f, 'Borrar')
    await vi.advanceTimersByTimeAsync(6_100)
    expect(await f.findByRole('alert')).toHaveTextContent(/No se ha borrado\..*ya lo ha confirmado/)
    expect(await f.findByText('✓ Puntúa')).toBeInTheDocument()
    expect(f.queryByRole('button', { name: 'Borrar' })).not.toBeInTheDocument()
  })

  test('sin conexión no dice que se ha borrado, y se puede repetir', async () => {
    acciones.borrar_registro = () => ({ data: null, error: { message: 'Failed to fetch' }, status: 0 })
    const f = await abrir()
    await pulsar(f, 'Borrar')
    await vi.advanceTimersByTimeAsync(6_100)
    expect(await f.findByRole('alert')).toHaveTextContent(/No hay conexión.*puede que no se haya borrado/)
    // El primer intento sí llegó: ya no existe.
    acciones.borrar_registro = () => fallo('NO_PARTICIPAS')
    await reposar()
    await pulsar(f, 'Borrar')
    await vi.advanceTimersByTimeAsync(6_100)
    expect(await f.findByText('Borrado.')).toBeInTheDocument()
  })

  test('al salir de la pantalla no se borra, y al volver se dice', async () => {
    const f = await abrir()
    await pulsar(f, 'Borrar')
    ir('#/temporadas')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(llamadas('borrar_registro')).toEqual([])
    ir('#/mis-registros')
    expect(await (await fila()).findByRole('alert')).toHaveTextContent('No se ha borrado: saliste antes de los 6 segundos.')
  })

  test('al pasar a otra aplicación tampoco se borra', async () => {
    const f = await abrir()
    await pulsar(f, 'Borrar')
    const oculta = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    oculta.mockRestore()
    expect(await f.findByRole('alert')).toHaveTextContent('No se ha borrado: saliste antes')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(llamadas('borrar_registro')).toEqual([])
  })
})
