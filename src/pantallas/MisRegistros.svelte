<!-- «Lo que has apuntado»: los registros en los que participo, por meses, y lo que se puede corregir de cada uno. -->
<script lang="ts" module>
  /** Lo que hay que contar de cada registro al volver, porque pasó al salir de la pantalla o después. */
  let alVolver = { de: '', fallos: {} as Record<string, string> }
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte'
  import Estado from '../componentes/Estado.svelte'
  import SelectorPersonas from '../componentes/SelectorPersonas.svelte'
  import { llamar } from '../lib/api'
  import { categoria, enPuntos } from '../lib/categorias'
  import { ErrorApp, mensajeDe } from '../lib/errores'
  import { fechaLarga, nombreDelMes } from '../lib/fechas'
  import { crearPausa, crearPausaDeLista } from '../lib/pausa.svelte'
  import { recontar } from '../lib/pendientes.svelte'
  import { ruta } from '../lib/ruta.svelte'
  import { sesion } from '../lib/sesion.svelte'
  import { conMayuscula, enumerar } from '../lib/textos'
  import type { Participante, Persona, Registro, Temporada } from '../lib/tipos'

  interface Datos extends Temporada {
    /** El año que se está viendo: el de la temporada o, en el margen, también el anterior. */
    visto: number
    registros: Registro[]
    personas: Persona[]
  }

  const ESPERA = 6_000
  const INTERRUMPIDO = 'No se ha borrado: saliste antes de los 6 segundos.'
  // Lo que se veía ya no es lo que hay: además de explicarlo, se vuelve a pedir.
  const DESFASE = new Set(['HA_CAMBIADO', 'YA_CONFIRMADO', 'NO_PARTICIPAS', 'PERSONA_NO_VALIDA', 'ANIO_CERRADO'])

  let datos = $state<Datos | null>(null)
  let cargando = $state(true)
  let errorDeCarga = $state<string | null>(null)
  /** Solo cuenta si es el año del margen. */
  let anioPedido = 0
  let aviso = $state<{ texto: string; error: boolean } | null>(null)
  let avisoEl = $state<HTMLElement>()
  /** Lo que ha salido mal con cada registro; se enseña en su tarjeta. */
  let fallos = $state<Record<string, string>>({})
  /** Por dónde va cada borrado. Solo «hecho» significa que ya no existe. */
  let borrados = $state<Record<string, 'esperando' | 'enviando' | 'hecho'>>({})
  /** Los borrados en espera. La pausa es solo de su «Deshacer», para el segundo toque de su propio «Borrar». */
  const relojes = new Map<string, { reloj: ReturnType<typeof setTimeout>; dobleToque: ReturnType<typeof crearPausa> }>()
  /** El registro al que se está añadiendo gente. */
  let ampliando = $state<string | null>(null)
  let nuevas = $state<string[]>([])
  /** El registro cuya respuesta o ampliación está en camino. */
  let enviando = $state<string | null>(null)
  /** Lo que se guardó pero no se ha podido volver a leer, así que no se sabe si puntúa. */
  let guardados = $state<Record<string, string>>({})
  let montada = true
  let peticiones = 0
  let ultimaCarga: Promise<Datos | null>
  const tarjetaDe = (r: { id: string }) => `registro-${r.id}`
  /** Para lo que cambia datos. «Deshacer» no la mira: hay que llegar a tiempo. */
  const pausa = crearPausaDeLista(() =>
    (datos?.registros ?? []).map((r) => ({
      id: tarjetaDe(r),
      botones: [r.mi_estado, r.editable, borrados[r.id], ampliando === r.id],
    })),
  )

  const comoError = (fallo: unknown) => (fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO'))

  const meses = $derived.by(() => {
    const grupos: { mes: string; registros: Registro[] }[] = []
    for (const r of datos?.registros ?? []) {
      const mes = r.fecha.slice(0, 7)
      if (grupos.at(-1)?.mes !== mes) grupos.push({ mes, registros: [] })
      grupos.at(-1)!.registros.push(r)
    }
    return grupos
  })

  /** Como en Actividades: si se pide otra vez entretanto, vale la petición más nueva también para quien espera esta. */
  const cargar = () => (ultimaCarga = pedir(++peticiones))

  async function pedir(esta: number): Promise<Datos | null> {
    cargando = datos === null
    if (errorDeCarga) void pausa.cambiar(() => (errorDeCarga = null), pausa.todas())
    try {
      const [temporada, personas] = await Promise.all([
        llamar<Temporada>('estado_temporada'),
        llamar<Persona[]>('personas_activas'),
      ])
      const visto = anioPedido === temporada.margen_anio ? anioPedido : temporada.anio
      const registros = await llamar<Registro[]>('mis_registros', { p_anio: visto })
      if (esta !== peticiones) return ultimaCarga
      const poner = () => {
        datos = {
          ...temporada,
          visto,
          registros,
          personas: personas
            .filter((p) => p.id !== sesion.perfil?.id)
            .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
        }
        guardados = {}
      }
      // Sin lista a la vista no había nada que tocar.
      if (!datos) poner()
      else await pausa.cambiar(poner, datos.margen_anio !== temporada.margen_anio ? pausa.todas() : [])
      return datos
    } catch (fallo) {
      if (esta !== peticiones) return ultimaCarga
      void pausa.cambiar(() => (errorDeCarga = comoError(fallo).mensaje), pausa.todas())
      return null
    } finally {
      if (esta === peticiones) cargando = false
    }
  }

  async function avisar(texto: string, error = false) {
    // Va encima de la lista: la mueve entera.
    await pausa.cambiar(() => (aviso = { texto, error }), pausa.todas())
    avisoEl?.focus()
  }

  onMount(() => {
    const yo = sesion.perfil?.id ?? ''
    if (alVolver.de === yo) fallos = alVolver.fallos
    alVolver = { de: yo, fallos: {} }

    const parametros = new URLSearchParams(ruta.consulta)
    const motivo = parametros.get('aviso')
    anioPedido = Number(parametros.get('anio'))
    if (ruta.consulta) history.replaceState(null, '', '#/mis-registros')
    void cargar().then(() => {
      if (motivo === 'guardado') return avisar('Cambios guardados.')
      if (motivo) return avisar(`No se han guardado los cambios. ${mensajeDe(motivo)}`, true)
    })
    return () => {
      montada = false
      interrumpir()
    }
  })

  function verAnio(anio: number) {
    if (enviando || anio === datos?.visto) return
    interrumpir()
    pausa.empezar()
    ampliando = null
    aviso = null
    anioPedido = anio
    datos = null
    void cargar()
  }

  // El error va al final de su tarjeta: al ponerlo o quitarlo solo se mueven las de debajo.
  function fallar(id: string, texto: string) {
    if (!montada) alVolver.fallos[id] = texto
    else void pausa.cambiar(() => (fallos[id] = texto), pausa.despuesDe(tarjetaDe({ id })))
  }

  function quitarFallo(id: string) {
    if (fallos[id]) void pausa.cambiar(() => delete fallos[id], pausa.despuesDe(tarjetaDe({ id })))
  }

  /**
   * El botón pulsado desaparece: el foco pasa a lo que lo sustituye, salvo que ya esté en otra parte. Si no ocurre al
   * tocar, sino al acabar una espera, va con «preventScroll»: la página puede estar ya en otro sitio.
   */
  async function enfocar(id: string, selector: string, opciones?: FocusOptions) {
    await tick()
    const tarjeta = document.getElementById(`registro-${id}`)
    const activo = document.activeElement
    if (!tarjeta || (activo && activo !== document.body && !tarjeta.contains(activo))) return
    tarjeta.querySelector<HTMLElement>(selector)?.focus(opciones)
  }

  /** Cuenta qué ha pasado en la tarjeta o, si ya no está, arriba. */
  async function explicar(r: Registro, fallo: unknown, entrada = '') {
    const { codigo, mensaje } = comoError(fallo)
    const texto = entrada + mensaje
    const nuevos = DESFASE.has(codigo) && montada ? await cargar() : null
    if (nuevos && !nuevos.registros.some((n) => n.id === r.id)) {
      await avisar(`${r.nombre}, ${fechaLarga(r.fecha)}. ${texto}`, true)
    } else {
      fallar(r.id, texto)
      // Sus botones vuelven a estar como antes: que un doble toque no lo repita.
      pausa.empezar([tarjetaDe(r)])
    }
  }

  /** Ya está guardado. Si no se puede volver a leer, la tarjeta lo dice y cambia solo lo que se sabe seguro. */
  async function recargarTrasGuardar(r: Registro, texto: string, cambio: (actual: Registro) => void) {
    if (await cargar()) return
    const actual = datos?.registros.find((a) => a.id === r.id)
    if (!actual) return
    await pausa.cambiar(() => {
      cambio(actual)
      guardados[r.id] = texto
    })
  }

  /** «Enviando…» deja paso a otro texto, que puede ocupar más líneas. */
  const dejarDeEnviar = () => void pausa.cambiar(() => (enviando = null))

  // Responder.

  async function responder(r: Registro, estuve: boolean) {
    if (enviando || pausa.activa(tarjetaDe(r))) return
    enviando = r.id
    quitarFallo(r.id)
    try {
      // La actividad y la fecha son las que se están viendo: si ya son otras, el servidor lo rechaza.
      await llamar('responder', { p_registro: r.id, p_estuve: estuve, p_actividad: r.actividad, p_fecha: r.fecha })
      await recargarTrasGuardar(r, estuve ? 'estuviste' : 'no estuviste', (actual) => {
        actual.mi_estado = estuve ? 'confirmada' : 'no_estuvo'
      })
    } catch (fallo) {
      await explicar(r, fallo)
    } finally {
      dejarDeEnviar()
      void recontar()
    }
    await enfocar(r.id, '[data-accion=responder]', { preventScroll: true })
  }

  // Añadir gente.

  const quienesFaltan = (r: Registro) => datos!.personas.filter((p) => !r.personas.some((q) => q.id === p.id))

  async function ampliar(r: Registro) {
    if (enviando) return
    quitarFallo(r.id)
    nuevas = []
    void pausa.cambiar(() => (ampliando = r.id), pausa.desde(tarjetaDe(r)))
    await enfocar(r.id, 'input')
  }

  async function dejarDeAmpliar(r: Registro) {
    if (enviando) return
    quitarFallo(r.id)
    void pausa.cambiar(() => (ampliando = null), pausa.desde(tarjetaDe(r)))
    await enfocar(r.id, '[data-accion=ampliar]')
  }

  async function anadir(evento: SubmitEvent, r: Registro) {
    evento.preventDefault()
    if (enviando || pausa.activa(tarjetaDe(r))) return
    const con = quienesFaltan(r).filter((p) => nuevas.includes(p.id))
    if (con.length === 0) return fallar(r.id, 'Elige a alguien.')
    enviando = r.id
    quitarFallo(r.id)
    try {
      await llamar('anadir_personas', { p_registro: r.id, p_con: con.map((p) => p.id) })
      void pausa.cambiar(() => (ampliando = null), pausa.desde(tarjetaDe(r)))
      await recargarTrasGuardar(r, `has añadido a ${enumerar(con.map((p) => p.nombre))}`, (actual) => {
        actual.personas.push(...con.map(({ id, nombre }) => ({ id, nombre, estado: 'sin_responder' as const })))
      })
    } catch (fallo) {
      await explicar(r, fallo)
    } finally {
      dejarDeEnviar()
    }
    await enfocar(r.id, '[data-accion=responder]', { preventScroll: true })
  }

  // Borrar: no se envía nada hasta que pasan los 6 segundos con la lista a la vista. Si se sale antes, no se borra.

  async function borrar(r: Registro) {
    if (enviando || pausa.activa(tarjetaDe(r))) return
    quitarFallo(r.id)
    const dobleToque = crearPausa()
    dobleToque.empezar()
    relojes.set(r.id, { reloj: setTimeout(() => void enviarBorrado(r), ESPERA), dobleToque })
    pasarA(r.id, 'esperando')
    await enfocar(r.id, 'button')
  }

  async function noBorrar(r: Registro) {
    const espera = relojes.get(r.id)
    // Sin espera ya se está enviando: decir que se ha deshecho sería mentira.
    if (!espera || espera.dobleToque.activa()) return
    pararReloj(r.id)
    await enfocar(r.id, '[data-accion=borrar]')
  }

  /** Cambia la fase de un borrado, y con ella la altura de su tarjeta. Sin fase, vuelve a estar como siempre. */
  function pasarA(id: string, fase?: 'esperando' | 'enviando' | 'hecho') {
    void pausa.cambiar(
      () => {
        if (fase) borrados[id] = fase
        else delete borrados[id]
      },
      pausa.desde(tarjetaDe({ id })),
    )
  }

  function pararReloj(id: string) {
    clearTimeout(relojes.get(id)?.reloj)
    relojes.delete(id)
    pasarA(id)
  }

  function interrumpir() {
    for (const id of [...relojes.keys()]) {
      pararReloj(id)
      fallar(id, INTERRUMPIDO)
    }
  }

  /** Bloquear el móvil o pasar a otra aplicación también es salir: los relojes se paran y no se sabe hasta cuándo. */
  function alOcultarse() {
    if (document.visibilityState === 'hidden') interrumpir()
  }

  async function enviarBorrado(r: Registro) {
    relojes.delete(r.id)
    pasarA(r.id, 'enviando')
    await enfocar(r.id, '[tabindex]', { preventScroll: true })
    try {
      await llamar('borrar_registro', { p_registro: r.id })
      pasarA(r.id, 'hecho')
    } catch (fallo) {
      const { codigo } = comoError(fallo)
      // Es mío y ya no existe: un intento anterior sí llegó, aunque se perdiera la respuesta.
      if (codigo === 'NO_PARTICIPAS') pasarA(r.id, 'hecho')
      else {
        pasarA(r.id)
        if (codigo === 'SIN_CONEXION') {
          fallar(r.id, 'No hay conexión, así que puede que no se haya borrado. Vuelve a intentarlo.')
        } else await explicar(r, fallo, 'No se ha borrado. ')
      }
    }
    await enfocar(r.id, borrados[r.id] ? '[tabindex]' : '[data-accion=borrar]', { preventScroll: true })
  }

  // Textos.

  function estado(r: Registro) {
    if (enviando === r.id && ampliando !== r.id) return 'Enviando…'
    if (guardados[r.id]) return `✓ Guardado: ${guardados[r.id]}.`
    if (r.mi_estado === 'no_estuvo') return '✗ No estuviste'
    if (r.mi_estado === 'sin_responder') return '? Falta tu respuesta'
    return r.puntua ? '✓ Puntúa' : '… Falta otra confirmación'
  }

  // El número no se separa de su palabra al partir la línea.
  const valor = (r: Registro) => enPuntos(r.puntos).replace(' ', '\u00a0')

  const respuestaDe: Record<Participante['estado'], [marca: string, texto: string]> = {
    confirmada: ['✓', 'dice que sí'],
    no_estuvo: ['✗', 'dice que no estuvo'],
    sin_responder: ['…', 'no ha contestado'],
  }
</script>

<svelte:document onvisibilitychange={alOcultarse} />

{#snippet accion(r: Registro, nombre: string, texto: string, hacer: () => void, principal = false)}
  <button
    type="button"
    class={['boton', { 'boton-principal': principal }]}
    data-accion={nombre}
    aria-disabled={enviando !== null || (nombre !== 'ampliar' && pausa.activa(tarjetaDe(r)))}
    aria-describedby="registro-{r.id}-cual"
    onclick={hacer}>{texto}</button
  >
{/snippet}

<div class="mis-registros">
  <div class="encabezado">
    <h1 class="titular">Lo que has apuntado</h1>
    <a class="boton boton-azul enlace" href="#/registrar">Registrar</a>
  </div>

  <!-- Siempre presente: así el lector de pantalla anuncia el cambio. -->
  <div role="status" class="aviso">
    {#if aviso}
      <p class={['mensaje', aviso.error ? 'mensaje-error' : 'mensaje-hecho']} tabindex="-1" bind:this={avisoEl}>
        {aviso.texto}
      </p>
    {/if}
  </div>

  <Estado {cargando} error={errorDeCarga} reintentar={cargar} />

  {#if datos}
    {#if datos.margen_anio}
      <div class="anios">
        <p>Lo de {datos.margen_anio} se puede corregir hasta el 5 de enero.</p>
        <div class="botones">
          {#each [datos.anio, datos.margen_anio] as anio (anio)}
            <button
              type="button"
              class={['boton', { 'boton-principal': anio === datos.visto }]}
              aria-pressed={anio === datos.visto}
              aria-disabled={enviando !== null}
              onclick={() => verAnio(anio)}>{anio}</button
            >
          {/each}
        </div>
      </div>
    {/if}

    {#if datos.registros.length === 0}
      <p class="suelto">Todavía no has apuntado nada en {datos.visto}. Algo habrás hecho.</p>
    {/if}

    {#each meses as { mes, registros } (mes)}
      <section aria-labelledby="mes-{mes}">
        <h2 class="titular" id="mes-{mes}">{nombreDelMes(`${mes}-01`)}</h2>
        <ul>
          {#each registros as r (r.id)}
            <li id="registro-{r.id}" aria-label={r.nombre}>
              <span class="dia titular" style:background={categoria(r.categoria).color} aria-hidden="true">
                {Number(r.fecha.slice(8))}
              </span>
              <div class="cuerpo">
                <div id="registro-{r.id}-cual">
                  <p class="nombre">{r.nombre}</p>
                  <p>{conMayuscula(fechaLarga(r.fecha))} · {categoria(r.categoria).nombre} · {valor(r)}</p>
                </div>

                {#if borrados[r.id] === 'esperando'}
                  <p class="estado" role="status">Se borrará en 6 segundos. Si sales antes, no se borra.</p>
                  <div class="botones">
                    <button
                      type="button"
                      class="boton"
                      aria-disabled={relojes.get(r.id)?.dobleToque.activa() ?? false}
                      aria-describedby="registro-{r.id}-cual"
                      onclick={() => noBorrar(r)}>Deshacer</button
                    >
                  </div>
                {:else if borrados[r.id]}
                  <p class="estado" role="status" tabindex="-1">
                    {borrados[r.id] === 'hecho' ? 'Borrado.' : 'Borrando…'}
                  </p>
                {:else}
                  <p class="estado" role="status">{estado(r)}</p>
                  {#if r.personas.length > 0}
                    <ul class="personas" aria-label="Con quién">
                      {#each r.personas as p (p.id)}
                        <li>{respuestaDe[p.estado][0]} <strong>{p.nombre}</strong> {respuestaDe[p.estado][1]}</li>
                      {/each}
                    </ul>
                  {/if}

                  {#if ampliando === r.id}
                    <form class="formulario" aria-label="Añadir a alguien a {r.nombre}" onsubmit={(e) => anadir(e, r)}>
                      <SelectorPersonas titulo="¿Quién más estuvo?" personas={quienesFaltan(r)} bind:elegidas={nuevas} />
                      <div class="botones">
                        <button
                          type="submit"
                          class="boton boton-principal"
                          aria-disabled={enviando !== null || pausa.activa(tarjetaDe(r))}
                        >
                          {enviando === r.id ? 'Enviando…' : 'Añadir'}
                        </button>
                        <button
                          type="button"
                          class="boton"
                          aria-disabled={enviando !== null}
                          onclick={() => dejarDeAmpliar(r)}>Cancelar</button
                        >
                      </div>
                    </form>
                  {:else}
                    <div class="botones">
                      <!-- En las individuales no hay respuesta que cambiar: se borran. -->
                      {#if r.personas.length > 0}
                        {#if r.mi_estado === 'sin_responder'}
                          {@render accion(r, 'responder', 'Estuve', () => responder(r, true), true)}
                          {@render accion(r, 'negar', 'No estuve', () => responder(r, false))}
                        {:else if r.mi_estado === 'no_estuvo'}
                          {@render accion(r, 'responder', 'Sí estuve', () => responder(r, true))}
                        {:else}
                          {@render accion(r, 'responder', 'No estuve', () => responder(r, false))}
                        {/if}
                      {/if}
                      {#if r.editable}
                        <a class="boton enlace" aria-describedby="registro-{r.id}-cual" href="#/registrar?editar={r.id}">
                          Editar
                        </a>
                        {@render accion(r, 'borrar', 'Borrar', () => borrar(r))}
                      {:else if r.es_mio && quienesFaltan(r).length > 0}
                        {@render accion(r, 'ampliar', 'Añadir a alguien', () => ampliar(r))}
                      {/if}
                    </div>
                  {/if}
                {/if}

                {#if fallos[r.id]}<p class="mensaje mensaje-error" role="alert">{fallos[r.id]}</p>{/if}
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  {/if}
</div>

<style>
  .mis-registros {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
    max-width: 40rem;
    padding: 24px 0 32px;
  }

  .encabezado {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    padding: 0 16px;
  }

  h1 {
    font-size: min(1.375rem, 8vw);
  }

  h2 {
    margin-bottom: 16px;
    padding: 0 16px;
    font-size: min(1.125rem, 7vw);
  }

  /* Los avisos vacíos no dejan hueco. */
  .aviso:empty {
    display: none;
  }

  .aviso,
  .suelto,
  .anios {
    padding: 0 16px;
  }

  .anios {
    display: grid;
    gap: 8px;
  }

  .mis-registros > :global(.estado) {
    padding-block: 0;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  section > ul > li {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    border-top: 2px solid var(--tinta);
  }

  section > ul > li:last-child {
    border-bottom: 2px solid var(--tinta);
  }

  .dia {
    padding-top: 16px;
    border-right: 2px solid var(--tinta);
    font-size: min(1.25rem, 32px);
    text-align: center;
  }

  .cuerpo {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    padding: 16px;
  }

  .nombre {
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .estado {
    font-weight: 700;
  }

  .enlace {
    text-align: center;
    text-decoration: none;
  }
</style>
