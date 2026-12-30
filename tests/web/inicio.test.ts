import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { cambiarDeSesion } from '../../src/lib/api'
import { ir } from '../../src/lib/ruta.svelte'
import { entrar, salir, sesion } from '../../src/lib/sesion.svelte'
import { conSesion, fallo, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

const quedada = (extra = {}) => ({
  registro: 'r1', actividad: 'tenis', nombre: 'Tenis', fecha: '2027-06-12', creada_en: '2027-06-12T18:00:00+00:00',
  creado_por: 'Beñat', personas: [{ id: 'b', nombre: 'Beñat', estado: 'confirmada' }], ...extra,
})
const votacion = (extra = {}) => ({
  id: 'p1', tipo: 'alta', nombre: 'Ruta de monte', categoria: 'deporte', tipo_actividad: 'compartida',
  puntos: 8, puntos_antes: null, autor: 'Carla', creada_en: '2027-06-10T10:00:00+00:00',
  vence_en: '2027-06-17T10:00:00+00:00', han_votado: 4, activas: 8, mi_voto: null as boolean | null, es_mia: false,
  ...extra,
})
const cerrada = (extra = {}) => ({
  nombre: 'Ruta de monte', tipo: 'alta', aprobada: true, si: 6, no: 2, cerrada_el: '2027-06-14T10:00:00+00:00', ...extra,
})
const PISTAS = {
  faltan: 0,
  categorias: [{ categoria: 'deporte', decimos: 5 }, { categoria: 'comida', decimos: 3 }, { categoria: 'planes', decimos: 2 }],
  meses: [1, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  mejor_mes: 3,
  companero: { id: 'b', nombre: 'Beñat' },
}
const sinRed = () => fallo('TypeError: Failed to fetch', 0)

/** Lo que contesta el servidor; cada prueba lo cambia. */
let temporada: Record<string, unknown>
let quedadas: ReturnType<typeof quedada>[]
let votaciones: ReturnType<typeof votacion>[]
let ultimas: ReturnType<typeof cerrada>[]
let pistas: unknown
let acciones: Record<string, (args: any) => unknown>

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  reiniciar()
  conSesion()
  cambiarDeSesion()
  temporada = { hoy: '2027-06-14', anio: 2027, margen_anio: null, dias: 206, destapados: [] }
  quedadas = [quedada()]
  votaciones = [votacion()]
  ultimas = []
  pistas = PISTAS
  acciones = {
    responder: ({ p_registro, p_estuve }) => {
      if (p_estuve === null) quedadas = [quedada()]
      else quedadas = quedadas.filter((q) => q.registro !== p_registro)
      return respuesta(null)
    },
    votar: ({ p_propuesta, p_si }) => {
      votaciones = votaciones.map((v) => (v.id === p_propuesta ? { ...v, mi_voto: p_si } : v))
      return respuesta(null)
    },
  }
  supabase.rpc.mockImplementation(async (funcion: string, args: any) => {
    if (acciones[funcion]) return acciones[funcion](args)
    const datos: Record<string, unknown> = {
      mi_perfil: PERFIL,
      estado_temporada: temporada,
      personas_activas: ['Maite', 'Ana', 'Íker', 'Beñat'].map((nombre, i) => ({
        id: String(i), nombre, inicial: nombre[0], color: '#9fd4ff',
      })),
      pendientes: quedadas,
      votaciones_abiertas: votaciones,
      ultimas_votaciones: ultimas,
      mis_pistas: pistas,
      catalogo: [],
      mis_registros: [],
    }
    return respuesta(datos[funcion] ?? null)
  })
  sesion.perfil = null
  sesion.aviso = null
  ir('#/')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const llamadas = (funcion: string) => supabase.rpc.mock.calls.filter(([f]) => f === funcion).map(([, args]) => args)
const tarjeta = async (nombre = 'Tenis con Beñat') => within(await screen.findByRole('article', { name: nombre }))
const RUTA = '¿Añadimos Ruta de monte?'
/** Los toques justo después de que se muevan las tarjetas no cuentan. */
const reposar = () => vi.advanceTimersByTimeAsync(700)
const pulsar = (t: Awaited<ReturnType<typeof tarjeta>>, nombre: string) =>
  fireEvent.click(t.getByRole('button', { name: nombre }))
async function abrir(nombre?: string) {
  render(App)
  const t = await tarjeta(nombre)
  await reposar()
  return t
}
const volver = () => fireEvent(document, new Event('visibilitychange'))
const titulos = () => screen.queryAllByRole('article').map((a) => within(a).getByRole('heading').textContent)
const enlaceDeInicio = () => within(screen.getByRole('navigation')).getByRole('link', { name: /Inicio/ })
const numero = () => enlaceDeInicio().textContent!.match(/\d+/)?.[0] ?? null

describe('la pantalla', () => {
  test('cuenta atrás, grupo por orden alfabético, lo pendiente y el año', async () => {
    await abrir()
    expect(screen.getByText('206').parentElement).toHaveTextContent('206 días para destapar el marcador')
    const grupo = within(screen.getByRole('list', { name: 'El grupo' }))
    expect(grupo.getAllByRole('listitem').map((l) => l.querySelector('.oculto')!.textContent)).toEqual([
      'Ana', 'Beñat', 'Íker', 'Maite',
    ])
    expect(grupo.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Te toca', 'Tu año, a puntos'])
    expect(screen.getByRole('link', { name: /Lo que has apuntado/ })).toHaveAttribute('href', '#/mis-registros')
    expect(screen.getByRole('main').textContent).not.toMatch(/total|suma|puesto/i)
  })

  test('un día, en singular', async () => {
    temporada = { hoy: '2028-01-05', anio: 2028, margen_anio: 2027, dias: 1, destapados: [] }
    await abrir()
    expect(screen.getByText('día para destapar el marcador de 2027')).toBeInTheDocument()
    expect(screen.getByText('Queda 1 día para confirmar lo de 2027')).toBeInTheDocument()
  })

  test('si no carga, lo explica y deja reintentar', async () => {
    acciones.mis_pistas = sinRed
    render(App)
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión.')
    delete acciones.mis_pistas
    await fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await tarjeta()).toBeTruthy()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('pistas', () => {
  test('el tablero y los diez cuadros se pueden leer', async () => {
    await abrir()
    const meses = within(screen.getByRole('list', { name: 'Tu año, mes a mes' })).getAllByRole('listitem')
    const textos = meses.map((m) => m.querySelector('.oculto')!.textContent)
    // De un mes sin punto no se dice nada, ni de los pasados ni de los que faltan.
    expect(textos.slice(0, 4)).toEqual(['Enero, punto pequeño', 'Febrero', 'Marzo, tu mejor mes', 'Abril'])
    expect(textos[11]).toBe('Diciembre')
    expect(document.querySelectorAll('.punto')).toHaveLength(2)
    const reparto = within(screen.getByRole('list', { name: 'De dónde salen tus puntos' })).getAllByRole('listitem')
    expect(reparto.map((l) => l.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Deporte 50 %', 'Comida 30 %', 'Planes 20 %'])
    expect(document.querySelectorAll('.cuadros span')).toHaveLength(10)
    expect(screen.getByText(/Tu mejor mes/)).toHaveTextContent('Tu mejor mes hasta ahora es marzo. Con quien más quedas es Beñat.')
    expect(llamadas('mis_pistas')).toEqual([{ p_anio: 2027 }])
  })

  test('sin compañero no se inventa ninguno', async () => {
    pistas = { ...PISTAS, companero: null }
    await abrir()
    expect(screen.queryByText(/Con quien más/)).not.toBeInTheDocument()
  })

  test.each([
    [3, 'Te faltan 3 registros para ver tus pistas'],
    [1, 'Te falta 1 registro para ver tus pistas'],
  ])('si faltan %i, lo dice', async (faltan, texto) => {
    pistas = { faltan }
    await abrir()
    expect(screen.getByText(texto)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Tu año, mes a mes' })).not.toBeInTheDocument()
  })

  test('en el margen de enero son las del año nuevo, con el aviso del anterior', async () => {
    temporada = { hoy: '2028-01-03', anio: 2028, margen_anio: 2027, dias: 3, destapados: [] }
    pistas = { faltan: 5 }
    await abrir()
    expect(screen.getByText('Quedan 3 días para confirmar lo de 2027')).toBeInTheDocument()
    expect(screen.getByText('Te faltan 5 registros para ver tus pistas')).toBeInTheDocument()
    expect(llamadas('mis_pistas')).toEqual([{ p_anio: 2028 }])
  })

  test('antes de 2027 dice cuándo se empieza, sin pedir registros', async () => {
    temporada = { hoy: '2026-12-30', anio: 2027, margen_anio: null, dias: 372, destapados: [] }
    pistas = { faltan: 5 }
    await abrir()
    expect(screen.getByText(/empiezan el viernes 1 de enero de 2027/)).toBeInTheDocument()
    expect(screen.queryByText(/registros para ver/)).not.toBeInTheDocument()
  })
})

describe('te toca', () => {
  test('quedadas y votaciones sin responder, de más antigua a más reciente', async () => {
    quedadas = [quedada(), quedada({ registro: 'r2', nombre: 'Cena', creada_en: '2027-06-09T18:00:00+00:00' })]
    votaciones = [votacion(), votacion({ id: 'p2', nombre: 'Mus', mi_voto: true })]
    const t = await abrir()
    expect(titulos()).toEqual(['Cena con Beñat', RUTA, 'Tenis con Beñat'])
    expect(t.getByText('Sábado 12 de junio. Lo apuntó Beñat.')).toBeInTheDocument()
    expect((await tarjeta(RUTA)).getByText(/Han votado 4 de 8\. Quedan 3 días\./)).toBeInTheDocument()
    expect(numero()).toBe('3')
  })

  test('sin nada pendiente', async () => {
    quedadas = []
    votaciones = []
    render(App)
    expect(await screen.findByText('Nada pendiente. Sal a hacer algo')).toBeInTheDocument()
    expect(numero()).toBeNull()
  })

  test('contestar deja la respuesta con «Deshacer», también al volver a la pestaña', async () => {
    const t = await abrir()
    await pulsar(t, 'Estuve')
    await vi.waitFor(() => expect(numero()).toBe('1'))
    expect(t.getByRole('status')).toHaveTextContent('✓ Estuve')
    await reposar()
    const cargas = llamadas('pendientes').length
    await volver()
    await vi.waitFor(() => expect(llamadas('pendientes').length).toBeGreaterThan(cargas))
    await reposar()
    expect(titulos()).toEqual([RUTA, 'Tenis con Beñat'])
    await pulsar(t, 'Deshacer')
    await vi.waitFor(() => expect(numero()).toBe('2'))
    expect(t.getByRole('button', { name: 'Estuve' })).toBeInTheDocument()
    const vista = { p_registro: 'r1', p_actividad: 'tenis', p_fecha: '2027-06-12' }
    expect(llamadas('responder')).toEqual([{ ...vista, p_estuve: true }, { ...vista, p_estuve: null }])
  })

  test('lo contestado ya no está al volver a entrar en la pantalla', async () => {
    const t = await abrir()
    await pulsar(t, 'No estuve')
    await vi.waitFor(() => expect(numero()).toBe('1'))
    ir('#/temporadas')
    await screen.findByRole('heading', { name: 'Temporadas' })
    ir('#/')
    await tarjeta(RUTA)
    expect(titulos()).toEqual([RUTA])
  })

  test('un doble toque no deshace lo contestado', async () => {
    const t = await abrir()
    await pulsar(t, 'Estuve')
    await vi.waitFor(() => expect(numero()).toBe('1'))
    // Ya está guardado, pero aún no hace caso, y se nota.
    expect(t.getByRole('button', { name: 'Deshacer' })).toHaveAttribute('aria-disabled', 'true')
    await pulsar(t, 'Deshacer')
    expect(llamadas('responder')).toHaveLength(1)
    await reposar()
    expect(t.getByRole('button', { name: 'Deshacer' })).toHaveAttribute('aria-disabled', 'false')
  })

  test('dos votos seguidos con mala conexión se envían los dos', async () => {
    quedadas = []
    votaciones = [votacion(), votacion({ id: 'p2', nombre: 'Mus', creada_en: '2027-06-11T10:00:00+00:00' })]
    acciones.votar = async ({ p_propuesta }) => {
      await new Promise((resolver) => setTimeout(resolver, 700))
      votaciones = votaciones.map((v) => (v.id === p_propuesta ? { ...v, mi_voto: true, han_votado: 5 } : v))
      return respuesta(null)
    }
    const ruta = await abrir(RUTA)
    const mus = await tarjeta('¿Añadimos Mus?')
    await pulsar(ruta, 'Sí')
    await vi.waitFor(() => expect(numero()).toBe('1'))
    await vi.waitFor(() => expect(ruta.getByText(/Han votado 5 de 8/)).toBeInTheDocument())
    // El recuento ha cambiado, pero nada se ha movido.
    await vi.advanceTimersByTimeAsync(300)
    expect(mus.getByRole('button', { name: 'Sí' })).toHaveAttribute('aria-disabled', 'false')
    await pulsar(mus, 'Sí')
    await vi.waitFor(() => expect(llamadas('votar').map((v) => v.p_propuesta)).toEqual(['p1', 'p2']))
  })

  test('al contestar, las de debajo se mueven y lo enseñan; las de encima, no', async () => {
    votaciones = [votacion(), votacion({ id: 'p2', nombre: 'Mus', creada_en: '2027-06-13T10:00:00+00:00' })]
    const tenis = await abrir()
    const ruta = await tarjeta(RUTA)
    const mus = await tarjeta('¿Añadimos Mus?')
    await pulsar(tenis, 'Estuve')
    expect(ruta.getByRole('button', { name: 'Sí' })).toHaveAttribute('aria-disabled', 'false')
    expect(mus.getByRole('button', { name: 'Sí' })).toHaveAttribute('aria-disabled', 'true')
    await pulsar(mus, 'Sí')
    expect(llamadas('votar')).toEqual([])
    await reposar()
    expect(mus.getByRole('button', { name: 'Sí' })).toHaveAttribute('aria-disabled', 'false')
  })

  test('una carga de antes de contestar que llega después se descarta', async () => {
    const t = await abrir()
    const tardias: ((valor: unknown) => void)[] = []
    acciones.pendientes = () => new Promise((resolver) => tardias.push(resolver))
    await volver()
    await vi.waitFor(() => expect(tardias).toHaveLength(1))
    delete acciones.pendientes
    await pulsar(t, 'Estuve')
    await vi.waitFor(() => expect(numero()).toBe('1'))
    // Lo que había antes de la respuesta, con la quedada todavía sin contestar.
    tardias[0](respuesta([quedada()]))
    await reposar()
    expect(t.getByRole('status')).toHaveTextContent('✓ Estuve')
    expect(t.getByRole('button', { name: 'Deshacer' })).toBeInTheDocument()
    expect(numero()).toBe('1')
  })

  test('si al volver a la pestaña cambian las tarjetas, el toque que iba a otra no cuenta', async () => {
    await abrir()
    votaciones = []
    await volver()
    await vi.waitFor(() => expect(titulos()).toEqual(['Tenis con Beñat']))
    const t = await tarjeta()
    expect(t.getByRole('button', { name: 'Estuve' })).toHaveAttribute('aria-disabled', 'true')
    await pulsar(t, 'Estuve')
    expect(llamadas('responder')).toEqual([])
    await reposar()
    expect(t.getByRole('button', { name: 'Estuve' })).toHaveAttribute('aria-disabled', 'false')
    await pulsar(t, 'Estuve')
    expect(llamadas('responder')).toHaveLength(1)
  })

  test('lo que se carga con una respuesta en camino no quita la tarjeta', async () => {
    let contestar = (_: unknown) => {}
    acciones.responder = () => new Promise((resolver) => (contestar = resolver))
    const t = await abrir()
    await pulsar(t, 'Estuve')
    quedadas = []
    await volver()
    await vi.waitFor(() => expect(numero()).toBe('1'))
    contestar(respuesta(null))
    await reposar()
    expect(t.getByRole('status')).toHaveTextContent('✓ Estuve')
    expect(t.getByRole('button', { name: 'Deshacer' })).toHaveAttribute('aria-disabled', 'false')
  })

  test('sin conexión, vuelven los botones con el error', async () => {
    acciones.responder = sinRed
    const t = await abrir()
    await pulsar(t, 'No estuve')
    expect(await t.findByRole('alert')).toHaveTextContent('No hay conexión.')
    expect(t.getByRole('button', { name: 'No estuve' })).toHaveFocus()
  })
})

describe('cuando una quedada ha cambiado', () => {
  test('HA_CAMBIADO enseña la nueva y lo dice', async () => {
    acciones.responder = () => {
      quedadas = [quedada({ actividad: 'padel', nombre: 'Pádel', fecha: '2027-06-11' })]
      return fallo('HA_CAMBIADO')
    }
    await pulsar(await abrir(), 'Estuve')
    const nueva = await tarjeta('Pádel con Beñat')
    expect(await nueva.findByRole('alert')).toHaveTextContent(/ha cambiado/)
    expect(nueva.getByText(/Viernes 11 de junio/)).toBeInTheDocument()
    expect(nueva.getByRole('button', { name: 'Estuve' })).toHaveFocus()
    expect(nueva.queryByText('✓ Estuve')).not.toBeInTheDocument()
  })

  test('también al deshacer: hay que volver a contestar', async () => {
    const t = await abrir()
    await pulsar(t, 'Estuve')
    await vi.waitFor(() => expect(numero()).toBe('1'))
    await reposar()
    acciones.responder = () => {
      quedadas = [quedada({ fecha: '2027-06-11' })]
      return fallo('HA_CAMBIADO')
    }
    await pulsar(t, 'Deshacer')
    expect(await t.findByRole('alert')).toHaveTextContent(/ha cambiado/)
    expect(t.getByRole('button', { name: 'Estuve' })).toBeInTheDocument()
    expect(t.getByRole('status').textContent!.trim()).toBe('')
  })

  test.each([
    ['NO_PARTICIPAS', 'Ese registro ya no está'],
    ['ANIO_CERRADO', 'Ese año ya está destapado'],
  ])('%s se explica en su sitio, sin botones', async (codigo, texto) => {
    acciones.responder = () => {
      quedadas = []
      return fallo(codigo)
    }
    const t = await abrir()
    await pulsar(t, 'Estuve')
    const cierre = await t.findByText(new RegExp(texto))
    await vi.waitFor(() => expect(cierre).toHaveFocus())
    expect(t.queryByRole('button')).not.toBeInTheDocument()
    expect(t.queryByText('✓ Estuve')).not.toBeInTheDocument()
    await vi.waitFor(() => expect(numero()).toBe('1'))
    expect(titulos()).toEqual([RUTA, 'Tenis con Beñat'])
  })

  test('YA_CUENTA lo explica y deja contestar «No estuve»', async () => {
    const contestar = acciones.responder
    acciones.responder = (args) => (args.p_estuve ? fallo('YA_CUENTA') : contestar(args))
    const t = await abrir()
    await pulsar(t, 'Estuve')
    expect(await t.findByRole('alert')).toHaveTextContent('solo cuenta una vez. Si es la misma, contesta «No estuve».')
    await reposar()
    await pulsar(t, 'No estuve')
    await vi.waitFor(() => expect(numero()).toBe('1'))
    expect(t.getByRole('status')).toHaveTextContent('✗ No estuve')
    expect(t.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('cuando una votación ya no está abierta', () => {
  test('el último voto la cierra: la tarjeta sigue y dice cómo ha quedado', async () => {
    votaciones = [votacion({ han_votado: 7 })]
    acciones.votar = () => {
      votaciones = []
      ultimas = [cerrada()]
      return respuesta(null)
    }
    const t = await abrir(RUTA)
    await pulsar(t, 'Sí')
    const cierre = await t.findByText('Se ha cerrado la votación. «Ruta de monte»: aprobada, 6 sí y 2 no.')
    await vi.waitFor(() => expect(cierre).toHaveFocus())
    expect(t.getByRole('status')).toHaveTextContent('✓ Sí')
    expect(t.queryByRole('button')).not.toBeInTheDocument()
  })

  test('si se cerró mientras tanto, lo explica sin dar por bueno el voto', async () => {
    acciones.votar = () => {
      votaciones = []
      ultimas = [cerrada({ aprobada: false, si: 2, no: 5 })]
      return fallo('VOTACION_CERRADA')
    }
    const t = await abrir(RUTA)
    await pulsar(t, 'Sí')
    expect(await t.findByText(/La votación se cerró mientras tanto\. .*rechazada, 2 sí y 5 no\./)).toBeInTheDocument()
    expect(t.queryByText('✓ Sí')).not.toBeInTheDocument()
    await reposar()
    expect(titulos()).toContain(RUTA)
  })

  test('si la han retirado, no enseña el resultado de otra vez', async () => {
    ultimas = [cerrada({ aprobada: false, cerrada_el: '2027-03-01T10:00:00+00:00' })]
    const t = await abrir(RUTA)
    await pulsar(t, 'Sí')
    await vi.waitFor(() => expect(numero()).toBe('1'))
    votaciones = []
    await volver()
    expect(await t.findByText('Quien la propuso ha retirado «Ruta de monte».')).toBeInTheDocument()
  })
})

describe('el número de Inicio', () => {
  test('está en todas las pantallas y cambia al responder en Actividades', async () => {
    ir('#/actividades')
    render(App)
    await vi.waitFor(() => expect(numero()).toBe('2'))
    await pulsar(await tarjeta(RUTA), 'Sí')
    await vi.waitFor(() => expect(numero()).toBe('1'))
  })

  test('y en «Lo que has apuntado»', async () => {
    acciones.mis_registros = () =>
      respuesta([
        { id: 'r1', actividad: 'tenis', nombre: 'Tenis', categoria: 'deporte', puntos: 5, fecha: '2027-06-12', es_mio: false,
          mi_estado: quedadas.length ? 'sin_responder' : 'confirmada', puntua: false, editable: false, personas: quedada().personas },
      ])
    ir('#/mis-registros')
    render(App)
    await vi.waitFor(() => expect(numero()).toBe('2'))
    const estuve = await screen.findByRole('button', { name: 'Estuve' })
    await reposar()
    await fireEvent.click(estuve)
    await vi.waitFor(() => expect(numero()).toBe('1'))
  })

  test('si no se puede saber, no hay ninguno, y vuelve al volver a la pestaña', async () => {
    ir('#/temporadas')
    render(App)
    await vi.waitFor(() => expect(numero()).toBe('2'))
    acciones.pendientes = sinRed
    await volver()
    await vi.waitFor(() => expect(numero()).toBeNull())
    delete acciones.pendientes
    await volver()
    await vi.waitFor(() => expect(numero()).toBe('2'))
  })

  test('no pasa de una persona a otra, tampoco si llega tarde', async () => {
    ir('#/temporadas')
    render(App)
    await vi.waitFor(() => expect(numero()).toBe('2'))
    // Una cuenta de la primera sesión que contesta cuando ya ha entrado otra persona.
    const tardias: ((valor: unknown) => void)[] = []
    acciones.pendientes = () => new Promise((resolver) => tardias.push(resolver))
    await volver()
    await vi.waitFor(() => expect(tardias).toHaveLength(1))
    await salir()
    await screen.findByLabelText('Usuario')
    await entrar('benat', 'secreta')
    await screen.findByRole('navigation')
    expect(numero()).toBeNull()
    tardias[0](respuesta([quedada(), quedada({ registro: 'r2' })]))
    await reposar()
    expect(numero()).toBeNull()
    await vi.waitFor(() => expect(tardias).toHaveLength(2))
    tardias[1](respuesta([]))
    await vi.waitFor(() => expect(numero()).toBe('1'))
  })

  test('salir con una respuesta en camino no dice que la sesión se ha cerrado', async () => {
    let contestar = (_: unknown) => {}
    acciones.responder = () => new Promise((resolver) => (contestar = resolver))
    await pulsar(await abrir(), 'Estuve')
    await vi.waitFor(() => expect(llamadas('responder')).toHaveLength(1))
    await salir()
    await screen.findByLabelText('Usuario')
    const antes = supabase.rpc.mock.calls.length
    contestar(respuesta(null))
    await reposar()
    expect(supabase.rpc.mock.calls).toHaveLength(antes)
    expect(sesion.aviso).toBeNull()
  })
})

describe('Temporadas', () => {
  const abrirTemporadas = async () => {
    ir('#/temporadas')
    render(App)
    await screen.findByText(/días para destapar/)
    return screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
  }

  test('el año en curso, tapado y con la cuenta atrás', async () => {
    expect(await abrirTemporadas()).toEqual(['2027'])
    expect(screen.getByText('Aquí aparecerá 2027 cuando se destape')).toBeInTheDocument()
    expect(screen.getByText('206')).toBeInTheDocument()
  })

  test('en el margen, la cuenta atrás es del año anterior', async () => {
    temporada = { hoy: '2028-01-03', anio: 2028, margen_anio: 2027, dias: 3, destapados: [] }
    expect(await abrirTemporadas()).toEqual(['2027', '2028'])
    const [anterior, nuevo] = within(screen.getByRole('main')).getAllByRole('listitem')
    expect(anterior).toHaveTextContent('3 días para destapar')
    expect(nuevo).not.toHaveTextContent('días')
  })

  test('de los destapados no promete nada ni lleva a ninguna parte', async () => {
    temporada = { hoy: '2029-02-01', anio: 2029, margen_anio: null, dias: 339, destapados: [2027, 2028] }
    expect(await abrirTemporadas()).toEqual(['2029', '2028', '2027'])
    expect(screen.getAllByText(/Esta versión de la web no puede enseñarlo/)).toHaveLength(2)
    expect(within(screen.getByRole('main')).queryByRole('link')).not.toBeInTheDocument()
  })
})
