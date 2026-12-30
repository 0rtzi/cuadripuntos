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
const ajeno = (id: string, extra = {}) => registro(id, { es_mio: false, editable: false, ...extra })
const sinRed = { data: null, error: { message: 'Failed to fetch' }, status: 0 }
const persona = (id: string, nombre: string) => ({ id, nombre, inicial: nombre[0], color: '#9fd4ff' })

/** Lo que contesta el servidor; cada prueba lo cambia. */
let temporada: { hoy: string; anio: number; margen_anio: number | null; dias?: number; destapados?: number[] }
let registros: Record<number, ReturnType<typeof registro>[]>
let acciones: Record<string, (args: any) => unknown>

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  reiniciar()
  conSesion()
  temporada = { hoy: '2027-06-14', anio: 2027, margen_anio: null, dias: 206, destapados: [] }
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
  medida?.mockRestore()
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

/** jsdom no coloca nada: da la altura de una tarjeta y de sus botones. */
function colocar(nombre: string, altura: (elemento: Element) => number) {
  const tarjeta = screen.getByRole('listitem', { name: nombre })
  const deVerdad = Element.prototype.getBoundingClientRect
  medida = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return tarjeta.contains(this) ? DOMRect.fromRect({ y: altura(this) }) : deVerdad.call(this)
  })
}
let medida: { mockRestore(): void } | undefined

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

  test('el aviso de arriba mueve toda la lista: un toque desviado no cuenta, y el botón lo enseña', async () => {
    registros[2027] = [ajeno('r1', { mi_estado: 'sin_responder' }), ajeno('r2', { nombre: 'Mus' })]
    acciones.responder = () => {
      registros[2027] = [ajeno('r1', { mi_estado: 'sin_responder' })]
      return fallo('NO_PARTICIPAS')
    }
    const tenis = await abrir()
    // La que desaparece es la última: de las que quedan, ninguna estaba debajo.
    await pulsar(await fila('Mus'), 'No estuve')
    await screen.findByText(/^Mus, .*ya no está/)
    const estuve = tenis.getByRole('button', { name: 'Estuve' })
    await vi.advanceTimersByTimeAsync(300)
    expect(estuve).toHaveAttribute('aria-disabled', 'true')
    await fireEvent.click(estuve)
    expect(llamadas('responder')).toHaveLength(1)
    await reposar()
    expect(estuve).toHaveAttribute('aria-disabled', 'false')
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

  test('mientras se envía la respuesta, la tarjeta lo dice y todos los botones quedan inactivos', async () => {
    registros[2027] = [ajeno('r1', { mi_estado: 'sin_responder' }), ajeno('r2', { nombre: 'Mus' })]
    let contestar = (_: unknown) => {}
    acciones.responder = () => new Promise((resolver) => (contestar = resolver))
    const f = await abrir()
    await pulsar(f, 'Estuve')
    expect(f.getByText('Enviando…')).toBeInTheDocument()
    expect(f.queryByText('? Falta tu respuesta')).not.toBeInTheDocument()
    const mus = await fila('Mus')
    expect(mus.queryByText('Enviando…')).not.toBeInTheDocument()
    for (const tarjeta of [f, mus]) {
      for (const boton of tarjeta.getAllByRole('button')) expect(boton).toHaveAttribute('aria-disabled', 'true')
    }
    contestar(respuesta(null))
    await vi.waitFor(() => expect(f.queryByText('Enviando…')).not.toBeInTheDocument())
    expect(mus.getByRole('button', { name: 'No estuve' })).toHaveAttribute('aria-disabled', 'false')
  })

  describe('dos respuestas seguidas', () => {
    beforeEach(() => {
      registros[2027] = [
        ajeno('r1', { mi_estado: 'sin_responder' }),
        ajeno('r2', { nombre: 'Mus', mi_estado: 'sin_responder' }),
      ]
      acciones.responder = async ({ p_registro }) => {
        await new Promise((resolver) => setTimeout(resolver, 700))
        registros[2027] = registros[2027].map((r) => (r.id === p_registro ? { ...r, mi_estado: 'confirmada' } : r))
        return respuesta(null)
      }
    })

    test('con mala conexión se envían las dos', async () => {
      const tenis = await abrir()
      const mus = await fila('Mus')
      await pulsar(tenis, 'Estuve')
      await vi.waitFor(() => expect(tenis.queryByRole('button', { name: 'Estuve' })).not.toBeInTheDocument())
      await vi.advanceTimersByTimeAsync(300)
      expect(mus.getByRole('button', { name: 'Estuve' })).toHaveAttribute('aria-disabled', 'false')
      await pulsar(mus, 'Estuve')
      await vi.waitFor(() => expect(llamadas('responder').map((r) => r.p_registro)).toEqual(['r1', 'r2']))
    })

    // Con letra grande, dos botones ocupan dos filas y uno, una.
    test('si la primera mueve a la segunda, el toque desviado no cuenta y el botón lo enseña', async () => {
      const tenis = await abrir()
      const mus = await fila('Mus')
      colocar('Mus', () => (tenis.queryByRole('button', { name: 'Estuve' }) ? 300 : 250))
      await desviado(tenis, mus)
    })

    test('también si la mueve que «Enviando…» deje paso a un texto más largo', async () => {
      const tenis = await abrir()
      const mus = await fila('Mus')
      colocar('Mus', () => (tenis.queryByText('Enviando…') ? 300 : 324))
      await desviado(tenis, mus)
    })

    test('también si lo que crece es la segunda, por encima de sus botones', async () => {
      const contestar = acciones.responder
      acciones.responder = async (args) => {
        const respondida = await contestar(args)
        registros[2027][1].personas = [benat('confirmada'), { id: 'c', nombre: 'Carla', estado: 'sin_responder' }]
        return respondida
      }
      const tenis = await abrir()
      const mus = await fila('Mus')
      const personas = mus.getByRole('list', { name: 'Con quién' })
      colocar('Mus', (e) => (e.matches('button') ? 400 + 24 * personas.childElementCount : 300))
      await desviado(tenis, mus)
    })

    /** Contesta la primera y toca la segunda 300 ms después de que acabe: no cuenta, y el botón lo enseña. */
    async function desviado(tenis: Awaited<ReturnType<typeof fila>>, mus: Awaited<ReturnType<typeof fila>>) {
      await pulsar(tenis, 'Estuve')
      await vi.waitFor(() => expect(tenis.queryByRole('button', { name: 'Estuve' })).not.toBeInTheDocument())
      await vi.waitFor(() => expect(tenis.queryByText('Enviando…')).not.toBeInTheDocument())
      await vi.advanceTimersByTimeAsync(300)
      expect(mus.getByRole('button', { name: 'Estuve' })).toHaveAttribute('aria-disabled', 'true')
      await pulsar(mus, 'Estuve')
      expect(llamadas('responder')).toHaveLength(1)
      await reposar()
      expect(mus.getByRole('button', { name: 'Estuve' })).toHaveAttribute('aria-disabled', 'false')
    }
  })

  test('una respuesta guardada no parece perdida si falla la recarga, y no se inventa si puntúa', async () => {
    registros[2027] = [ajeno('r1', { mi_estado: 'sin_responder' })]
    acciones.responder = () => {
      acciones.mis_registros = () => sinRed
      return respuesta(null)
    }
    const f = await abrir()
    await pulsar(f, 'Estuve')
    expect(await f.findByText('✓ Guardado: estuviste.')).toBeInTheDocument()
    expect(f.queryByText(/Falta|Puntúa/)).not.toBeInTheDocument()
    expect(botones(f)).toEqual(['No estuve'])

    // Al recargar de verdad se ve cómo ha quedado.
    delete acciones.mis_registros
    registros[2027] = [ajeno('r1', { puntua: true })]
    await fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await f.findByText('✓ Puntúa')).toBeInTheDocument()
    expect(f.queryByText(/Guardado/)).not.toBeInTheDocument()
  })

  test('añadir a alguien también dice que se envía, y que se ha guardado aunque falle la recarga', async () => {
    registros[2027] = [registro('r1', { editable: false, puntua: true, personas: [benat('confirmada')] })]
    let contestar = (_: unknown) => {}
    acciones.anadir_personas = () => new Promise((resolver) => (contestar = resolver))
    const f = await abrir()
    await pulsar(f, 'Añadir a alguien')
    await reposar()
    await fireEvent.click(f.getByRole('checkbox', { name: 'Carla' }))
    await pulsar(f, 'Añadir')
    expect(f.getByRole('button', { name: 'Enviando…' })).toHaveAttribute('aria-disabled', 'true')
    expect(f.getByRole('button', { name: 'Cancelar' })).toHaveAttribute('aria-disabled', 'true')
    acciones.mis_registros = () => sinRed
    contestar(respuesta(null))
    expect(await f.findByText('✓ Guardado: has añadido a Carla.')).toBeInTheDocument()
    expect(f.getByRole('list', { name: 'Con quién' })).toHaveTextContent('Carla no ha contestado')
    expect(f.queryByRole('button', { name: 'Añadir a alguien' })).not.toBeInTheDocument()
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
    // El segundo toque de «Borrar» no lo deshace, y se nota.
    expect(f.getByRole('button', { name: 'Deshacer' })).toHaveAttribute('aria-disabled', 'true')
    await pulsar(f, 'Deshacer')
    expect(f.getByRole('button', { name: 'Deshacer' })).toBeInTheDocument()
    await reposar()
    expect(f.getByRole('button', { name: 'Deshacer' })).toHaveAttribute('aria-disabled', 'false')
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

  test('«Deshacer» funciona aunque otro borrado acabe de terminar', async () => {
    registros[2027] = [registro('r1'), registro('r2', { nombre: 'Mus' })]
    const tenis = await abrir()
    const mus = await fila('Mus')
    await pulsar(tenis, 'Borrar')
    await vi.advanceTimersByTimeAsync(1_000)
    await pulsar(mus, 'Borrar')
    await vi.advanceTimersByTimeAsync(5_050)
    expect(tenis.getByText('Borrado.')).toBeInTheDocument()
    await pulsar(mus, 'Deshacer')
    expect(mus.getByRole('button', { name: 'Borrar' })).toBeInTheDocument()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(llamadas('borrar_registro')).toEqual([{ p_registro: 'r1' }])
  })

  test('«Deshacer» funciona aunque la lista se acabe de recargar por otra tarjeta', async () => {
    registros[2027] = [registro('r1'), ajeno('r2', { nombre: 'Mus' })]
    const tenis = await abrir()
    const mus = await fila('Mus')
    await pulsar(tenis, 'Borrar')
    await vi.advanceTimersByTimeAsync(5_500)
    await pulsar(mus, 'No estuve')
    await vi.advanceTimersByTimeAsync(50)
    expect(llamadas('mis_registros')).toHaveLength(2)
    await pulsar(tenis, 'Deshacer')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(llamadas('borrar_registro')).toEqual([])
  })

  test('lo que pasa al acabar los 6 segundos no mueve la página', async () => {
    const f = await abrir()
    await pulsar(f, 'Borrar')
    const enfocar = vi.spyOn(HTMLElement.prototype, 'focus')
    await vi.advanceTimersByTimeAsync(6_100)
    expect(f.getByText('Borrado.')).toHaveFocus()
    expect(enfocar.mock.calls.length).toBeGreaterThan(0)
    for (const opciones of enfocar.mock.calls) expect(opciones).toEqual([{ preventScroll: true }])
    enfocar.mockRestore()
  })

  test('cuando el reloj cambia las tarjetas de sitio, un toque desviado no contesta por otra', async () => {
    registros[2027] = [registro('r1'), ajeno('r2', { nombre: 'Mus' })]
    let contestar = (_: unknown) => {}
    acciones.borrar_registro = () => new Promise((resolver) => (contestar = resolver))
    const tenis = await abrir()
    const mus = await fila('Mus')
    await pulsar(tenis, 'Borrar')
    await vi.advanceTimersByTimeAsync(6_010)
    expect(tenis.getByText('Borrando…')).toBeInTheDocument()
    expect(mus.getByRole('button', { name: 'No estuve' })).toHaveAttribute('aria-disabled', 'true')
    await pulsar(mus, 'No estuve')
    // Vuelven los botones de la tarjeta y la recarga tarda: otro cambio de sitio.
    await reposar()
    acciones.mis_registros = () => new Promise(() => {})
    contestar(fallo('YA_CONFIRMADO'))
    await vi.advanceTimersByTimeAsync(10)
    expect(tenis.getByRole('button', { name: 'Borrar' })).toBeInTheDocument()
    await pulsar(mus, 'No estuve')
    expect(llamadas('responder')).toEqual([])
  })
})
