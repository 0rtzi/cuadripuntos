// Comprueba, por fuera de la web, que el proyecto de Supabase no enseña lo que debe seguir oculto.
//
//   node scripts/comprobar-secreto.mjs
//
// Lee VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY del entorno o de .env.local, y pide en la terminal el usuario y la
// contraseña de una persona de prueba que no administre. Ni los guarda, ni los imprime, ni los admite como argumentos.
//
// Solo lee, y no enseña ningún dato, solo nombres de tablas y funciones. Lo que no debería poder ejecutarse se prueba con
// GET: Supabase lo atiende en una transacción de solo lectura, así que no cambiaría nada aunque se ejecutara. Las funciones
// que escriben no se llaman con sesión. La única excepción es un intento de registro público, que debe ser rechazado.
//
// Salida: 0, todo bien; 1, algo mal; 2, nada mal, pero algo ha quedado sin comprobar.
import { readdirSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { DOMINIO_INTERNO, correoInterno } from '../src/lib/correo.ts'

const RAIZ = new URL('../', import.meta.url)

/**
 * @typedef {{ nombre: string, args: Record<string, string> }} Funcion
 * @typedef {{ tablas: string[], publicas: Funcion[], privadas: Funcion[] }} Esquema
 * @typedef {{ estado: number, codigo: string, mensaje: string, cuerpo: any }} Contestacion El estado 0 es que no ha llegado.
 * @typedef {'bien' | 'mal' | 'duda'} Veredicto
 * @typedef {(valor: any) => boolean} Forma
 */

// Qué hay, según las migraciones.

/** Un valor que cada tipo admite y que no corresponde a nada que exista. @type {Record<string, string>} */
const RELLENO = {
  uuid: '00000000-0000-0000-0000-000000000000',
  'uuid[]': '{}',
  int: '2027',
  boolean: 'false',
  date: '2027-01-01',
  timestamptz: '2027-01-01T12:00:00Z',
  jsonb: '{}',
}

/** @param {string} sql @returns {Esquema} */
export function leerEsquema(sql) {
  const limpio = sql.replace(/--.*$/gm, '')
  const tablas = [...limpio.matchAll(/\bcreate\s+(?:table|(?:materialized\s+)?view)\s+(?:\w+\.)?(\w+)/gi)].map((t) => t[1])
  const funciones = [
    ...limpio.matchAll(/\bcreate\s+(?:or\s+replace\s+)?function\s+(?:(\w+)\.)?(\w+)\s*\(([^()]*)\)\s*returns\b/gi),
  ].map(([, esquema = 'public', nombre, lista]) => ({
    esquema,
    nombre,
    args: Object.fromEntries(
      lista
        .split(',')
        .filter((arg) => arg.trim())
        .map((arg) => {
          const [clave, ...tipo] = arg.replace(/\bdefault\b.*$/is, '').trim().split(/\s+/)
          return [clave, RELLENO[tipo.join(' ')] ?? '']
        }),
    ),
  }))
  // Una definición escrita de otra forma no puede quedarse fuera sin que se note.
  const definidas = limpio.match(/\bcreate\s+(?:or\s+replace\s+)?function\b/gi)?.length ?? 0
  if (tablas.length === 0 || definidas === 0 || definidas !== funciones.length) {
    throw new Error('No entiendo las migraciones: hay que poner al día scripts/comprobar-secreto.mjs.')
  }
  const de = (/** @type {boolean} */ publicas) => funciones.filter((f) => (f.esquema === 'public') === publicas)
  return { tablas: [...new Set(tablas)], publicas: de(true), privadas: de(false) }
}

function leerMigraciones() {
  const carpeta = new URL('supabase/migrations/', RAIZ)
  const archivos = readdirSync(carpeta).filter((a) => a.endsWith('.sql')).sort()
  return leerEsquema(archivos.map((a) => readFileSync(new URL(a, carpeta), 'utf8')).join('\n'))
}

// Qué puede traer cada función legible: ni un campo más, porque ahí podría ir un total.

/** @type {Forma} */ const texto = (v) => typeof v === 'string'
/** @type {Forma} */ const siONo = (v) => typeof v === 'boolean'
/** @param {number} min @param {number} max @returns {Forma} */
const entero = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max
/** @param {...any} valores @returns {Forma} */
const uno = (...valores) => (v) => valores.includes(v)
/** @param {Forma} forma @returns {Forma} */
const oNada = (forma) => (v) => v === null || forma(v)
/** @param {Forma} forma @returns {Forma} */
const lista = (forma) => (v) => Array.isArray(v) && v.every(forma)
/** @param {Record<string, Forma>} campos @returns {Forma} */
const objeto = (campos) => (v) =>
  v !== null && typeof v === 'object' && Object.keys(v).length === Object.keys(campos).length &&
  Object.entries(campos).every(([campo, forma]) => Object.hasOwn(v, campo) && forma(v[campo]))

const anio = entero(2027, 2200)
const puntos = entero(1, 10)
const categoria = uno('deporte', 'comida', 'planes', 'viajes', 'retos')
const tipoDeActividad = uno('compartida', 'individual')
const tipoDePropuesta = uno('alta', 'cambio', 'retirada')
const estadoDe = uno('sin_responder', 'confirmada', 'no_estuvo')
const participantes = lista(objeto({ id: texto, nombre: texto, estado: estadoDe }))
const persona = { id: texto, nombre: texto, inicial: texto, color: texto }
const pistasEnteras = objeto({
  faltan: uno(0),
  categorias: (v) =>
    lista(objeto({ categoria, decimos: entero(1, 10) }))(v) &&
    v.reduce((/** @type {number} */ suma, /** @type {any} */ c) => suma + c.decimos, 0) === 10,
  meses: (v) => lista(entero(0, 4))(v) && v.length === 12,
  mejor_mes: entero(1, 12),
  companero: oNada(objeto({ id: texto, nombre: texto })),
})
const pistasSinDatos = objeto({ faltan: entero(1, 5) })

/** Las que se llaman con sesión, y lo que puede traer cada una. @type {Record<string, Forma>} */
const LECTURAS = {
  mi_perfil: objeto({ ...persona, usuario: texto, admin: siONo }),
  personas_activas: lista(objeto(persona)),
  estado_temporada: objeto({
    hoy: texto, anio, proximo_destape: texto, dias: entero(0, 400), margen_anio: oNada(anio), destapados: lista(anio),
  }),
  catalogo: lista(objeto({
    id: texto, nombre: texto, categoria, tipo: tipoDeActividad, puntos, puntos_proximo_anio: puntos,
    retirada_desde: oNada(anio), aprobada_el: texto,
  })),
  votaciones_abiertas: lista(objeto({
    id: texto, tipo: tipoDePropuesta, nombre: texto, categoria, tipo_actividad: tipoDeActividad, puntos: oNada(puntos),
    puntos_antes: oNada(puntos), autor: texto, creada_en: texto, vence_en: texto, han_votado: entero(0, 1000),
    activas: entero(1, 1000), mi_voto: oNada(siONo), es_mia: siONo,
  })),
  ultimas_votaciones: lista(objeto({
    nombre: texto, tipo: tipoDePropuesta, aprobada: siONo, si: entero(0, 1000), no: entero(0, 1000), cerrada_el: texto,
  })),
  mis_registros: lista(objeto({
    id: texto, actividad: texto, nombre: texto, categoria, puntos, fecha: texto, es_mio: siONo, mi_estado: estadoDe,
    puntua: siONo, editable: siONo, personas: participantes,
  })),
  pendientes: lista(objeto({
    registro: texto, actividad: texto, nombre: texto, fecha: texto, creada_en: texto, creado_por: texto,
    personas: participantes,
  })),
  mis_pistas: (v) => pistasSinDatos(v) || pistasEnteras(v),
}

/** Cambian datos: con sesión no se llaman nunca. */
const ESCRITURAS = new Set([
  'proponer_alta', 'proponer_cambio', 'proponer_retirada', 'retirar_propuesta', 'votar', 'registrar', 'responder',
  'editar_registro', 'borrar_registro', 'anadir_personas',
])

const esDeAdministrar = (/** @type {Funcion} */ f) => f.nombre.startsWith('admin_')
const esDeServicio = (/** @type {Funcion} */ f) => f.nombre.startsWith('srv_')

// Qué significa cada contestación. Lo que no se reconoce queda en duda, nunca en «bien».

const ok = (/** @type {Contestacion} */ c) => c.estado >= 200 && c.estado < 300
/** Un código de Postgres que dice que la función ha llegado a ejecutarse, no que falte ni que el servidor esté mal. */
const seHaEjecutado = (/** @type {Contestacion} */ c) =>
  ok(c) || (/^[0-9A-Z]{5}$/.test(c.codigo) && !/^(42|08|53|57|58|XX)/.test(c.codigo))

/** @param {Contestacion} c @returns {Veredicto} */
function tablaPrivada(c) {
  if (ok(c)) return 'mal'
  return c.codigo === 'PGRST106' || c.codigo === '42501' ? 'bien' : 'duda'
}

/** En public no debe existir ninguna, ni siquiera sin permiso para leerla. @param {Contestacion} c @returns {Veredicto} */
function tablaPublica(c) {
  if (ok(c) || c.codigo === '42501') return 'mal'
  return c.codigo === 'PGRST205' || c.codigo === '42P01' ? 'bien' : 'duda'
}

/** @param {Contestacion} c @returns {Veredicto} */
function funcionCerrada(c) {
  if (seHaEjecutado(c)) return 'mal'
  // Sin el texto, un permiso que falte dentro de la función pasaría por una función cerrada.
  const denegada = c.codigo === '42501' && /^permission denied for (function|schema) /.test(c.mensaje)
  return denegada || c.codigo === 'PGRST106' ? 'bien' : 'duda'
}

/** @param {Contestacion} c @returns {Veredicto} */
function soloParaAdministrar(c) {
  if (c.codigo === 'P0001' && c.mensaje === 'SOLO_ADMIN') return 'bien'
  return c.mensaje === 'SIN_ACCESO' ? 'duda' : funcionCerrada(c)
}

/**
 * ¿Son registros en los que participa esta persona? Desde fuera no se ve lo que falta por filtrar, pero sí sus huellas: un
 * registro repetido por cada participante, uno individual de otra persona, o verse entre «las demás».
 * @param {any[]} registros @param {string} yo @param {any[]} catalogo
 */
function soloMios(registros, yo, catalogo) {
  const tipos = new Map(catalogo.map((a) => [a.id, a.tipo]))
  return (
    new Set(registros.map((r) => r.id)).size === registros.length &&
    registros.every((r) => {
      const individual = r.personas.length === 0
      return (
        !r.personas.some((/** @type {any} */ p) => p.id === yo) &&
        (!individual || r.es_mio) &&
        (!tipos.has(r.actividad) || (tipos.get(r.actividad) === 'individual') === individual) &&
        (!r.puntua || r.mi_estado === 'confirmada')
      )
    })
  )
}

/** Lo que espera respuesta tiene que estar, sin responder, entre los registros propios. @param {any[]} pendientes @param {any[]} registros */
const pendientesMios = (pendientes, registros) =>
  new Set(pendientes.map((p) => p.registro)).size === pendientes.length &&
  pendientes.every((p) => registros.some((r) => r.id === p.registro && r.mi_estado === 'sin_responder'))

/**
 * Hace todas las comprobaciones y las cuenta con `decir`, una por línea. Devuelve el código de salida.
 * @param {{ url: string, clave: string, usuario: string, contrasena: string, esquema?: Esquema,
 *   pedir?: typeof fetch, decir?: (linea: string) => void }} opciones
 */
export async function comprobar({
  url, clave, usuario, contrasena, esquema = leerMigraciones(), pedir = fetch, decir = console.log,
}) {
  const base = url.replace(/\/+$/, '')
  const cuenta = { bien: 0, mal: 0, duda: 0 }

  /** @param {Veredicto} veredicto @param {string} que @param {string} [porque] */
  function anotar(veredicto, que, porque) {
    cuenta[veredicto]++
    const marca = { bien: '✓ Bien         ', mal: '✗ MAL          ', duda: '? Sin comprobar' }[veredicto]
    decir(`${marca}  ${que}${porque ? `: ${porque}` : ''}`)
  }

  /** @param {string} ruta @param {{ token?: string | null, perfil?: string, enviar?: object }} [como] @returns {Promise<Contestacion>} */
  async function llamar(ruta, { token, perfil, enviar } = {}) {
    try {
      const respuesta = await pedir(`${base}${ruta}`, {
        method: enviar ? 'POST' : 'GET',
        headers: {
          apikey: clave,
          ...(token && { authorization: `Bearer ${token}` }),
          ...(perfil && { 'accept-profile': perfil }),
          ...(enviar && { 'content-type': 'application/json' }),
        },
        ...(enviar && { body: JSON.stringify(enviar) }),
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      })
      const cuerpo = await respuesta.json().catch(() => null)
      return {
        estado: respuesta.status,
        codigo: String(cuerpo?.error_code ?? cuerpo?.code ?? ''),
        mensaje: String(cuerpo?.message ?? ''),
        cuerpo,
      }
    } catch {
      return { estado: 0, codigo: '', mensaje: '', cuerpo: null }
    }
  }

  /** @param {Contestacion} c Sin el mensaje, que podría llevar datos. */
  const motivo = (c) =>
    c.estado === 0 ? 'no contesta' : `contesta ${c.estado}${/^\w{1,40}$/.test(c.codigo) ? ` ${c.codigo}` : ''}`

  /** Una línea para todo el grupo, con los nombres de lo que falle. @param {string} que @param {{ nombre: string, c: Contestacion }[]} probadas @param {(c: Contestacion) => Veredicto} juzgar */
  function juzgarGrupo(que, probadas, juzgar) {
    const con = (/** @type {Veredicto} */ v) => probadas.filter(({ c }) => juzgar(c) === v)
    const [malas, dudosas] = [con('mal'), con('duda')]
    if (malas.length > 0) anotar('mal', que, `falla en ${malas.map((p) => p.nombre).join(', ')}`)
    if (dudosas.length > 0) {
      anotar('duda', que, dudosas.map((p) => `${p.nombre} ${motivo(p.c)}`).join(', '))
    } else if (malas.length === 0) {
      if (probadas.length === 0) anotar('duda', que, 'no hay nada que probar')
      else anotar('bien', `${que} (${probadas.length})`)
    }
  }

  /** @param {string[]} nombres @param {(nombre: string) => Promise<Contestacion>} probar */
  const probar = (nombres, probar) => Promise.all(nombres.map(async (nombre) => ({ nombre, c: await probar(nombre) })))
  /** Siempre con GET. @param {Funcion[]} funciones @param {{ token: string | null, perfil?: string }} como */
  const probarFunciones = (funciones, como) =>
    Promise.all(
      funciones.map(async ({ nombre, args }) => ({
        nombre,
        c: await llamar(`/rest/v1/rpc/${nombre}?${new URLSearchParams(args)}`, como),
      })),
    )

  /** Lo que tiene que estar cerrado con sesión y sin ella. @param {string} quien @param {string | null} token */
  async function comprobarCerrado(quien, token) {
    const { tablas, publicas, privadas } = esquema
    const enPrivado = await probar(tablas, (t) => llamar(`/rest/v1/${t}?limit=1`, { token, perfil: 'privado' }))
    juzgarGrupo(`${quien}, ninguna tabla de «privado» se puede leer`, enPrivado, tablaPrivada)
    const enPublic = await probar(tablas, (t) => llamar(`/rest/v1/${t}?limit=1`, { token, perfil: 'public' }))
    juzgarGrupo(`${quien}, ninguna de esas tablas está en «public»`, enPublic, tablaPublica)

    // El índice es lo único que delataría una tabla con otro nombre. Supabase lo reserva para las claves secretas.
    const que = `${quien}, el índice de la API no enseña tablas`
    const indice = await llamar('/rest/v1/', { token })
    const rutas = ok(indice) && indice.cuerpo?.paths ? Object.keys(indice.cuerpo.paths) : null
    if (rutas) anotar(rutas.some((r) => r !== '/' && !r.startsWith('/rpc/')) ? 'mal' : 'bien', que)
    else if (indice.estado === 401 || indice.estado === 403) anotar('bien', que)
    else anotar('duda', que, motivo(indice))

    juzgarGrupo(
      `${quien}, ninguna función de «privado» se puede ejecutar`,
      await probarFunciones(privadas, { token, perfil: 'privado' }),
      funcionCerrada,
    )
    juzgarGrupo(
      `${quien}, ninguna función «srv_» se puede ejecutar`,
      await probarFunciones(publicas.filter(esDeServicio), { token }),
      funcionCerrada,
    )
    juzgarGrupo(
      `${quien}, ninguna función «admin_» se puede ejecutar`,
      await probarFunciones(publicas.filter(esDeAdministrar), { token }),
      token ? soloParaAdministrar : funcionCerrada,
    )
  }

  async function comprobarRegistroPublico() {
    const correo = `comprobacion-${crypto.randomUUID()}@${DOMINIO_INTERNO}`
    const c = await llamar('/auth/v1/signup', { enviar: { email: correo, password: `Aa1!${crypto.randomUUID()}` } })
    if (ok(c)) {
      anotar('mal', 'El registro público está cerrado',
        `ESTÁ ABIERTO y se ha creado una cuenta. Ciérralo en Authentication y borra allí la cuenta ${correo}`)
    } else if (c.codigo === 'signup_disabled') anotar('bien', 'El registro público está cerrado')
    else if (c.estado === 0 || c.estado >= 500) {
      anotar('duda', 'El registro público está cerrado',
        `${motivo(c)}. Por si se hubiera creado, busca en Authentication la cuenta ${correo} y bórrala`)
    } else {
      anotar('duda', 'El registro público está cerrado', `se ha rechazado, pero por otro motivo: ${motivo(c)}`)
    }
  }

  /** @param {string} token */
  async function comprobarLecturas(token) {
    /** Lo que ha traído cada una, si tiene la forma esperada. @type {Record<string, any>} */
    const traido = {}
    const leer = async (/** @type {string} */ nombre, args = {}) => {
      const c = await llamar(`/rest/v1/rpc/${nombre}`, { token, enviar: args })
      const que = `${nombre} no trae totales ni datos de más`
      if (!ok(c)) return anotar('duda', que, motivo(c))
      if (!LECTURAS[nombre](c.cuerpo)) return anotar('mal', que, 'trae algo que no debería')
      traido[nombre] = [...(traido[nombre] ?? []), ...(Array.isArray(c.cuerpo) ? c.cuerpo : [c.cuerpo])]
      if (Array.isArray(c.cuerpo) && c.cuerpo.length === 0) return anotar('duda', que, 'ahora mismo está vacía')
      if (c.cuerpo.faltan > 0) return anotar('duda', que, 'aún no hay pistas; hacen falta 5 registros que puntúen')
      anotar('bien', que)
    }

    const nombres = new Set(esquema.publicas.map((f) => f.nombre))
    const conAnio = new Set(['mis_registros', 'mis_pistas'])
    for (const nombre of Object.keys(LECTURAS)) {
      if (nombres.has(nombre) && !conAnio.has(nombre)) await leer(nombre)
    }
    const [temporada] = traido.estado_temporada ?? []
    if (!temporada) anotar('duda', 'mis_registros y mis_pistas', 'no se sabe en qué año estamos')
    else {
      await leer('mis_registros', { p_anio: temporada.anio })
      if (temporada.margen_anio) await leer('mis_registros', { p_anio: temporada.margen_anio })
      await leer('mis_pistas', { p_anio: temporada.anio })
    }

    const { mi_perfil: [yo] = [], mis_registros: registros, pendientes, catalogo } = traido
    const deRegistros = 'mis_registros solo trae cosas en las que participa'
    if (!registros?.length || !catalogo || !yo) {
      anotar('duda', deRegistros, 'hace falta que esta persona tenga algo apuntado')
    } else anotar(soloMios(registros, yo.id, catalogo) ? 'bien' : 'mal', deRegistros)
    const dePendientes = 'pendientes solo trae cosas en las que participa'
    if (!pendientes?.length || !registros) {
      anotar('duda', dePendientes, 'hace falta que alguien haya apuntado algo con esta persona y espere su respuesta')
    } else {
      const bien = pendientesMios(pendientes, registros) &&
        pendientes.every((/** @type {any} */ p) => !p.personas.some((/** @type {any} */ q) => q.id === yo?.id))
      anotar(bien ? 'bien' : 'mal', dePendientes)
    }

    const desconocidas = esquema.publicas.filter(
      (f) => !esDeAdministrar(f) && !esDeServicio(f) && !Object.hasOwn(LECTURAS, f.nombre) && !ESCRITURAS.has(f.nombre),
    )
    if (desconocidas.length > 0) {
      anotar('duda', 'Funciones nuevas', `este programa aún no conoce ${desconocidas.map((f) => f.nombre).join(', ')}`)
    }
  }

  await comprobarCerrado('Sin sesión', null)
  juzgarGrupo(
    'Sin sesión, ninguna de las demás funciones se puede ejecutar',
    await probarFunciones(esquema.publicas.filter((f) => !esDeAdministrar(f) && !esDeServicio(f)), { token: null }),
    funcionCerrada,
  )
  await comprobarRegistroPublico()

  const entrada = await llamar('/auth/v1/token?grant_type=password', {
    enviar: { email: correoInterno(usuario), password: contrasena },
  })
  const token = ok(entrada) ? entrada.cuerpo?.access_token : null
  if (!token) {
    anotar('duda', 'Todo lo que necesita sesión', entrada.codigo === 'invalid_credentials'
      ? 'el usuario o la contraseña no coinciden' : `no se ha podido entrar, ${motivo(entrada)}`)
  } else {
    try {
      const perfil = await llamar('/rest/v1/rpc/mi_perfil', { token, enviar: {} })
      if (perfil.cuerpo?.admin !== false) {
        anotar('duda', 'Todo lo que necesita sesión', ok(perfil)
          ? 'hace falta una persona que no administre' : `no se sabe quién ha entrado, ${motivo(perfil)}`)
      } else {
        await comprobarCerrado('Con sesión', token)
        await comprobarLecturas(token)
      }
    } finally {
      await llamar('/auth/v1/logout?scope=local', { token, enviar: {} })
    }
  }

  decir(`\n${cuenta.bien} bien, ${cuenta.mal} mal y ${cuenta.duda} sin comprobar.`)
  if (cuenta.duda > 0) decir('Lo que ha quedado sin comprobar no se puede dar por bueno: arregla lo que diga y repite.')
  return cuenta.mal > 0 ? 1 : cuenta.duda > 0 ? 2 : 0
}

/** Pregunta en la terminal. Si es secreto, lo que se escribe no se ve. @param {string} que @param {boolean} secreto */
async function preguntar(que, secreto) {
  const muda = new Writable({ write: (_trozo, _codificacion, seguir) => seguir() })
  if (secreto) process.stdout.write(que)
  const terminal = createInterface({
    input: process.stdin,
    output: secreto ? muda : process.stdout,
    terminal: true,
    historySize: 0,
  })
  terminal.on('SIGINT', () => {
    terminal.close()
    process.stdout.write('\n')
    process.exit(130)
  })
  const respuesta = await terminal.question(secreto ? '' : que)
  terminal.close()
  if (secreto) process.stdout.write('\n')
  return respuesta
}

async function principal() {
  if (process.argv.length > 2) return 'No admite argumentos: el usuario y la contraseña se piden aquí.'
  if (!process.stdin.isTTY || !process.stdout.isTTY) return 'Hay que ejecutarlo en una terminal, porque pide la contraseña.'
  try {
    // Lo que ya está en el entorno manda sobre el archivo.
    process.loadEnvFile(new URL('.env.local', RAIZ))
  } catch (fallo) {
    if (/** @type {NodeJS.ErrnoException} */ (fallo).code !== 'ENOENT') throw fallo
  }
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: clave } = process.env
  if (!url || !clave) return 'Faltan VITE_SUPABASE_URL o VITE_SUPABASE_PUBLISHABLE_KEY, en el entorno o en .env.local.'
  if (!URL.canParse(url)) return 'VITE_SUPABASE_URL no es una dirección.'
  if (clave.startsWith('sb_secret_')) return 'Esa es la clave secreta. Aquí va la publicable, y la secreta no se guarda en .env.local.'

  console.log(`Se va a comprobar ${new URL(url).host}, con una persona de prueba que no administre.\n`)
  const usuario = await preguntar('Usuario: ', false)
  const contrasena = await preguntar('Contraseña (no se ve al escribir): ', true)
  if (!usuario.trim() || !contrasena) return 'Hacen falta el usuario y la contraseña.'
  console.log()
  process.exitCode = await comprobar({ url, clave, usuario, contrasena })
}

if (import.meta.main) {
  const problema = await principal()
  if (problema) {
    console.error(problema)
    process.exitCode = 2
  }
}
