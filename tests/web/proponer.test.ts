import { fireEvent, render, screen } from '@testing-library/svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../../src/App.svelte'
import { ir, ruta } from '../../src/lib/ruta.svelte'
import { sesion } from '../../src/lib/sesion.svelte'
import { conSesion, fallo, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

let alProponer: () => unknown

beforeEach(() => {
  reiniciar()
  conSesion()
  alProponer = () => respuesta('p1')
  supabase.rpc.mockImplementation(async (funcion: string) => {
    if (funcion === 'mi_perfil') return respuesta(PERFIL)
    if (funcion === 'proponer_alta') return alProponer()
    if (funcion === 'estado_temporada') return respuesta({ hoy: '2027-06-14', anio: 2027 })
    return respuesta([])
  })
  sesion.perfil = null
  sesion.aviso = null
  ir('#/proponer')
})

async function rellenar() {
  const nombre = await screen.findByLabelText('Nombre')
  await fireEvent.input(nombre, { target: { value: 'Pádel' } })
  await fireEvent.click(screen.getByRole('radio', { name: 'Deporte' }))
  await fireEvent.click(screen.getByRole('radio', { name: /^Compartida/ }))
  await fireEvent.click(screen.getByRole('radio', { name: '7' }))
}
const proponer = () => fireEvent.click(screen.getByRole('button', { name: 'Proponer' }))
const enviadas = () => supabase.rpc.mock.calls.filter(([f]) => f === 'proponer_alta').map(([, args]) => args)

test('limita el nombre, explica los tipos y ofrece del 1 al 10', async () => {
  render(App)
  expect(await screen.findByLabelText('Nombre')).toHaveAttribute('maxlength', '40')
  expect(screen.getByRole('radio', { name: /^Compartida/ })).toHaveAccessibleName(/confirma/)
  expect(screen.getByRole('radio', { name: /^Individual/ })).toHaveAccessibleName(/al momento/)
  expect(screen.getByText(/7 días, o hasta que votéis todos\./)).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Puntos' }).querySelectorAll('input[type=radio]')).toHaveLength(10)
})

test('sin completar no envía nada', async () => {
  render(App)
  await screen.findByLabelText('Nombre')
  await proponer()
  expect(enviadas()).toEqual([])
})

test('propone y vuelve a Actividades diciendo que se ha abierto', async () => {
  render(App)
  await rellenar()
  await proponer()
  expect(await screen.findByText(/Propuesta abierta/)).toHaveFocus()
  expect(ruta.actual).toBe('#/actividades')
  expect(location.hash).toBe('#/actividades')
  expect(enviadas()).toEqual([{ p_nombre: 'Pádel', p_categoria: 'deporte', p_tipo: 'compartida', p_puntos: 7 }])
})

test('con el nombre repetido lo explica y conserva lo escrito', async () => {
  alProponer = () => fallo('NOMBRE_REPETIDO')
  render(App)
  await rellenar()
  await proponer()
  expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe una actividad con ese nombre.')
  expect(screen.getByLabelText('Nombre')).toHaveValue('Pádel')
  expect(screen.getByRole('radio', { name: 'Deporte' })).toBeChecked()
  expect(screen.getByRole('radio', { name: /^Compartida/ })).toBeChecked()
  expect(screen.getByRole('radio', { name: '7' })).toBeChecked()
})

test('un doble toque propone una sola vez', async () => {
  let contestar = (_: unknown) => {}
  alProponer = () => new Promise((resolver) => (contestar = resolver))
  render(App)
  await rellenar()
  await proponer()
  await fireEvent.click(screen.getByRole('button', { name: 'Enviando…' }))
  expect(enviadas()).toHaveLength(1)
  contestar(respuesta('p1'))
})
