// Respuestas que llegan tarde: nada de una sesión cerrada puede deshacer el cierre ni tocar la siguiente.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { llamar } from '../../src/lib/api'
import { entrar, salir, sesion } from '../../src/lib/sesion.svelte'
import { fallo, reiniciar, respuesta, supabase, PERFIL } from './supabase-falso'

vi.mock('../../src/lib/supabase', () => import('./supabase-falso'))

beforeEach(() => {
  reiniciar()
  sesion.perfil = null
  sesion.aviso = null
})

/** La siguiente llamada se queda esperando hasta que la prueba la conteste. */
function retener() {
  let contestar!: (valor: unknown) => void
  supabase.rpc.mockReturnValueOnce(new Promise((resolver) => (contestar = resolver)))
  return (valor: unknown) => contestar(valor)
}

const enviada = (veces: number) => vi.waitFor(() => expect(supabase.rpc).toHaveBeenCalledTimes(veces))

describe('respuestas tardías', () => {
  test('mi_perfil no reabre una sesión que otra llamada ha dado por perdida', async () => {
    const contestar = retener()
    const entrando = entrar('ana', 'secreta')
    await enviada(1)
    supabase.rpc.mockResolvedValueOnce(fallo('SIN_ACCESO'))
    await expect(llamar('estado_temporada')).rejects.toThrow()
    contestar(respuesta(PERFIL))
    await entrando
    expect(sesion.perfil).toBeNull()
    expect(sesion.aviso).not.toBeNull()
  })

  test('mi_perfil no reabre una sesión de la que se ha salido', async () => {
    const contestar = retener()
    const entrando = entrar('ana', 'secreta')
    await enviada(1)
    await salir()
    contestar(respuesta(PERFIL))
    await entrando
    expect(sesion.perfil).toBeNull()
  })

  test('un 401 de antes de salir no dice que la sesión se ha cerrado', async () => {
    await entrar('ana', 'secreta')
    const contestar = retener()
    const vieja = expect(llamar('estado_temporada')).rejects.toMatchObject({ codigo: 'SIN_ACCESO' })
    await enviada(2)
    await salir()
    contestar(fallo('JWT expired', 401))
    await vieja
    expect(sesion.aviso).toBeNull()
  })

  test('un 401 de la sesión anterior no cierra la nueva', async () => {
    await entrar('ana', 'secreta')
    const contestar = retener()
    const vieja = expect(llamar('estado_temporada')).rejects.toMatchObject({ codigo: 'SIN_ACCESO' })
    await enviada(2)
    await salir()
    await entrar('ana', 'secreta')
    supabase.auth.signOut.mockClear()
    contestar(fallo('JWT expired', 401))
    await vieja
    expect(sesion.perfil).toEqual(PERFIL)
    expect(sesion.aviso).toBeNull()
    expect(supabase.auth.signOut).not.toHaveBeenCalled()
  })
})
