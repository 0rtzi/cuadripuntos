import { describe, expect, test, vi } from 'vitest'
import { DOMINIO_INTERNO } from '../../src/lib/correo'
import { manejar, type Accion, type Deps, type PersonaAdmin } from '../../supabase/functions/admin-usuarios/logica'

const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000001'
const BENAT = 'bbbbbbbb-0000-4000-8000-000000000002'
const NADIE = 'cccccccc-0000-4000-8000-000000000003'

const persona = (id: string, usuario: string, extra: Partial<PersonaAdmin> = {}): PersonaAdmin => ({
  id, usuario, activa: true, admin: false, con_acceso: true, ...extra,
})

/** Dobles que apuntan en orden todo lo que cambia algo. */
function dobles({ admin = true, personas = [persona(ADMIN, 'ana', { admin: true }), persona(BENAT, 'benat')] } = {}) {
  const pasos: unknown[][] = []
  const apuntar =
    <T>(nombre: string, devuelve: T) =>
    (...args: unknown[]) => {
      pasos.push([nombre, ...args])
      return Promise.resolve(devuelve)
    }
  const deps = {
    quienLlama: vi.fn(async () => ({ id: ADMIN, admin })),
    personas: vi.fn(async () => personas),
    crearCuenta: vi.fn(apuntar('crearCuenta', 'cuenta-nueva')),
    borrarCuenta: vi.fn(apuntar('borrarCuenta', undefined)),
    buscarCuenta: vi.fn(async (): Promise<string | null> => 'huerfana'),
    sinPersona: vi.fn(async (): Promise<boolean> => true),
    cambiarContrasena: vi.fn(apuntar('cambiarContrasena', undefined)),
    bloquearCuenta: vi.fn(apuntar('bloquearCuenta', undefined)),
    crearPersona: vi.fn(apuntar('crearPersona', undefined)),
    vincular: vi.fn(apuntar('vincular', undefined)),
    cuentaDe: vi.fn(async (): Promise<string | null> => 'cuenta-de-benat'),
    activar: vi.fn(apuntar<string | null>('activar', 'cuenta-de-benat')),
  } satisfies Deps
  return { deps, pasos }
}

const NORA: Accion = {
  tipo: 'crear', usuario: ' Nora ', nombre: 'Nora', inicial: 'N', color: '#123456', contrasena: 'ocho-letras',
}
const OK = { estado: 200, cuerpo: { ok: true } }
const error = (estado: number, codigo: string) => ({ estado, cuerpo: { error: codigo } })

test('el dominio interno es el mismo que usa la web', async () => {
  const { deps, pasos } = dobles()
  await manejar(NORA, deps)
  expect(pasos[0]).toEqual(['crearCuenta', `nora@${DOMINIO_INTERNO}`, 'ocho-letras'])
})

describe('quién puede', () => {
  test.each<Accion>([
    NORA,
    { tipo: 'dar_acceso', id: BENAT, contrasena: 'ocho-letras' },
    { tipo: 'contrasena', id: BENAT, contrasena: 'ocho-letras' },
    { tipo: 'bloquear', id: BENAT },
    { tipo: 'desbloquear', id: BENAT },
  ])('quien no es administrador recibe 403 y no se toca nada ($tipo)', async (accion) => {
    const { deps, pasos } = dobles({ admin: false })
    expect(await manejar(accion, deps)).toEqual(error(403, 'SOLO_ADMIN'))
    expect(pasos).toEqual([])
    expect(deps.personas).not.toHaveBeenCalled()
  })

  test('quien ha perdido el acceso recibe 403 SIN_ACCESO', async () => {
    const { deps, pasos } = dobles()
    deps.quienLlama.mockRejectedValue(new Error('SIN_ACCESO'))
    expect(await manejar({ tipo: 'bloquear', id: BENAT }, deps)).toEqual(error(403, 'SIN_ACCESO'))
    expect(pasos).toEqual([])
  })
})

