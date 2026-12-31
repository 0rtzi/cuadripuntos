import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { ir } from '../../src/lib/ruta.svelte'
import { sesion } from '../../src/lib/sesion.svelte'
import { conSesion, fallo, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

const actividad = (id: string, nombre: string, extra = {}) => ({
  id, nombre, categoria: 'deporte', tipo: 'compartida', puntos: 5, puntos_proximo_anio: 5, retirada_desde: null,
  aprobada_el: '2027-01-10', ...extra,
})
const persona = (id: string, nombre: string) => ({ id, nombre, inicial: nombre[0], color: '#9fd4ff' })
const registro = (extra = {}) => ({
  id: 'r1', actividad: 'tenis', nombre: 'Tenis', categoria: 'deporte', puntos: 5, fecha: '2027-06-10', es_mio: true,
  mi_estado: 'confirmada', puntua: false, editable: true,
  personas: [{ id: 'b', nombre: 'Beñat', estado: 'sin_responder' }], ...extra,
})

/** Lo que contesta el servidor; cada prueba lo cambia. */
let temporada: { hoy: string; anio: number; margen_anio: number | null }
let catalogo: ReturnType<typeof actividad>[]
let registros: Record<number, ReturnType<typeof registro>[]>
let personas: ReturnType<typeof persona>[]
let acciones: Record<string, (args: any) => unknown>

beforeEach(() => {
  reiniciar()
  conSesion()
  temporada = { hoy: '2027-06-14', anio: 2027, margen_anio: null }
  catalogo = [actividad('cine', 'Cine', { tipo: 'individual', categoria: 'planes' }), actividad('padel', 'Pádel'), actividad('tenis', 'Tenis')]
  registros = {}
  personas = [persona('c', 'Carla'), persona('1', 'Ana'), persona('b', 'Beñat')]
  acciones = {}
  supabase.rpc.mockImplementation(async (funcion: string, args: any) => {
    if (acciones[funcion]) return acciones[funcion](args)
    const datos: Record<string, unknown> = {
      mi_perfil: PERFIL,
      estado_temporada: temporada,
      catalogo,
      personas_activas: personas,
      mis_registros: registros[args?.p_anio] ?? [],
      pendientes: [],
      votaciones_abiertas: [],
      ultimas_votaciones: [],
      registrar: { id: 'nuevo', falta: ['Beñat'] },
    }
    return respuesta(datos[funcion] ?? null)
  })
  sesion.perfil = null
  sesion.aviso = null
  ir('#/registrar')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const llamadas = (funcion: string) => supabase.rpc.mock.calls.filter(([f]) => f === funcion).map(([, args]) => args)
const elegir = async (nombre: string | RegExp) => fireEvent.click(await screen.findByRole('radio', { name: nombre }))
const con = (nombre: string) => fireEvent.click(screen.getByRole('checkbox', { name: nombre }))
const enviar = (nombre = 'Registrar') => fireEvent.click(screen.getByRole('button', { name: nombre }))
const ofrecidas = () =>
  within(screen.getByRole('group', { name: '¿Qué has hecho?' })).getAllByRole('radio').map((r) => (r as HTMLInputElement).value)
async function tenisConBenat() {
  await elegir('Tenis')
  await con('Beñat')
}
/** Los toques justo después de cambiar los botones de sitio no cuentan. */
const reposar = () => new Promise((seguir) => setTimeout(seguir, 650))

describe('registrar', () => {
  test('dos toques seguidos envían un solo registro', async () => {
    let contestar = (_: unknown) => {}
    acciones.registrar = () => new Promise((resolver) => (contestar = resolver))
    render(App)
    await tenisConBenat()
    await enviar()
    const boton = screen.getByRole('button', { name: 'Enviando…' })
    expect(boton).toHaveAttribute('aria-disabled', 'true')
    await fireEvent.click(boton)
    expect(llamadas('registrar')).toEqual([{ p_actividad: 'tenis', p_fecha: '2027-06-14', p_con: ['b'] }])
    contestar(respuesta({ id: 'nuevo', falta: ['Beñat'] }))
    expect(await screen.findByText('Apuntado. Falta que confirme Beñat.')).toHaveFocus()
  })

  test('«Hoy» es la fecha del servidor aunque el móvil diga otra', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime('2027-06-20')
    render(App)
    await tenisConBenat()
    expect(screen.getByRole('radio', { name: /^Hoy/ })).toBeChecked()
    await enviar()
    expect(llamadas('registrar')).toEqual([expect.objectContaining({ p_fecha: '2027-06-14' })])
  })

  test('«Con quién» solo aparece en actividades compartidas, por orden y sin mí', async () => {
    render(App)
    await elegir('Cine')
    expect(screen.queryByRole('group', { name: '¿Con quién?' })).not.toBeInTheDocument()
    await elegir('Tenis')
    const grupo = within(screen.getByRole('group', { name: '¿Con quién?' }))
    expect(grupo.getAllByRole('checkbox').map((c) => (c as HTMLInputElement).value)).toEqual(['b', 'c'])
  })

  test('una individual se envía sin nadie, aunque antes se hubiera elegido a alguien', async () => {
    acciones.registrar = () => respuesta({ id: 'nuevo', falta: [] })
    render(App)
    await tenisConBenat()
    await elegir('Cine')
    await enviar()
    expect(await screen.findByText('Apuntado. Ya puntúa.')).toBeInTheDocument()
    expect(llamadas('registrar')).toEqual([{ p_actividad: 'cine', p_fecha: '2027-06-14', p_con: [] }])
  })

  test('sin completar dice qué falta y no envía nada', async () => {
    render(App)
    await screen.findByRole('radio', { name: 'Tenis' })
    await enviar()
    expect(screen.getByRole('alert')).toHaveTextContent('Elige qué has hecho.')
    await elegir('Tenis')
    await enviar()
    expect(screen.getByRole('alert')).toHaveTextContent('Elige con quién ha sido.')
    await con('Beñat')
    await elegir('Otro día')
    await enviar()
    expect(screen.getByRole('alert')).toHaveTextContent('Elige un día')
    expect(llamadas('registrar')).toEqual([])
  })

  test('al terminar se puede deshacer, y lo elegido sigue ahí', async () => {
    render(App)
    await tenisConBenat()
    await enviar()
    const deshacer = await screen.findByRole('button', { name: 'Deshacer' })
    // El segundo toque de un doble toque no borra lo recién apuntado.
    await fireEvent.click(deshacer)
    expect(llamadas('borrar_registro')).toEqual([])
    await reposar()
    await fireEvent.click(deshacer)
    expect(await screen.findByText('Deshecho: no se ha apuntado nada.')).toHaveFocus()
    expect(llamadas('borrar_registro')).toEqual([{ p_registro: 'nuevo' }])
    expect(screen.getByRole('radio', { name: 'Tenis' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Beñat' })).toBeChecked()
  })

  test('si alguien confirma antes de deshacer, lo explica y no dice que se ha deshecho', async () => {
    acciones.borrar_registro = () => fallo('YA_CONFIRMADO')
    render(App)
    await tenisConBenat()
    await enviar()
    await screen.findByRole('button', { name: 'Deshacer' })
    await reposar()
    await enviar('Deshacer')
    expect(await screen.findByRole('alert')).toHaveTextContent(/ya lo ha confirmado/)
    // Ya no falta que confirme nadie.
    expect(screen.getByText('Apuntado.')).toBeInTheDocument()
    expect(screen.queryByText(/Falta que confirme/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Deshecho/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument()
  })

  test('si falla la conexión, lo elegido sigue ahí', async () => {
    acciones.registrar = () => ({ data: null, error: { message: 'Failed to fetch' }, status: 0 })
    render(App)
    await tenisConBenat()
    await enviar()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No hay conexión, así que puede que ya esté apuntado. Vuelve a intentarlo: no se duplicará.',
    )
    expect(screen.getByRole('radio', { name: 'Tenis' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Beñat' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Registrar' })).toHaveAttribute('aria-disabled', 'false')
  })

  test('si a alguien le han quitado el acceso entretanto, deja de estar elegido y se dice', async () => {
    acciones.registrar = () => {
      personas = [persona('c', 'Carla')]
      return fallo('PERSONA_NO_VALIDA')
    }
    render(App)
    await tenisConBenat()
    await con('Carla')
    await enviar()
    expect(await screen.findByRole('alert')).toHaveTextContent('Revisa con quién fue')
    await vi.waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Beñat' })).not.toBeInTheDocument())
    expect(screen.getByRole('checkbox', { name: 'Carla' })).toBeChecked()
  })
})

describe('empezar otro registro', () => {
  const enLaBarra = (opciones = {}) =>
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Registrar' }), opciones)
  /** Lo que tarda el navegador en avisar de que ha cambiado la dirección. */
  const avisoDeDireccion = () => new Promise((seguir) => setTimeout(seguir, 50))

  test('con «Apuntado» en pantalla, «Registrar» de la barra trae el formulario en blanco', async () => {
    render(App)
    await tenisConBenat()
    await enviar()
    await screen.findByText(/^Apuntado/)
    await reposar()
    await enLaBarra()
    expect(await screen.findByRole('radio', { name: 'Tenis' })).not.toBeChecked()
    expect(screen.queryByText(/^Apuntado/)).not.toBeInTheDocument()
    expect(llamadas('borrar_registro')).toEqual([])
  })

  test('abrir «Registrar» en otra pestaña no toca esta', async () => {
    render(App)
    await tenisConBenat()
    await enviar()
    await screen.findByText(/^Apuntado/)
    await reposar()
    await enLaBarra({ ctrlKey: true })
    expect(screen.getByText(/^Apuntado/)).toBeInTheDocument()
  })

  test.each([
    ['«Apuntar otra cosa»', () => enviar('Apuntar otra cosa')],
    ['«Registrar» de la barra', () => enLaBarra()],
  ])('%s no vuelve a elegir la actividad con la que se llegó', async (_, empezar) => {
    ir('#/registrar?actividad=padel')
    render(App)
    expect(await screen.findByRole('radio', { name: 'Pádel' })).toBeChecked()
    await con('Beñat')
    await enviar()
    await screen.findByText(/^Apuntado/)
    await reposar()
    await empezar()
    expect(await screen.findByRole('radio', { name: 'Pádel' })).not.toBeChecked()
    await avisoDeDireccion()
    expect(screen.getByRole('radio', { name: 'Pádel' })).not.toBeChecked()
  })

  test('si la primera carga falla, al reintentar sigue eligiéndola', async () => {
    let fallos = 1
    acciones.catalogo = () =>
      fallos-- > 0 ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : respuesta(catalogo)
    ir('#/registrar?actividad=padel')
    render(App)
    await fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('radio', { name: 'Pádel' })).toBeChecked()
  })

  test.each(['#/registrar', '#/registrar?actividad=tenis'])(
    'un formulario a medias en %s no se borra al tocar «Registrar» en la barra',
    async (direccion) => {
      ir(direccion)
      render(App)
      await tenisConBenat()
      await elegir(/^Ayer/)
      await enLaBarra()
      await avisoDeDireccion()
      expect(screen.getByText('Tenis con Beñat, domingo 13 de junio.')).toBeInTheDocument()
      expect(screen.getByRole('checkbox', { name: 'Beñat' })).toBeChecked()
    },
  )

  test('tocar la barra mientras se envía, o justo al acabar, ni pierde ni repite nada', async () => {
    let contestar = (_: unknown) => {}
    acciones.registrar = () => new Promise((resolver) => (contestar = resolver))
    ir('#/registrar?actividad=tenis')
    render(App)
    await tenisConBenat()
    await enviar()
    await enLaBarra()
    await avisoDeDireccion()
    expect(screen.getByRole('button', { name: 'Enviando…' })).toBeInTheDocument()
    contestar(respuesta({ id: 'nuevo', falta: ['Beñat'] }))
    await screen.findByText('Apuntado. Falta que confirme Beñat.')
    // Este toque iba dirigido a lo que había antes.
    await enLaBarra()
    expect(screen.getByText('Apuntado. Falta que confirme Beñat.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeInTheDocument()
    expect(llamadas('registrar')).toHaveLength(1)
  })

  test('tocar la barra mientras se deshace tampoco', async () => {
    let contestar = (_: unknown) => {}
    acciones.borrar_registro = () => new Promise((resolver) => (contestar = resolver))
    render(App)
    await tenisConBenat()
    await enviar()
    await screen.findByRole('button', { name: 'Deshacer' })
    await reposar()
    await enviar('Deshacer')
    await enLaBarra()
    contestar(respuesta(null))
    expect(await screen.findByText('Deshecho: no se ha apuntado nada.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Tenis' })).toBeChecked()
  })

  test('«atrás» lleva a la pantalla de la que se venía', async () => {
    ir('#/actividades')
    ir('#/registrar?actividad=padel')
    render(App)
    await screen.findByRole('radio', { name: 'Pádel' })
    await enLaBarra()
    await avisoDeDireccion()
    history.back()
    expect(await screen.findByRole('heading', { name: 'Actividades' })).toBeInTheDocument()
    expect(location.hash).toBe('#/actividades')
  })
})

describe('sin actividades aprobadas', () => {
  const abierta = { id: 'p1', tipo: 'alta', nombre: 'Mus', mi_voto: null }
  beforeEach(() => {
    catalogo = []
  })

  test('con votaciones abiertas, lleva a votarlas', async () => {
    acciones.votaciones_abiertas = () => respuesta([abierta])
    render(App)
    expect(
      await screen.findByText(
        'Aún no hay actividades aprobadas. Vota las que están abiertas o propón otra. Cuando se aprueben podrás apuntar también lo que ya hayas hecho en 2027.',
      ),
    ).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Ir a Actividades' })).toHaveAttribute('href', '#/actividades')
    expect(screen.queryByText(/la primera/)).not.toBeInTheDocument()
  })

  test('después de 2027 no promete apuntar lo ya hecho', async () => {
    temporada = { hoy: '2028-06-14', anio: 2028, margen_anio: null }
    acciones.votaciones_abiertas = () => respuesta([abierta])
    render(App)
    expect(
      await screen.findByText('Aún no hay actividades aprobadas. Vota las que están abiertas o propón otra.'),
    ).toBeInTheDocument()
  })

  test('sin votaciones abiertas no manda a votar', async () => {
    render(App)
    expect(await screen.findByText(/^Aún no hay actividades aprobadas\. Propón la primera\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Proponer la primera' })).toHaveAttribute('href', '#/proponer')
    expect(within(screen.getByRole('main')).queryByText(/[Vv]ota/)).not.toBeInTheDocument()
  })

  test('si no se sabe si hay votaciones, no afirma nada de ellas', async () => {
    acciones.votaciones_abiertas = () => ({ data: null, error: { message: 'Failed to fetch' }, status: 0 })
    render(App)
    expect(await screen.findByText(/^Aún no hay actividades aprobadas\./)).not.toHaveTextContent(/abiertas|la primera/)
    expect(screen.getByRole('link', { name: 'Ir a Actividades' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })
})

test('que fallen las votaciones no impide registrar', async () => {
  acciones.votaciones_abiertas = () => ({ data: null, error: { message: 'Failed to fetch' }, status: 0 })
  render(App)
  await tenisConBenat()
  await enviar()
  expect(await screen.findByText('Apuntado. Falta que confirme Beñat.')).toBeInTheDocument()
})

describe('YA_PENDIENTE', () => {
  beforeEach(() => {
    acciones.registrar = () => fallo('YA_PENDIENTE', 400, 'r9')
    acciones.pendientes = () =>
      respuesta([
        { registro: 'r9', actividad: 'tenis', nombre: 'Tenis', fecha: '2027-06-14', creado_por: 'Beñat',
          personas: [{ id: 'b', nombre: 'Beñat', estado: 'confirmada' }] },
      ])
  })

  test('ofrece confirmar lo que ya existe', async () => {
    render(App)
    await tenisConBenat()
    await enviar()
    expect(await screen.findByText('Beñat ya lo apuntó. ¿Es lo mismo?')).toHaveFocus()
    await reposar()
    await enviar('Sí, es lo mismo')
    expect(await screen.findByText(/^Confirmado\./)).toHaveFocus()
    expect(llamadas('responder')).toEqual([
      { p_registro: 'r9', p_estuve: true, p_actividad: 'tenis', p_fecha: '2027-06-14' },
    ])
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument()
  })

  test('si no es lo mismo, dice qué hacer y no contesta por nadie', async () => {
    render(App)
    await tenisConBenat()
    await enviar()
    await screen.findByText('Beñat ya lo apuntó. ¿Es lo mismo?')
    await reposar()
    await enviar('No, es otra cosa')
    expect(screen.getByRole('alert')).toHaveTextContent('contesta «No estuve»')
    expect(llamadas('responder')).toEqual([])
  })

  test('si no se puede saber quién lo apuntó, se ofrece igual', async () => {
    acciones.pendientes = () => ({ data: null, error: { message: 'Failed to fetch' }, status: 0 })
    render(App)
    await tenisConBenat()
    await enviar()
    expect(await screen.findByText('Alguien ya lo apuntó. ¿Es lo mismo?')).toBeInTheDocument()
  })

  test('si lo cambian mientras se contesta, lo explica y no lo da por confirmado', async () => {
    acciones.responder = () => fallo('HA_CAMBIADO')
    render(App)
    await tenisConBenat()
    await enviar()
    await screen.findByText('Beñat ya lo apuntó. ¿Es lo mismo?')
    await reposar()
    await enviar('Sí, es lo mismo')
    expect(await screen.findByRole('alert')).toHaveTextContent('ha cambiado')
    expect(screen.queryByText(/^Confirmado/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Registrar' })).toBeInTheDocument()
  })

  test('cambiar lo elegido retira la pregunta', async () => {
    render(App)
    await tenisConBenat()
    await enviar()
    await screen.findByText('Beñat ya lo apuntó. ¿Es lo mismo?')
    await elegir(/^Ayer/)
    expect(screen.queryByText(/¿Es lo mismo\?/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Registrar' })).toBeInTheDocument()
  })
})

describe('qué', () => {
  test('primero las usadas hace poco, sin las que no hice, y el resto a petición', async () => {
    registros[2027] = [
      registro({ id: 'x', actividad: 'padel', mi_estado: 'no_estuvo' }),
      registro({ id: 'y', actividad: 'tenis' }),
      registro({ id: 'z', actividad: 'tenis' }),
    ]
    render(App)
    await screen.findByRole('radio', { name: 'Tenis' })
    expect(ofrecidas()).toEqual(['tenis'])
    await fireEvent.click(screen.getByRole('button', { name: 'Ver todas las actividades' }))
    expect(ofrecidas()).toEqual(['tenis', 'cine', 'padel'])
  })

  test('con menos de cinco mira también el año anterior', async () => {
    temporada = { hoy: '2028-02-10', anio: 2028, margen_anio: null }
    registros[2028] = [registro({ actividad: 'padel', fecha: '2028-02-01' })]
    registros[2027] = [registro({ actividad: 'cine', fecha: '2027-12-01' })]
    render(App)
    await screen.findByRole('radio', { name: 'Pádel' })
    expect(ofrecidas()).toEqual(['padel', 'cine'])
  })

  test('el buscador ignora tildes y mayúsculas, e Intro no envía el formulario', async () => {
    render(App)
    await tenisConBenat()
    const buscador = screen.getByRole('searchbox', { name: 'Buscar actividad' })
    await fireEvent.input(buscador, { target: { value: 'PADEL' } })
    expect(ofrecidas()).toEqual(['padel'])
    const evento = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true })
    buscador.dispatchEvent(evento)
    expect(evento.defaultPrevented).toBe(true)
    await fireEvent.input(buscador, { target: { value: 'esgrima' } })
    expect(screen.getByText(/No hay ninguna actividad así/)).toBeInTheDocument()
    // Lo elegido se sigue viendo aunque la búsqueda no lo enseñe.
    expect(screen.getByText('Tenis con Beñat, lunes 14 de junio.')).toBeInTheDocument()
  })

  test('?actividad la trae elegida', async () => {
    ir('#/registrar?actividad=padel')
    registros[2027] = [registro()]
    render(App)
    expect(await screen.findByRole('radio', { name: 'Pádel' })).toBeChecked()
  })

  test('nunca enseña puntos', async () => {
    render(App)
    await tenisConBenat()
    expect(screen.getByRole('main')).not.toHaveTextContent(/punto/i)
  })
})

describe('cuándo', () => {
  test('el 1 de enero de 2027 no hay ayer que valga', async () => {
    temporada = { hoy: '2027-01-01', anio: 2027, margen_anio: null }
    render(App)
    await screen.findByRole('radio', { name: /^Hoy/ })
    expect(screen.queryByRole('radio', { name: /^Ayer/ })).not.toBeInTheDocument()
  })

  test('antes de la primera temporada lo dice en vez de enseñar el formulario', async () => {
    temporada = { hoy: '2026-12-30', anio: 2027, margen_anio: null }
    render(App)
    expect(await screen.findByText(/Se empieza el viernes 1 de enero de 2027/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registrar' })).not.toBeInTheDocument()
  })

  test('«Otro día» se limita a los días que se pueden registrar', async () => {
    temporada = { hoy: '2028-01-03', anio: 2028, margen_anio: 2027 }
    render(App)
    await tenisConBenat()
    await elegir('Otro día')
    const dia = screen.getByLabelText('Qué día')
    expect(dia).toHaveAttribute('min', '2027-01-01')
    expect(dia).toHaveAttribute('max', '2028-01-03')
    await fireEvent.input(dia, { target: { value: '2028-01-04' } })
    await enviar()
    expect(screen.getByRole('alert')).toHaveTextContent('Elige un día')
    await fireEvent.input(dia, { target: { value: '2027-12-31' } })
    await enviar()
    expect(llamadas('registrar')).toEqual([{ p_actividad: 'tenis', p_fecha: '2027-12-31', p_con: ['b'] }])
  })

  test('en el margen, cada actividad se ofrece solo en los años en que vale', async () => {
    temporada = { hoy: '2028-01-03', anio: 2028, margen_anio: 2027 }
    catalogo = [
      actividad('tenis-viejo', 'Tenis', { retirada_desde: 2028 }),
      actividad('tenis-nuevo', 'Tenis', { aprobada_el: '2028-01-02' }),
      actividad('padel', 'Pádel'),
    ]
    render(App)
    await screen.findByRole('radio', { name: 'Pádel' })
    expect(ofrecidas()).toEqual(['tenis-nuevo', 'padel'])
    await elegir('Tenis')
    await elegir('Otro día')
    await fireEvent.input(screen.getByLabelText('Qué día'), { target: { value: '2027-12-31' } })
    expect(ofrecidas()).toEqual(['tenis-viejo', 'padel'])
    // La que estaba elegida no vale ese día: se dice y no se envía.
    await enviar()
    expect(screen.getByRole('alert')).toHaveTextContent('«Tenis» se aprobó el domingo 2 de enero')
    expect(llamadas('registrar')).toEqual([])
  })

  test('si cambia el día con la página abierta, «Hoy» cambia también', async () => {
    render(App)
    await tenisConBenat()
    temporada = { hoy: '2027-06-15', anio: 2027, margen_anio: null }
    document.dispatchEvent(new Event('visibilitychange'))
    await screen.findByText('Tenis con Beñat, martes 15 de junio.')
  })

  test('si ya se había elegido el día, sigue siendo ese', async () => {
    render(App)
    await tenisConBenat()
    await elegir(/^Hoy/)
    temporada = { hoy: '2027-06-15', anio: 2027, margen_anio: null }
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(screen.getByRole('radio', { name: /^Ayer/ })).toBeChecked())
    expect(screen.getByText('Tenis con Beñat, lunes 14 de junio.')).toBeInTheDocument()
  })
})

describe('editar', () => {
  beforeEach(() => {
    registros[2027] = [registro()]
    ir('#/registrar?editar=r1')
  })

  test('trae lo apuntado, guarda la lista completa y vuelve diciéndolo', async () => {
    render(App)
    expect(await screen.findByRole('radio', { name: 'Tenis' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Beñat' })).toBeChecked()
    expect(screen.getByLabelText('Qué día')).toHaveValue('2027-06-10')
    await con('Carla')
    await enviar('Guardar cambios')
    expect(await screen.findByText('Cambios guardados.')).toHaveFocus()
    expect(llamadas('editar_registro')).toEqual([
      { p_registro: 'r1', p_actividad: 'tenis', p_fecha: '2027-06-10', p_con: ['b', 'c'] },
    ])
    expect(location.hash).toBe('#/mis-registros')
  })

  test('quien ya no tiene acceso sigue en el registro si no se le quita', async () => {
    registros[2027] = [registro({ personas: [{ id: 'z', nombre: 'Zoe', estado: 'sin_responder' }] })]
    render(App)
    expect(await screen.findByRole('checkbox', { name: 'Zoe' })).toBeChecked()
    await enviar('Guardar cambios')
    expect(llamadas('editar_registro')).toEqual([expect.objectContaining({ p_con: ['z'] })])
  })

  test('si falla la conexión no habla de duplicados', async () => {
    acciones.editar_registro = () => ({ data: null, error: { message: 'Failed to fetch' }, status: 0 })
    render(App)
    await screen.findByRole('radio', { name: 'Tenis' })
    await enviar('Guardar cambios')
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión. Lo que has escrito sigue aquí.')
  })

  test('avisa de las respuestas que se pierden solo si cambia la actividad o el día', async () => {
    registros[2027] = [
      registro({ mi_estado: 'no_estuvo', personas: [{ id: 'b', nombre: 'Beñat', estado: 'no_estuvo' }] }),
    ]
    render(App)
    await screen.findByRole('radio', { name: 'Tenis' })
    expect(screen.queryByText(/tendrá que volver a contestar/)).not.toBeInTheDocument()
    await elegir(/^Ayer/)
    expect(screen.getByText(/Beñat tendrá que volver a contestar/)).toBeInTheDocument()
    expect(screen.getByText(/Dijiste que no estuviste: al guardar contará que sí/)).toBeInTheDocument()
  })

  test('al pasar a individual avisa de quién sale', async () => {
    render(App)
    await screen.findByRole('radio', { name: 'Tenis' })
    await fireEvent.click(screen.getByRole('button', { name: 'Ver todas las actividades' }))
    await elegir('Cine')
    expect(screen.getByText(/Beñat dejará de estar en este registro/)).toBeInTheDocument()
  })

  test('lo ya confirmado por otra persona no se puede editar', async () => {
    registros[2027] = [registro({ editable: false })]
    render(App)
    expect(await screen.findByText(/ya lo ha confirmado/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
  })

  test('si lo confirman mientras se edita, se explica y se vuelve a la lista', async () => {
    acciones.editar_registro = () => {
      registros[2027] = [registro({ editable: false, puntua: true })]
      return fallo('YA_CONFIRMADO')
    }
    render(App)
    await screen.findByRole('radio', { name: 'Tenis' })
    await enviar('Guardar cambios')
    expect(await screen.findByText(/No se han guardado los cambios.*ya lo ha confirmado/)).toHaveFocus()
    expect(await screen.findByText(/Puntúa/)).toBeInTheDocument()
  })

  test('un registro que ya no está lo dice', async () => {
    ir('#/registrar?editar=otro')
    render(App)
    expect(await screen.findByText(/Ese registro ya no está/)).toBeInTheDocument()
  })

  test('encuentra lo de diciembre en el margen', async () => {
    temporada = { hoy: '2028-01-03', anio: 2028, margen_anio: 2027 }
    registros[2027] = [registro({ fecha: '2027-12-30' })]
    render(App)
    expect(await screen.findByLabelText('Qué día')).toHaveValue('2027-12-30')
    await enviar('Guardar cambios')
    await screen.findByText('Cambios guardados.')
    expect(await screen.findByRole('button', { name: '2027' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('tocar «Registrar» en la barra deja el formulario en blanco', async () => {
    render(App)
    await screen.findByRole('button', { name: 'Guardar cambios' })
    ir('#/registrar')
    expect(await screen.findByRole('button', { name: 'Registrar' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Tenis' })).not.toBeChecked()
  })
})
