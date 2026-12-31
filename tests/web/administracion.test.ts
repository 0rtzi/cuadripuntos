import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { fireEvent, render, screen, within } from '@testing-library/svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { seLee } from '../../src/lib/color'
import { ir } from '../../src/lib/ruta.svelte'
import { sesion } from '../../src/lib/sesion.svelte'
import { conSesion, fallo, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

const fila = (id: string, usuario: string, nombre: string, color: string, extra = {}) => ({
  id, usuario, nombre, inicial: nombre[0], color, activa: true, admin: false, con_acceso: true, ...extra,
})
const PERSONAS = [
  fila('3', 'dani', 'Dani', '#1fae7c', { activa: false }),
  fila('1', 'ana', 'Ana', '#ff5a38', { admin: true }),
  fila('4', 'eva', 'Eva', '#ffb0cf', { con_acceso: false }),
  fila('2', 'benat', 'Beñat', '#2b48e0'),
]

const rechazo = (estado: number, cuerpo: object) => ({
  data: null,
  error: new FunctionsHttpError(new Response(JSON.stringify(cuerpo), { status: estado })),
})

beforeEach(() => {
  reiniciar()
  conSesion()
  supabase.rpc.mockImplementation(async (funcion: string) => {
    if (funcion === 'mi_perfil') return respuesta({ ...PERFIL, admin: true })
    return respuesta(funcion === 'admin_personas' ? PERSONAS : null)
  })
  sesion.perfil = null
  sesion.aviso = null
  ir('#/administracion')
})

const boton = (nombre: string) => screen.findByRole('button', { name: nombre })
const escribir = (etiqueta: string, valor: string) =>
  fireEvent.input(screen.getByLabelText(etiqueta), { target: { value: valor } })
const filaDe = (nombre: string) => screen.getByRole('listitem', { name: nombre })
const enviado = () => supabase.functions.invoke.mock.calls.map(([funcion, opciones]) => [funcion, opciones.body])

test('quien no administra no ve las personas ni las pide', async () => {
  supabase.rpc.mockResolvedValue(respuesta(PERFIL))
  render(App)
  expect(await screen.findByText('Esto solo puede hacerlo quien administra.')).toBeInTheDocument()
  expect(supabase.rpc).not.toHaveBeenCalledWith('admin_personas', undefined)
})

describe('lista', () => {
  test('ordena por nombre y dice el estado de cada persona con palabras', async () => {
    render(App)
    await boton('Editar a Ana')
    const nombres = screen.getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))
    expect(nombres).toEqual(['Ana', 'Beñat', 'Dani', 'Eva'])
    expect(filaDe('Ana')).toHaveTextContent('Administra')
    expect(filaDe('Beñat')).toHaveTextContent('Puede entrar')
    expect(filaDe('Dani')).toHaveTextContent('Bloqueada')
    expect(filaDe('Eva')).toHaveTextContent('Sin cuenta')
  })

  test('nadie puede bloquearse; cada estado ofrece lo suyo', async () => {
    render(App)
    await boton('Editar a Ana')
    expect(screen.queryByRole('button', { name: 'Bloquear a Ana' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Desbloquear a Dani' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dar acceso a Eva' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cambiar contraseña de Eva' })).not.toBeInTheDocument()
  })

  test('si no carga, lo explica y deja reintentar', async () => {
    let veces = 0
    supabase.rpc.mockImplementation(async (funcion: string) => {
      if (funcion === 'mi_perfil') return respuesta({ ...PERFIL, admin: true })
      if (funcion !== 'admin_personas') return respuesta(null)
      return veces++ === 0 ? fallo('TypeError: Failed to fetch', 0) : respuesta(PERSONAS)
    })
    render(App)
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión.')
    await fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await boton('Editar a Ana')).toBeInTheDocument()
  })
})

describe('acciones', () => {
  async function rellenarNueva() {
    await fireEvent.click(await boton('Crear persona'))
    await escribir('Usuario', 'Nora')
    await escribir('Nombre', 'Nora')
    await escribir('Inicial', 'N')
    await escribir('Contraseña', 'ocho-letras')
    await fireEvent.input(screen.getByLabelText('Color'), { target: { value: '#c9e265' } })
  }

  test('crear envía los datos, cierra el formulario y vuelve a pedir la lista', async () => {
    render(App)
    await rellenarNueva()
    supabase.rpc.mockClear()
    await fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    expect(await screen.findByText('Nora ya puede entrar.')).toBeInTheDocument()
    expect(enviado()).toEqual([
      ['admin-usuarios', {
        tipo: 'crear', usuario: 'Nora', nombre: 'Nora', inicial: 'N', color: '#c9e265', contrasena: 'ocho-letras',
      }],
    ])
    expect(screen.queryByLabelText('Inicial')).not.toBeInTheDocument()
    expect(supabase.rpc).toHaveBeenCalledWith('admin_personas', undefined)
  })

  test.each([
    [rechazo(400, { error: 'COLOR_OCUPADO' }), 'Ese color ya lo tiene otra persona.'],
    [rechazo(500, {}), 'Algo ha fallado.'],
    [{ data: null, error: new FunctionsFetchError('Failed to fetch') }, 'No hay conexión.'],
  ])('si falla, lo explica y no se pierde lo escrito (%#)', async (resultado, texto) => {
    supabase.functions.invoke.mockResolvedValue(resultado)
    render(App)
    await rellenarNueva()
    await fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(texto)
    expect(screen.getByLabelText('Nombre')).toHaveValue('Nora')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('ocho-letras')
  })

  test('propone un color que nadie tiene, aunque los ocho habituales estén cogidos', async () => {
    const habituales = ['#ff5a38', '#2b48e0', '#ffc72e', '#1fae7c', '#ffb0cf', '#9fd4ff', '#d9d5e6', '#c9e265']
    const ocho = habituales.map((color, i) => fila(String(i + 1), `p${i}`, `P${i}`, color))
    supabase.rpc.mockImplementation(async (funcion: string) =>
      respuesta(funcion === 'mi_perfil' ? { ...PERFIL, admin: true } : ocho),
    )
    render(App)
    await fireEvent.click(await boton('Crear persona'))
    const propuesto = (screen.getByLabelText('Color') as HTMLInputElement).value
    expect(habituales).not.toContain(propuesto)
    expect(seLee(propuesto)).toBe(true)
  })

  test('el fallo de un formulario sale dentro de él, junto al botón', async () => {
    supabase.functions.invoke.mockResolvedValue(rechazo(500, {}))
    render(App)
    await fireEvent.click(await boton('Cambiar contraseña de Beñat'))
    await escribir('Contraseña nueva', 'ocho-letras')
    await fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    const formulario = screen.getByRole('form', { name: 'Contraseña de Beñat' })
    expect(await within(formulario).findByRole('alert')).toHaveTextContent('Algo ha fallado.')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  test('no admite un color sobre el que no se lea la inicial', async () => {
    render(App)
    await rellenarNueva()
    await fireEvent.input(screen.getByLabelText('Color'), { target: { value: '#777777' } })
    await fireEvent.click(screen.getByRole('button', { name: 'Crear' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('no se lee bien la inicial')
    expect(supabase.functions.invoke).not.toHaveBeenCalled()
  })

  test('bloquear actúa al momento y dice cómo quedó', async () => {
    render(App)
    await fireEvent.click(await boton('Bloquear a Beñat'))
    expect(await screen.findByText('Beñat ya no puede entrar.')).toBeInTheDocument()
    expect(enviado()).toEqual([['admin-usuarios', { tipo: 'bloquear', id: '2' }]])
  })

  /** Desde ahora, la lista llega así. */
  const listaNueva = (cambio: (p: (typeof PERSONAS)[number]) => object) =>
    supabase.rpc.mockImplementation(async (funcion: string) =>
      respuesta(
        funcion === 'mi_perfil'
          ? { ...PERFIL, admin: true }
          : funcion === 'admin_personas'
            ? PERSONAS.map((p) => ({ ...p, ...cambio(p) }))
            : null,
      ),
    )

  test('un bloqueo que se queda a medias lo dice, y se puede terminar', async () => {
    render(App)
    const bloquear = await boton('Bloquear a Beñat')
    // La base de datos ya le ha cortado el acceso, pero Auth ha fallado.
    listaNueva((p) => (p.id === '2' ? { activa: false } : {}))
    supabase.functions.invoke.mockResolvedValueOnce(rechazo(500, {}))
    await fireEvent.click(bloquear)
    const terminar = await boton('Terminar de bloquear a Beñat')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Beñat ya no puede entrar, pero el bloqueo se ha quedado a medias. Pulsa «Terminar de bloquear».',
    )
    expect(filaDe('Beñat')).toHaveTextContent('Bloqueada')
    // También se puede dar marcha atrás.
    expect(screen.getByRole('button', { name: 'Desbloquear a Beñat' })).toBeInTheDocument()

    await fireEvent.click(terminar)
    expect(await screen.findByText('Beñat ya no puede entrar.')).toBeInTheDocument()
    expect(enviado()).toEqual([
      ['admin-usuarios', { tipo: 'bloquear', id: '2' }],
      ['admin-usuarios', { tipo: 'bloquear', id: '2' }],
    ])
    await vi.waitFor(() => expect(terminar).not.toBeInTheDocument())
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Desbloquear a Beñat' })).toHaveFocus())
  })

  test('si el bloqueo no ha llegado a nada, el botón sigue siendo «Bloquear»', async () => {
    supabase.functions.invoke.mockResolvedValue(rechazo(500, {}))
    render(App)
    await fireEvent.click(await boton('Bloquear a Beñat'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo ha fallado.')
    expect(screen.getByRole('button', { name: 'Bloquear a Beñat' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Terminar/ })).not.toBeInTheDocument()
  })

  test('cuando una acción falla se vuelve a pedir la lista, y el formulario sigue como estaba', async () => {
    render(App)
    await fireEvent.click(await boton('Dar acceso a Eva'))
    await escribir('Contraseña nueva', 'ocho-letras')
    listaNueva((p) => (p.id === '4' ? { con_acceso: true } : {}))
    supabase.functions.invoke.mockResolvedValue(rechazo(400, { error: 'YA_TIENE_ACCESO' }))
    await fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Esa persona ya tiene cuenta.')
    await vi.waitFor(() => expect(filaDe('Eva')).toHaveTextContent('Puede entrar'))
    expect(screen.getByLabelText('Contraseña nueva')).toHaveValue('ocho-letras')
  })

  test('si tampoco llega la lista, queda la que había y un solo aviso', async () => {
    render(App)
    const bloquear = await boton('Bloquear a Beñat')
    supabase.rpc.mockResolvedValue(fallo('TypeError: Failed to fetch', 0))
    supabase.functions.invoke.mockResolvedValue({ data: null, error: new FunctionsFetchError('Failed to fetch') })
    await fireEvent.click(bloquear)
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión.')
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Bloquear a Beñat' })).toHaveAttribute('aria-disabled', 'false'))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  test('dar acceso a alguien bloqueado no dice que ya puede entrar', async () => {
    listaNueva((p) => (p.id === '4' ? { activa: false } : {}))
    render(App)
    await fireEvent.click(await boton('Dar acceso a Eva'))
    await escribir('Contraseña nueva', 'ocho-letras')
    listaNueva((p) => (p.id === '4' ? { activa: false, con_acceso: true } : {}))
    await fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(
      await screen.findByText('Cuenta creada, pero Eva sigue con el bloqueo y no puede entrar. Pulsa «Desbloquear».'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/ya puede entrar/)).not.toBeInTheDocument()
  })

  test('desbloquear a alguien sin cuenta no dice que puede volver a entrar', async () => {
    listaNueva((p) => (p.id === '4' ? { activa: false } : {}))
    render(App)
    const desbloquear = await boton('Desbloquear a Eva')
    listaNueva(() => ({}))
    await fireEvent.click(desbloquear)
    expect(
      await screen.findByText('Bloqueo quitado, pero Eva no tiene cuenta y no puede entrar. Pulsa «Dar acceso».'),
    ).toBeInTheDocument()
  })

  describe('lo que se dice al acabar sale de la lista recién pedida', () => {
    async function darAcceso() {
      await fireEvent.click(await boton('Dar acceso a Eva'))
      await escribir('Contraseña nueva', 'ocho-letras')
      await fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    }
    const sinLista = () =>
      supabase.rpc.mockImplementation(async (funcion: string) =>
        funcion === 'mi_perfil' ? respuesta({ ...PERFIL, admin: true }) : fallo('TypeError: Failed to fetch', 0),
      )

    test('dar acceso a quien han bloqueado entretanto desde otro dispositivo', async () => {
      render(App)
      await boton('Dar acceso a Eva')
      listaNueva((p) => (p.id === '4' ? { con_acceso: true, activa: false } : {}))
      await darAcceso()
      expect(
        await screen.findByText('Cuenta creada, pero Eva sigue con el bloqueo y no puede entrar. Pulsa «Desbloquear».'),
      ).toBeInTheDocument()
      expect(filaDe('Eva')).toHaveTextContent('Bloqueada')
      expect(screen.queryByText(/ya puede entrar/)).not.toBeInTheDocument()
    })

    test('dar acceso a quien ya han desbloqueado', async () => {
      listaNueva((p) => (p.id === '4' ? { activa: false } : {}))
      render(App)
      await boton('Dar acceso a Eva')
      listaNueva((p) => (p.id === '4' ? { con_acceso: true } : {}))
      await darAcceso()
      expect(await screen.findByText('Eva ya puede entrar.')).toBeInTheDocument()
    })

    test('desbloquear a quien ya no tiene cuenta', async () => {
      render(App)
      const desbloquear = await boton('Desbloquear a Dani')
      listaNueva((p) => (p.id === '3' ? { activa: true, con_acceso: false } : {}))
      await fireEvent.click(desbloquear)
      expect(
        await screen.findByText('Bloqueo quitado, pero Dani no tiene cuenta y no puede entrar. Pulsa «Dar acceso».'),
      ).toBeInTheDocument()
    })

    test('si la lista no llega, solo se dice lo que se ha hecho', async () => {
      render(App)
      await boton('Dar acceso a Eva')
      sinLista()
      await darAcceso()
      expect(await screen.findByText('Cuenta creada.')).toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent('No hay conexión.')
      await fireEvent.click(await boton('Desbloquear a Dani'))
      expect(await screen.findByText('Bloqueo quitado.')).toBeInTheDocument()
      expect(screen.queryByText(/puede (volver a )?entrar\./)).not.toBeInTheDocument()
    })
  })

  test('desbloquear', async () => {
    render(App)
    const desbloquear = await boton('Desbloquear a Dani')
    listaNueva((p) => (p.id === '3' ? { activa: true } : {}))
    await fireEvent.click(desbloquear)
    expect(await screen.findByText('Dani puede volver a entrar.')).toBeInTheDocument()
    expect(enviado()).toEqual([['admin-usuarios', { tipo: 'desbloquear', id: '3' }]])
  })

  test.each([
    ['Cambiar contraseña de Beñat', 'contrasena', '2'],
    ['Dar acceso a Eva', 'dar_acceso', '4'],
  ])('«%s» pide la contraseña y la envía', async (nombre, tipo, id) => {
    render(App)
    await fireEvent.click(await boton(nombre))
    await escribir('Contraseña nueva', 'ocho-letras')
    await fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await vi.waitFor(() => expect(screen.queryByLabelText('Contraseña nueva')).not.toBeInTheDocument())
    expect(enviado()).toEqual([['admin-usuarios', { tipo, id, contrasena: 'ocho-letras' }]])
  })

  test('editar usa la función de la base de datos y, si soy yo, actualiza mi cuadro', async () => {
    render(App)
    await fireEvent.click(await boton('Editar a Ana'))
    const formulario = within(filaDe('Ana'))
    expect(formulario.getByLabelText('Nombre')).toHaveValue('Ana')
    await escribir('Nombre', 'Anita')
    supabase.rpc.mockClear()
    await fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Cambios guardados.')).toBeInTheDocument()
    expect(supabase.rpc).toHaveBeenCalledWith('admin_editar_persona', {
      p_id: '1', p_nombre: 'Anita', p_inicial: 'A', p_color: '#ff5a38',
    })
    expect(supabase.rpc).toHaveBeenCalledWith('mi_perfil', undefined)
    expect(supabase.functions.invoke).not.toHaveBeenCalled()
  })

  test('cancelar cierra sin enviar y devuelve el foco', async () => {
    render(App)
    const abrir = await boton('Editar a Beñat')
    await fireEvent.click(abrir)
    await fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument()
    await vi.waitFor(() => expect(abrir).toHaveFocus())
  })

  test.each([
    ['la función rechaza la sesión', rechazo(401, { code: 'INVALID_JWT' })],
    ['se ha perdido el acceso', rechazo(403, { error: 'SIN_ACCESO' })],
  ])('si %s, vuelve a Entrar con el aviso', async (_, resultado) => {
    supabase.functions.invoke.mockResolvedValue(resultado)
    render(App)
    await fireEvent.click(await boton('Bloquear a Beñat'))
    expect(await screen.findByText('Tu sesión se ha cerrado. Vuelve a entrar.')).toBeInTheDocument()
  })
})
