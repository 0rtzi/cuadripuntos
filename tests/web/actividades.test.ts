import { fireEvent, render, screen, within } from '@testing-library/svelte'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { ir } from '../../src/lib/ruta.svelte'
import { sesion } from '../../src/lib/sesion.svelte'
import { conSesion, fallo, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

const votacion = (extra = {}) => ({
  id: 'p1', tipo: 'alta', nombre: 'Ruta de monte', categoria: 'deporte', tipo_actividad: 'compartida',
  puntos: 8, puntos_antes: null, autor: 'Carla', creada_en: '2027-06-10T10:00:00+00:00',
  vence_en: '2027-06-17T10:00:00+00:00',
  han_votado: 4, activas: 8, mi_voto: null, es_mia: false, ...extra,
})
const actividad = (id: string, nombre: string, categoria: string, extra = {}) => ({
  id, nombre, categoria, tipo: 'compartida', puntos: 5, puntos_proximo_anio: 5, retirada_desde: null,
  aprobada_el: '2027-01-10', ...extra,
})
const cerrada = (extra = {}) => ({
  nombre: 'Ruta de monte', tipo: 'alta', aprobada: true, si: 6, no: 2, cerrada_el: '2027-06-14T10:00:00+00:00', ...extra,
})

/** Lo que contesta el servidor; cada prueba lo cambia. */
let abiertas: ReturnType<typeof votacion>[]
let catalogo: ReturnType<typeof actividad>[]
let ultimas: ReturnType<typeof cerrada>[]
let acciones: Record<string, (args: any) => unknown>

beforeEach(() => {
  reiniciar()
  conSesion()
  abiertas = [votacion()]
  catalogo = [actividad('a1', 'Tenis', 'deporte'), actividad('a2', 'Cena', 'comida', { tipo: 'individual' })]
  ultimas = []
  acciones = {}
  supabase.rpc.mockImplementation(async (funcion: string, args: any) => {
    if (acciones[funcion]) return acciones[funcion](args)
    const datos: Record<string, unknown> = {
      mi_perfil: PERFIL,
      estado_temporada: { hoy: '2027-06-14', anio: 2027 },
      votaciones_abiertas: abiertas,
      catalogo,
      ultimas_votaciones: ultimas,
    }
    return respuesta(datos[funcion] ?? null)
  })
  sesion.perfil = null
  sesion.aviso = null
  ir('#/actividades')
})

const boton = (nombre: string) => screen.findByRole('button', { name: nombre })
const tarjeta = async () => within(await screen.findByRole('article', { name: '¿Añadimos Ruta de monte?' }))
const llamadas = (funcion: string) => supabase.rpc.mock.calls.filter(([f]) => f === funcion).map(([, args]) => args)

describe('votaciones abiertas', () => {
  test('dice qué se propone, cuántas personas han votado y cuánto queda, nunca cómo va', async () => {
    render(App)
    const t = await tarjeta()
    expect(t.getByText(/Han votado 4 de 8\. Quedan 3 días\./)).toHaveTextContent(
      'Deporte, compartida, 8 puntos. La propone Carla.',
    )
    expect(t.queryByText(/última persona/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retirar propuesta' })).not.toBeInTheDocument()
  })

  test.each([
    ['2027-06-16T10:00:00Z', 'Quedan 2 días.'],
    ['2027-06-15T10:00:00Z', 'Se cierra mañana.'],
    // Las 00:30 del día 15 en Madrid.
    ['2027-06-14T22:30:00Z', 'Se cierra mañana.'],
    ['2027-06-14T20:00:00Z', 'Queda menos de un día.'],
  ])('el plazo que acaba en %s: «%s»', async (vence_en, texto) => {
    abiertas = [votacion({ vence_en })]
    render(App)
    expect((await tarjeta()).getByText(new RegExp(texto.replaceAll('.', '\\.')))).toBeInTheDocument()
  })

  test('un cambio y una retirada se preguntan con sus palabras', async () => {
    abiertas = [
      votacion({ id: 'c', tipo: 'cambio', nombre: 'Tenis', puntos: 8, puntos_antes: 5 }),
      votacion({ id: 'r', tipo: 'retirada', nombre: 'Cena', puntos: null, puntos_antes: 3, es_mia: true }),
    ]
    render(App)
    expect(await screen.findByRole('article', { name: '¿Cambiamos Tenis a 8 puntos?' })).toHaveTextContent(
      'Pasaría de 5 a 8 puntos. Se aplicaría desde el 1 de enero siguiente al cierre de la votación.',
    )
    expect(screen.getByRole('article', { name: '¿Retiramos Cena?' })).toHaveTextContent('La propones tú.')
  })

  test('votar muestra la respuesta con «Deshacer», y al deshacer vuelven los botones', async () => {
    render(App)
    const t = await tarjeta()
    await fireEvent.click(t.getByRole('button', { name: 'Sí' }))
    expect(t.getByRole('status')).toHaveTextContent('✓ Sí')
    expect(t.queryByRole('button', { name: 'No' })).not.toBeInTheDocument()
    expect(t.getByRole('button', { name: 'Deshacer' })).toHaveAccessibleDescription('¿Añadimos Ruta de monte?')
    await vi.waitFor(() => expect(t.getByRole('button', { name: 'Deshacer' })).toHaveFocus())
    await vi.waitFor(() => expect(t.getByRole('button', { name: 'Deshacer' })).toHaveAttribute('aria-disabled', 'false'))

    await fireEvent.click(t.getByRole('button', { name: 'Deshacer' }))
    await vi.waitFor(() => expect(t.getByRole('button', { name: 'Sí' })).toHaveFocus())
    expect(t.getByRole('status')).toHaveTextContent('Respuesta quitada')
    expect(llamadas('votar')).toEqual([
      { p_propuesta: 'p1', p_si: true },
      { p_propuesta: 'p1', p_si: null },
    ])
  })

  test('un voto de antes aparece como respondido y se puede deshacer', async () => {
    abiertas = [votacion({ mi_voto: false, es_mia: true })]
    render(App)
    const t = await tarjeta()
    expect(t.getByRole('status')).toHaveTextContent('✗ No')
    expect(t.getByRole('button', { name: 'Deshacer' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retirar propuesta' })).toBeInTheDocument()
  })

  test('mientras se envía, un segundo toque no hace nada', async () => {
    let contestar = (_: unknown) => {}
    acciones.votar = () => new Promise((resolver) => (contestar = resolver))
    render(App)
    const t = await tarjeta()
    await fireEvent.click(t.getByRole('button', { name: 'Sí' }))
    await fireEvent.click(t.getByRole('button', { name: 'Deshacer' }))
    expect(llamadas('votar')).toHaveLength(1)
    contestar(respuesta(null))
  })

  test('dos respuestas a la vez: cada una se queda como se dio y el cierre no se pierde', async () => {
    abiertas = [votacion({ han_votado: 7 }), votacion({ id: 'p2', nombre: 'Mus' })]
    let cerrarRuta = (_: unknown) => {}
    acciones.votar = ({ p_propuesta }) => {
      if (p_propuesta === 'p1') return new Promise((resolver) => (cerrarRuta = resolver))
      abiertas = [votacion({ han_votado: 7 }), votacion({ id: 'p2', nombre: 'Mus', mi_voto: false })]
      return respuesta(null)
    }
    render(App)
    const ruta = await tarjeta()
    const mus = within(screen.getByRole('article', { name: '¿Añadimos Mus?' }))
    await fireEvent.click(ruta.getByRole('button', { name: 'Sí' }))
    await fireEvent.click(mus.getByRole('button', { name: 'No' }))
    await vi.waitFor(() => expect(mus.getByRole('button', { name: 'Deshacer' })).toHaveAttribute('aria-disabled', 'false'))
    expect(ruta.getByRole('status')).toHaveTextContent('✓ Sí')

    abiertas = [votacion({ id: 'p2', nombre: 'Mus', mi_voto: false })]
    ultimas = [cerrada()]
    cerrarRuta(respuesta(null))
    expect(await screen.findByText(/«Ruta de monte»: aprobada/)).toBeInTheDocument()
    expect(mus.getByRole('status')).toHaveTextContent('✗ No')
  })

  test('si falla el envío, vuelven los botones con el error', async () => {
    acciones.votar = () => fallo('TypeError: Failed to fetch', 0)
    render(App)
    const t = await tarjeta()
    await fireEvent.click(t.getByRole('button', { name: 'No' }))
    expect(await t.findByRole('alert')).toHaveTextContent('No hay conexión.')
    expect(t.getByRole('button', { name: 'Sí' })).toBeInTheDocument()
    await vi.waitFor(() => expect(t.getByRole('button', { name: 'No' })).toHaveFocus())
    expect(t.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument()
  })

  test('avisa a la última persona en votar y, al responder, dice cómo ha quedado', async () => {
    abiertas = [votacion({ han_votado: 7 })]
    acciones.votar = () => {
      abiertas = []
      ultimas = [cerrada()]
      return respuesta(null)
    }
    render(App)
    const t = await tarjeta()
    expect(t.getByText(/Eres la última persona en votar: al responder se cierra/)).toBeInTheDocument()
    await fireEvent.click(t.getByRole('button', { name: 'Sí' }))
    const aviso = await screen.findByText(/«Ruta de monte»: aprobada, 6 sí y 2 no\./)
    expect(aviso).toHaveTextContent('Se ha cerrado la votación.')
    await vi.waitFor(() => expect(aviso).toHaveFocus())
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
  })

  test('si es el último voto y no se puede volver a cargar, el voto consta y el fallo se dice', async () => {
    abiertas = [votacion({ han_votado: 7 })]
    acciones.votar = () => {
      acciones.votaciones_abiertas = () => fallo('TypeError: Failed to fetch', 0)
      return respuesta(null)
    }
    render(App)
    const t = await tarjeta()
    await fireEvent.click(t.getByRole('button', { name: 'Sí' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión.')
    expect(t.getByRole('status')).toHaveTextContent('✓ Sí')
    expect(screen.queryByText(/Se ha cerrado la votación/)).not.toBeInTheDocument()

    delete acciones.votaciones_abiertas
    abiertas = []
    ultimas = [cerrada()]
    await fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await vi.waitFor(() => expect(screen.queryByRole('article')).not.toBeInTheDocument())
    expect(screen.getByRole('list', { name: 'Últimas votaciones' })).toHaveTextContent('✓ Aprobada: 6 sí, 2 no.')
  })

  test('si ya estaba cerrada, lo explica y vuelve a cargar', async () => {
    acciones.votar = () => {
      abiertas = []
      ultimas = [cerrada({ aprobada: false, si: 2, no: 5 })]
      return fallo('VOTACION_CERRADA')
    }
    render(App)
    await fireEvent.click((await tarjeta()).getByRole('button', { name: 'Sí' }))
    expect(await screen.findByText(/«Ruta de monte»: rechazada, 2 sí y 5 no\./)).toHaveTextContent(
      'La votación se cerró mientras tanto.',
    )
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
  })

  test('si quien la propuso la ha retirado, lo explica', async () => {
    acciones.votar = () => {
      abiertas = []
      return fallo('NO_EXISTE')
    }
    // De otra vez que se propuso: no es el resultado de esta.
    ultimas = [cerrada({ aprobada: false, si: 1, no: 5 })]
    render(App)
    await fireEvent.click((await tarjeta()).getByRole('button', { name: 'Sí' }))
    expect(await screen.findByText('Quien la propuso ha retirado «Ruta de monte».')).toBeInTheDocument()
  })

  test('si la retiró la misma persona desde otro sitio, se le habla de tú', async () => {
    abiertas = [votacion({ es_mia: true })]
    acciones.votar = () => {
      abiertas = []
      return fallo('NO_EXISTE')
    }
    render(App)
    await fireEvent.click((await tarjeta()).getByRole('button', { name: 'Sí' }))
    expect(await screen.findByText('Ya habías retirado «Ruta de monte».')).toBeInTheDocument()
  })

  describe('retirar la propuesta, en dos pasos', () => {
    beforeEach(() => {
      abiertas = [votacion({ mi_voto: true, es_mia: true })]
      acciones.retirar_propuesta = () => {
        abiertas = []
        return respuesta(null)
      }
    })

    const abrir = async () => {
      const opener = await boton('Retirar propuesta')
      await fireEvent.click(opener)
      return { opener, paso: screen.getByRole('form', { name: 'Retirar la propuesta de Ruta de monte' }) }
    }
    const confirmar = (paso: HTMLElement) => within(paso).getByRole('button', { name: /Sí, retirarla|Enviando/ })

    test('el primer toque solo abre el paso, con el foco dentro', async () => {
      render(App)
      const { opener, paso } = await abrir()
      expect(llamadas('retirar_propuesta')).toEqual([])
      expect(opener).toHaveAttribute('aria-expanded', 'true')
      expect(paso.contains(document.activeElement)).toBe(true)
      await fireEvent.click(opener)
      expect(llamadas('retirar_propuesta')).toEqual([])
    })

    // Lo que puede moverse o cambiar está debajo: así nada de esto acaba donde estaban los botones de responder.
    test('abre y confirma por encima de la pregunta y sus respuestas', async () => {
      render(App)
      const { opener, paso } = await abrir()
      const pregunta = screen.getByRole('article')
      expect(opener.compareDocumentPosition(paso)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      expect(paso.compareDocumentPosition(pregunta)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    })

    test.each([
      [{ han_votado: 5 }, 'Se perderán los 5 votos.'],
      [{ han_votado: 1, mi_voto: null }, 'Se perderá el voto que lleva.'],
      [{ han_votado: 1 }, 'Solo has votado tú: se perderá tu voto.'],
      [{ han_votado: 0, mi_voto: null }, 'Todavía no hay votos.'],
    ])('dice lo que se pierde: %o', async (extra, texto) => {
      abiertas = [votacion({ mi_voto: true, es_mia: true, ...extra })]
      render(App)
      expect((await abrir()).paso).toHaveTextContent(texto)
    })

    test('confirmar retira una sola vez, aunque se toque dos veces', async () => {
      let contestar = (_: unknown) => {}
      acciones.retirar_propuesta = () => new Promise((resolver) => (contestar = resolver))
      render(App)
      const { paso } = await abrir()
      await fireEvent.click(confirmar(paso))
      await fireEvent.click(confirmar(paso))
      expect(llamadas('retirar_propuesta')).toEqual([{ p_propuesta: 'p1' }])
      abiertas = []
      contestar(respuesta(null))
      expect(await screen.findByText('Propuesta retirada.')).toHaveFocus()
      expect(screen.getByText('No hay votaciones abiertas.')).toBeInTheDocument()
    })

    test.each(['Cancelar', 'Escape'])('%s lo cierra sin cambiar nada y devuelve el foco', async (como) => {
      render(App)
      const { opener, paso } = await abrir()
      if (como === 'Escape') await fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
      else await fireEvent.click(within(paso).getByRole('button', { name: 'Cancelar' }))
      await vi.waitFor(() => expect(opener).toHaveFocus())
      expect(screen.queryByRole('form')).not.toBeInTheDocument()
      expect(opener).toHaveAttribute('aria-expanded', 'false')
      expect(llamadas('retirar_propuesta')).toEqual([])
    })

    test('si falla, el paso sigue abierto y la tarjeta dice por qué', async () => {
      acciones.retirar_propuesta = () => fallo('TypeError: Failed to fetch', 0)
      render(App)
      const { paso } = await abrir()
      await fireEvent.click(confirmar(paso))
      expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión.')
      expect(paso.closest('li')).toContainElement(screen.getByRole('alert'))
      expect(confirmar(paso)).toHaveAttribute('aria-disabled', 'false')
    })

    test('si falla mientras desaparece otra tarjeta, el error también se ve', async () => {
      abiertas = [votacion({ id: 'p2', nombre: 'Mus', han_votado: 7 }), votacion({ mi_voto: true, es_mia: true })]
      let contestar = (_: unknown) => {}
      acciones.retirar_propuesta = () => new Promise((resolver) => (contestar = resolver))
      acciones.votar = () => {
        abiertas = [abiertas[1]]
        return respuesta(null)
      }
      render(App)
      const { paso } = await abrir()
      await fireEvent.click(confirmar(paso))
      expect(within(paso).getByRole('button', { name: 'Cancelar' })).toHaveAttribute('aria-disabled', 'true')
      const mus = within(screen.getByRole('article', { name: '¿Añadimos Mus?' }))
      await fireEvent.click(mus.getByRole('button', { name: 'Sí' }))
      await vi.waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument())
      contestar(fallo('TypeError: Failed to fetch', 0))
      expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión.')
      expect(screen.getByRole('article').closest('li')).toContainElement(screen.getByRole('alert'))
    })

    test('si otra votación se cierra, el paso abierto no se queda bajo el dedo', async () => {
      abiertas = [votacion({ id: 'p2', nombre: 'Mus', han_votado: 7 }), votacion({ mi_voto: true, es_mia: true })]
      acciones.votar = () => {
        abiertas = [abiertas[1]]
        return respuesta(null)
      }
      render(App)
      await abrir()
      const mus = within(screen.getByRole('article', { name: '¿Añadimos Mus?' }))
      await fireEvent.click(mus.getByRole('button', { name: 'Sí' }))
      await vi.waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument())
      expect(llamadas('retirar_propuesta')).toEqual([])
    })
  })

  // Si el aviso de arriba se quitara al responder, todo lo de abajo subiría bajo el dedo.
  test('responder no quita el aviso de arriba', async () => {
    abiertas = [votacion({ han_votado: 7 }), votacion({ id: 'p2', nombre: 'Mus' })]
    acciones.votar = ({ p_propuesta, p_si }) => {
      abiertas = [votacion({ id: 'p2', nombre: 'Mus', mi_voto: p_propuesta === 'p2' ? p_si : null })]
      ultimas = [cerrada()]
      return respuesta(null)
    }
    render(App)
    await fireEvent.click((await tarjeta()).getByRole('button', { name: 'Sí' }))
    const aviso = await screen.findByText(/«Ruta de monte»: aprobada/)
    await fireEvent.click(screen.getByRole('button', { name: 'No' }))
    expect(aviso).toBeInTheDocument()
  })
})

describe('catálogo', () => {
  const ficha = async (nombre: string) => within(await screen.findByRole('listitem', { name: nombre }))

  test('por categorías, con «Registrar» hacia la actividad', async () => {
    render(App)
    const tenis = await ficha('Tenis')
    expect(tenis.getByText('Compartida · 5 puntos')).toBeInTheDocument()
    expect(tenis.getByRole('link', { name: 'Registrar Tenis' })).toHaveAttribute('href', '#/registrar?actividad=a1')
    const seccion = within(screen.getByRole('region', { name: 'Catálogo' }))
    const categorias = seccion.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(categorias).toEqual(['Deporte', 'Comida'])
  })

  test('oculta las retiradas y dice con palabras lo que cambia en enero', async () => {
    catalogo = [
      actividad('a1', 'Tenis', 'deporte', { puntos_proximo_anio: 8 }),
      actividad('a2', 'Padel', 'deporte', { retirada_desde: 2028, puntos: 1 }),
      actividad('a3', 'Mus', 'planes', { retirada_desde: 2027 }),
    ]
    render(App)
    expect((await ficha('Tenis')).getByText('Desde enero de 2028 valdrá 8.')).toBeInTheDocument()
    const padel = await ficha('Padel')
    expect(padel.getByText('Compartida · 1 punto')).toBeInTheDocument()
    expect(padel.getByText('Se retira en enero de 2028.')).toBeInTheDocument()
    expect(padel.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText('Mus')).not.toBeInTheDocument()
  })

  test('vacío y con votaciones abiertas, manda a votarlas', async () => {
    catalogo = []
    abiertas = [votacion()]
    render(App)
    expect(
      await screen.findByText('Aún no hay actividades aprobadas. Vota las que están abiertas o propón otra.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Propón la primera/)).not.toBeInTheDocument()
  })

  test('vacío', async () => {
    catalogo = []
    abiertas = []
    render(App)
    expect(await screen.findByText('Aún no hay actividades. Propón la primera')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Proponer actividad' })).toHaveAttribute('href', '#/proponer')
  })

  test('«Cambiar puntos» avisa de enero y abre una propuesta', async () => {
    render(App)
    await fireEvent.click(await boton('Cambiar puntos de Tenis'))
    const formulario = within(screen.getByRole('form', { name: 'Cambiar los puntos de Tenis' }))
    expect(formulario.getByText(/desde el 1 de enero siguiente al cierre de la votación/)).toBeInTheDocument()
    await fireEvent.click(formulario.getByRole('radio', { name: '8' }))
    await fireEvent.click(formulario.getByRole('button', { name: 'Proponer cambio' }))
    expect(await screen.findByText(/Propuesta abierta/)).toBeInTheDocument()
    expect(llamadas('proponer_cambio')).toEqual([{ p_actividad: 'a1', p_puntos: 8 }])
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })

  test('«Retirar» avisa de enero y abre una propuesta; si falla, lo dice en el formulario', async () => {
    acciones.proponer_retirada = () => fallo('YA_HAY_PROPUESTA')
    render(App)
    await fireEvent.click(await boton('Retirar Tenis'))
    const formulario = within(screen.getByRole('form', { name: 'Retirar Tenis' }))
    expect(formulario.getByText(/desde el 1 de enero siguiente al cierre de la votación/)).toBeInTheDocument()
    await fireEvent.click(formulario.getByRole('button', { name: 'Proponer retirada' }))
    expect(await formulario.findByRole('alert')).toHaveTextContent('Ya hay una votación abierta')
    expect(llamadas('proponer_retirada')).toEqual([{ p_actividad: 'a1' }])
  })

  test.each([
    ['YA_HAY_PROPUESTA', 'Ya hay una votación abierta'],
    ['NO_DISPONIBLE', 'está retirada o se va a retirar'],
  ])('tras %s enseña lo que hay ahora, sin perder la explicación', async (codigo, texto) => {
    abiertas = []
    acciones.proponer_retirada = () => {
      if (codigo === 'NO_DISPONIBLE') catalogo = [actividad('a1', 'Tenis', 'deporte', { retirada_desde: 2028 })]
      else abiertas = [votacion({ tipo: 'retirada', nombre: 'Tenis', puntos: null })]
      return fallo(codigo)
    }
    render(App)
    await fireEvent.click(await boton('Retirar Tenis'))
    await fireEvent.click(screen.getByRole('button', { name: 'Proponer retirada' }))
    expect(
      await screen.findByText(codigo === 'NO_DISPONIBLE' ? 'Se retira en enero de 2028.' : '¿Retiramos Tenis?'),
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(texto)
  })

  test('si la actividad ya no está en el catálogo, lo dice arriba', async () => {
    acciones.proponer_retirada = () => {
      catalogo = []
      return fallo('NO_DISPONIBLE')
    }
    render(App)
    await fireEvent.click(await boton('Retirar Tenis'))
    await fireEvent.click(screen.getByRole('button', { name: 'Proponer retirada' }))
    const aviso = await screen.findByText(/^Tenis\. Esa actividad está retirada/)
    expect(aviso).toHaveFocus()
  })
})

test('las últimas votaciones dicen el resultado con palabras', async () => {
  ultimas = [cerrada(), cerrada({ nombre: 'Cena', tipo: 'retirada', aprobada: false, si: 1, no: 4 })]
  render(App)
  const lista = await screen.findByRole('list', { name: 'Últimas votaciones' })
  const [primera, segunda] = within(lista).getAllByRole('listitem')
  expect(primera).toHaveTextContent('Ruta de monte')
  expect(primera).toHaveTextContent('Actividad nueva. ✓ Aprobada: 6 sí, 2 no.')
  expect(segunda).toHaveTextContent('Retirada. ✗ Rechazada: 1 sí, 4 no.')
})

test('si no carga, lo explica y deja reintentar', async () => {
  let veces = 0
  acciones.catalogo = () => (veces++ === 0 ? fallo('TypeError: Failed to fetch', 0) : respuesta(catalogo))
  render(App)
  expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión.')
  await fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
  expect(await boton('Retirar Tenis')).toBeInTheDocument()
})