describe('peticiones', () => {
  test.each([
    null,
    'bloquear',
    {},
    { tipo: 'borrar', id: BENAT },
    { tipo: 'constructor' },
    { tipo: 'bloquear' },
    { tipo: 'bloquear', id: 7 },
    { tipo: 'bloquear', id: 'no-es-un-id' },
    { tipo: 'contrasena', id: BENAT },
    { tipo: 'dar_acceso', id: BENAT, contrasena: 12345678 },
    { ...NORA, usuario: undefined },
    { ...NORA, nombre: 3 },
  ])('rechaza %o sin tocar nada', async (cuerpo) => {
    const { deps, pasos } = dobles()
    expect(await manejar(cuerpo as Accion, deps)).toEqual(error(400, 'ACCION_NO_VALIDA'))
    expect(pasos).toEqual([])
  })

  test.each([
    { usuario: 'con espacio' },
    { nombre: '  ' },
    { inicial: 'NO' },
    { color: 'verde' },
  ])('crear con %o no llega a abrir la cuenta', async (cambio) => {
    const { deps, pasos } = dobles()
    expect(await manejar({ ...NORA, ...cambio } as Accion, deps)).toEqual(error(400, 'DATOS_NO_VALIDOS'))
    expect(pasos).toEqual([])
  })

  test.each<Accion>([
    { ...NORA, contrasena: 'siete77' } as Accion,
    { tipo: 'dar_acceso', id: BENAT, contrasena: 'siete77' },
    { tipo: 'contrasena', id: BENAT, contrasena: 'siete77' },
  ])('contraseña de menos de 8 caracteres: CONTRASENA_CORTA ($tipo)', async (accion) => {
    const { deps, pasos } = dobles()
    expect(await manejar(accion, deps)).toEqual(error(400, 'CONTRASENA_CORTA'))
    expect(pasos).toEqual([])
  })
})

describe('crear', () => {
  test('abre la cuenta y crea a la persona con el usuario en minúsculas', async () => {
    const { deps, pasos } = dobles()
    expect(await manejar(NORA, deps)).toEqual(OK)
    expect(pasos[1]).toEqual([
      'crearPersona', 'cuenta-nueva', { usuario: 'nora', nombre: 'Nora', inicial: 'N', color: '#123456' },
    ])
    expect(pasos).toHaveLength(2)
  })

  test('si falla crear la persona, se borra la cuenta recién creada', async () => {
    const { deps } = dobles()
    deps.crearPersona.mockRejectedValue(new Error('COLOR_OCUPADO'))
    expect(await manejar(NORA, deps)).toEqual(error(400, 'COLOR_OCUPADO'))
    expect(deps.borrarCuenta).toHaveBeenCalledWith('cuenta-nueva')
  })

  test('si además falla el borrado, se informa del primer fallo', async () => {
    const { deps } = dobles()
    deps.crearPersona.mockRejectedValue(new Error('USUARIO_OCUPADO'))
    deps.borrarCuenta.mockRejectedValue(new Error('otra cosa'))
    expect(await manejar(NORA, deps)).toEqual(error(400, 'USUARIO_OCUPADO'))
  })

  test('un fallo desconocido no cuenta nada de dentro', async () => {
    const { deps } = dobles()
    deps.crearCuenta.mockRejectedValue(new Error('nora@cuadripuntos.invalid ocho-letras'))
    expect(await manejar(NORA, deps)).toEqual(error(500, 'DESCONOCIDO'))
    expect(deps.borrarCuenta).not.toHaveBeenCalled()
  })
})

