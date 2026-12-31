import { fireEvent, render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { textoDeCopia, type Copia } from '../../src/lib/copia'
import { ir } from '../../src/lib/ruta.svelte'
import { salir, sesion } from '../../src/lib/sesion.svelte'
import { conSesion, fallo, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

const AVISO =
  'El archivo contiene los registros de todo el mundo y lo que ha votado cada uno. Si lo abres, te estropeas la sorpresa.'
const PERSONA = { id: '1', usuario: 'ana', nombre: 'Ana', inicial: 'A', color: '#ff5a38', activa: true, admin: true }
const COPIA: Copia = {
  version: 1,
  // En Madrid ya es día 15.
  creada_en: '2027-06-14T22:30:00+00:00',
  huella: 'abc',
  tablas: { persona: [PERSONA, { ...PERSONA, id: '2', nombre: '$copia$); "ñ" 🎾' }], voto: [] },
}

/** Los archivos que el navegador ha guardado. */
let guardados: { nombre: string; contenido: Blob }[]
let contestar: () => Promise<unknown>
const crear = vi.fn<(b: Blob) => string>()
const revocar = vi.fn()

beforeEach(() => {
  reiniciar()
  conSesion()
  guardados = []
  contestar = async () => respuesta(COPIA)
  supabase.rpc.mockImplementation(async (funcion: string) => {
    if (funcion === 'mi_perfil') return respuesta({ ...PERFIL, admin: true })
    if (funcion === 'admin_copia') return contestar()
    return respuesta(funcion === 'admin_personas' ? [{ ...PERSONA, con_acceso: true }] : null)
  })
  // jsdom no guarda archivos.
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: crear, revokeObjectURL: revocar }))
  crear.mockReset().mockReturnValue('blob:copia')
  revocar.mockReset()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.href).toBe('blob:copia')
    guardados.push({ nombre: this.download, contenido: crear.mock.lastCall![0] })
  })
  sesion.perfil = null
  sesion.aviso = null
  localStorage.clear()
  ir('#/administracion')
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const boton = () => screen.findByRole('button', { name: 'Descargar copia de seguridad' })

describe('descargar la copia', () => {
  test('avisa antes de pulsar, también a quien no ve la pantalla', async () => {
    render(App)
    expect(await boton()).toHaveAccessibleDescription(AVISO)
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    expect(supabase.rpc).not.toHaveBeenCalledWith('admin_copia', undefined)
  })

  test('guarda un archivo con todo y con la fecha del servidor en Madrid', async () => {
    render(App)
    await fireEvent.click(await boton())
    expect(await screen.findByText(/cuadripuntos-2027-06-15\.json/)).toBeInTheDocument()
    expect(guardados.map((g) => g.nombre)).toEqual(['cuadripuntos-2027-06-15.json'])
    expect(JSON.parse(await guardados[0].contenido.text())).toEqual(COPIA)
  })

  test('no enseña ni deja guardado en el navegador nada de lo que trae', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    render(App)
    await fireEvent.click(await boton())
    await screen.findByText(/cuadripuntos-2027-06-15\.json/)
    expect(document.body.innerHTML).not.toContain('🎾')
    expect(document.querySelector('a[download]')).toBeNull()
    expect(localStorage).toHaveLength(0)
    expect(sessionStorage).toHaveLength(0)
    vi.advanceTimersByTime(60_000)
    expect(revocar).toHaveBeenCalledWith('blob:copia')
  })

  test('mientras la prepara lo dice, y otro toque no pide otra', async () => {
    let soltar!: () => void
    const espera = new Promise<void>((resolver) => (soltar = resolver))
    contestar = async () => {
      await espera
      return respuesta(COPIA)
    }
    render(App)
    await fireEvent.click(await boton())
    const ocupado = screen.getByRole('button', { name: 'Preparando la copia…' })
    expect(ocupado).toHaveAttribute('aria-disabled', 'true')
    await fireEvent.click(ocupado)
    soltar()
    expect(await boton()).toHaveAttribute('aria-disabled', 'false')
    expect(guardados).toHaveLength(1)
  })

  test.each<[string, () => Promise<unknown>, string]>([
    ['no hay conexión', async () => fallo('TypeError: Failed to fetch', 0), 'No hay conexión.'],
    ['el servidor falla', async () => fallo('canceling statement due to statement timeout', 500), 'Algo ha fallado.'],
    ['la respuesta llega cortada', () => Promise.reject(new SyntaxError('Unexpected end of JSON input')), 'Algo ha fallado.'],
    ['llega vacía', async () => respuesta(null), 'Algo ha fallado.'],
    ['no trae tablas', async () => respuesta({ ...COPIA, tablas: undefined }), 'Algo ha fallado.'],
    ['no trae personas', async () => respuesta({ ...COPIA, tablas: { persona: [], voto: [] } }), 'Algo ha fallado.'],
    ['una tabla no es una lista', async () => respuesta({ ...COPIA, tablas: { ...COPIA.tablas, voto: null } }), 'Algo ha fallado.'],
    ['no trae fecha', async () => respuesta({ ...COPIA, creada_en: undefined }), 'Algo ha fallado.'],
  ])('si %s lo dice, no guarda nada y se puede repetir', async (_, respuestaMala, texto) => {
    contestar = respuestaMala
    render(App)
    await fireEvent.click(await boton())
    const aviso = await screen.findByRole('alert')
    expect(aviso).toHaveTextContent('No se ha guardado ninguna copia.')
    expect(aviso).toHaveTextContent(texto)
    expect(guardados).toEqual([])
    expect(crear).not.toHaveBeenCalled()

    contestar = async () => respuesta(COPIA)
    await fireEvent.click(await boton())
    await screen.findByText(/cuadripuntos-2027-06-15\.json/)
    expect(guardados).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('si se sale mientras se prepara, no se guarda nada', async () => {
    let soltar!: () => void
    const espera = new Promise<void>((resolver) => (soltar = resolver))
    contestar = async () => {
      await espera
      return respuesta(COPIA)
    }
    render(App)
    await fireEvent.click(await boton())
    await salir()
    soltar()
    await new Promise((seguir) => setTimeout(seguir, 20))
    expect(guardados).toEqual([])
  })
})

test('el texto del archivo se puede pegar entre $copia$ y partir por cualquier línea', () => {
  const texto = textoDeCopia(COPIA)
  expect(texto).not.toContain('$')
  expect(JSON.parse(texto)).toEqual(COPIA)
  // Una línea por fila: un salto de línea de más entre dos no cambia nada.
  expect(texto.split('\n').filter((linea) => linea.includes('usuario'))).toHaveLength(2)
  expect(JSON.parse(texto.replaceAll('\n', '\n\n'))).toEqual(COPIA)
})