describe('cuentas de quien ya existe', () => {
  const sinCuenta = { personas: [persona(BENAT, 'benat', { con_acceso: false })] }

  test('dar_acceso abre la cuenta y la vincula', async () => {
    const { deps, pasos } = dobles(sinCuenta)
    expect(await manejar({ tipo: 'dar_acceso', id: BENAT, contrasena: 'ocho-letras' }, deps)).toEqual(OK)
    expect(pasos).toEqual([
      ['crearCuenta', `benat@${DOMINIO_INTERNO}`, 'ocho-letras'],
      ['vincular', BENAT, 'cuenta-nueva'],
    ])
  })

  test('dar_acceso borra la cuenta si no se puede vincular', async () => {
    const { deps } = dobles(sinCuenta)
    deps.vincular.mockRejectedValue(new Error('YA_TIENE_ACCESO'))
    const resultado = await manejar({ tipo: 'dar_acceso', id: BENAT, contrasena: 'ocho-letras' }, deps)
    expect(resultado).toEqual(error(400, 'YA_TIENE_ACCESO'))
    expect(deps.borrarCuenta).toHaveBeenCalledWith('cuenta-nueva')
  })

  test('dar_acceso a quien ya lo tiene no abre otra cuenta', async () => {
    const { deps, pasos } = dobles()
    const resultado = await manejar({ tipo: 'dar_acceso', id: BENAT, contrasena: 'ocho-letras' }, deps)
    expect(resultado).toEqual(error(400, 'YA_TIENE_ACCESO'))
    expect(pasos).toEqual([])
  })

  test('contrasena la cambia sin escribir nada en la base de datos', async () => {
    const { deps, pasos } = dobles({ personas: [persona(BENAT, 'benat', { activa: false })] })
    expect(await manejar({ tipo: 'contrasena', id: BENAT, contrasena: 'ocho-letras' }, deps)).toEqual(OK)
    expect(deps.cuentaDe).toHaveBeenCalledWith(BENAT)
    expect(pasos).toEqual([['cambiarContrasena', 'cuenta-de-benat', 'ocho-letras']])
  })

  test('contrasena de quien no tiene cuenta: SIN_CUENTA', async () => {
    const { deps, pasos } = dobles(sinCuenta)
    const resultado = await manejar({ tipo: 'contrasena', id: BENAT, contrasena: 'ocho-letras' }, deps)
    expect(resultado).toEqual(error(400, 'SIN_CUENTA'))
    expect(pasos).toEqual([])
  })

  test.each<Accion['tipo']>(['bloquear', 'desbloquear', 'contrasena', 'dar_acceso'])(
    '%s a quien no existe: NO_EXISTE',
    async (tipo) => {
      const { deps, pasos } = dobles()
      const accion = { tipo, id: NADIE, contrasena: 'ocho-letras' } as Accion
      expect(await manejar(accion, deps)).toEqual(error(400, 'NO_EXISTE'))
      expect(pasos).toEqual([])
    },
  )
})

describe('bloquear y desbloquear', () => {
  test('bloquear desactiva primero en la base de datos y después en Auth', async () => {
    const { deps, pasos } = dobles()
    expect(await manejar({ tipo: 'bloquear', id: BENAT }, deps)).toEqual(OK)
    expect(pasos).toEqual([
      ['activar', BENAT, false],
      ['bloquearCuenta', 'cuenta-de-benat', true],
    ])
  })

  test.each([ADMIN, ADMIN.toUpperCase()])('el administrador no puede bloquearse: NO_A_TI (%s)', async (id) => {
    const { deps, pasos } = dobles()
    expect(await manejar({ tipo: 'bloquear', id }, deps)).toEqual(error(400, 'NO_A_TI'))
    expect(pasos).toEqual([])
  })

  test('desbloquear quita primero el veto de Auth: si falla, sigue bloqueada', async () => {
    const { deps, pasos } = dobles({ personas: [persona(BENAT, 'benat', { activa: false })] })
    expect(await manejar({ tipo: 'desbloquear', id: BENAT }, deps)).toEqual(OK)
    expect(pasos).toEqual([
      ['bloquearCuenta', 'cuenta-de-benat', false],
      ['activar', BENAT, true],
    ])

    pasos.length = 0
    deps.bloquearCuenta.mockRejectedValue(new Error('caído'))
    expect(await manejar({ tipo: 'desbloquear', id: BENAT }, deps)).toEqual(error(500, 'DESCONOCIDO'))
    expect(pasos).toEqual([])
  })

  test('un bloqueo que falló en Auth se puede repetir', async () => {
    const personas = [persona(BENAT, 'benat')]
    const { deps, pasos } = dobles({ personas })
    deps.bloquearCuenta.mockRejectedValueOnce(new Error('caído'))
    expect(await manejar({ tipo: 'bloquear', id: BENAT }, deps)).toEqual(error(500, 'DESCONOCIDO'))
    personas[0].activa = false
    pasos.length = 0
    expect(await manejar({ tipo: 'bloquear', id: BENAT }, deps)).toEqual(OK)
    expect(pasos).toEqual([
      ['activar', BENAT, false],
      ['bloquearCuenta', 'cuenta-de-benat', true],
    ])
  })

  test('sin cuenta solo cambia la base de datos', async () => {
    const { deps, pasos } = dobles({ personas: [persona(BENAT, 'benat', { con_acceso: false })] })
    deps.activar.mockImplementation(async (...args) => {
      pasos.push(['activar', ...args])
      return null
    })
    expect(await manejar({ tipo: 'bloquear', id: BENAT }, deps)).toEqual(OK)
    expect(await manejar({ tipo: 'desbloquear', id: BENAT }, deps)).toEqual(OK)
    expect(deps.bloquearCuenta).not.toHaveBeenCalled()
  })
})

describe('cuentas a medias', () => {
  const ALTAS = [
    ['crear', NORA, `nora@${DOMINIO_INTERNO}`],
    ['dar_acceso', { tipo: 'dar_acceso', id: BENAT, contrasena: 'ocho-letras' } as Accion, `benat@${DOMINIO_INTERNO}`],
  ] as const

  /** El correo ya existe en Auth: la primera vez (o siempre) no se puede abrir la cuenta. */
  function conCorreoOcupado(siempre = false) {
    const banco = dobles({ personas: [persona(BENAT, 'benat', { con_acceso: false })] })
    const ocupado = async () => {
      throw new Error('USUARIO_OCUPADO')
    }
    if (siempre) banco.deps.crearCuenta.mockImplementation(ocupado)
    else banco.deps.crearCuenta.mockImplementationOnce(ocupado)
    return banco
  }

  test.each(ALTAS)('%s borra la que no es de nadie y lo vuelve a intentar', async (_, accion, correo) => {
    const { deps, pasos } = conCorreoOcupado()
    expect(await manejar(accion, deps)).toEqual(OK)
    expect(deps.buscarCuenta).toHaveBeenCalledWith(correo)
    expect(deps.sinPersona).toHaveBeenCalledWith('huerfana')
    expect(pasos[0]).toEqual(['borrarCuenta', 'huerfana'])
    expect(pasos[1]).toEqual(['crearCuenta', correo, 'ocho-letras'])
    expect(deps.crearCuenta).toHaveBeenCalledTimes(2)
  })

  test.each(ALTAS)('%s nunca borra una cuenta que es de alguien', async (_, accion) => {
    const { deps } = conCorreoOcupado()
    deps.sinPersona.mockResolvedValue(false)
    expect(await manejar(accion, deps)).toEqual(error(400, 'USUARIO_OCUPADO'))
    expect(deps.borrarCuenta).not.toHaveBeenCalled()
  })

  test.each([
    ['falla la consulta', () => Promise.reject(new Error('caída'))],
    ['contesta null', () => Promise.resolve(null)],
    ['contesta un texto', () => Promise.resolve('true')],
    ['no contesta nada', () => Promise.resolve(undefined)],
  ])('si %s no se borra nada y se dice que se repita', async (_, respuesta) => {
    const { deps } = conCorreoOcupado()
    deps.sinPersona.mockImplementation(respuesta as unknown as () => Promise<boolean>)
    expect(await manejar(NORA, deps)).toEqual(error(400, 'CUENTA_A_MEDIAS'))
    expect(deps.borrarCuenta).not.toHaveBeenCalled()
  })

  test.each(['buscarCuenta', 'borrarCuenta'] as const)('si falla %s, también', async (paso) => {
    const { deps } = conCorreoOcupado()
    deps[paso].mockRejectedValue(new Error('caída'))
    expect(await manejar(NORA, deps)).toEqual(error(400, 'CUENTA_A_MEDIAS'))
    expect(deps.crearCuenta).toHaveBeenCalledTimes(1)
  })

  test('si no se encuentra la cuenta, no se borra nada', async () => {
    const { deps } = conCorreoOcupado()
    deps.buscarCuenta.mockResolvedValue(null)
    expect(await manejar(NORA, deps)).toEqual(error(400, 'CUENTA_A_MEDIAS'))
    expect(deps.borrarCuenta).not.toHaveBeenCalled()
  })

  test('lo intenta una sola vez más', async () => {
    const { deps } = conCorreoOcupado(true)
    expect(await manejar(NORA, deps)).toEqual(error(400, 'USUARIO_OCUPADO'))
    expect(deps.crearCuenta).toHaveBeenCalledTimes(2)
    expect(deps.borrarCuenta).toHaveBeenCalledTimes(1)
  })

  test('al deshacer un alta tampoco se borra una cuenta que ya es de alguien', async () => {
    const { deps } = dobles()
    // La persona se guardó, pero la respuesta se perdió.
    deps.crearPersona.mockRejectedValue(new Error('se cortó'))
    deps.sinPersona.mockResolvedValue(false)
    expect(await manejar(NORA, deps)).toEqual(error(500, 'DESCONOCIDO'))
    expect(deps.borrarCuenta).not.toHaveBeenCalled()
  })
})
