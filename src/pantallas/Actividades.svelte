<script lang="ts">
  import { onMount, tick } from 'svelte'
  import Estado from '../componentes/Estado.svelte'
  import Respuesta from '../componentes/Respuesta.svelte'
  import SelectorPuntos from '../componentes/SelectorPuntos.svelte'
  import { llamar } from '../lib/api'
  import { CATEGORIAS, TIPOS, categoria, enPuntos } from '../lib/categorias'
  import { ErrorApp } from '../lib/errores'
  import { plazo } from '../lib/fechas'
  import type { Actividad, Resultado, Votacion } from '../lib/tipos'

  interface Datos {
    hoy: string
    anio: number
    votaciones: Votacion[]
    catalogo: Actividad[]
    ultimas: Resultado[]
  }

  const OPCIONES = [
    { texto: 'Sí', valor: true },
    { texto: 'No', valor: false },
  ]
  const TIPOS_DE_PROPUESTA = { alta: 'Actividad nueva', cambio: 'Cambio de puntos', retirada: 'Retirada' }

  let datos = $state<Datos | null>(null)
  let cargando = $state(true)
  let errorDeCarga = $state<string | null>(null)
  /** Lo último que ha pasado; se enseña arriba y recibe el foco. */
  let aviso = $state<{ texto: string; error: boolean } | null>(null)
  let avisoEl = $state<HTMLElement>()
  /** El único formulario abierto del catálogo. */
  let abierto = $state<{ tipo: 'cambio' | 'retirada'; id: string } | null>(null)
  let puntos = $state<number | null>(null)
  let enviando = $state(false)
  let errorDeFormulario = $state<string | null>(null)
  /** La propuesta propia cuyo paso de retirada está abierto. */
  let retirando = $state<string | null>(null)
  /** Se enseña en la tarjeta y no en el paso, que puede haberse cerrado entretanto. */
  let errorDeRetirar = $state<{ id: string; texto: string } | null>(null)
  let abridorDeRetirada: HTMLElement | null = null
  let abridor: HTMLElement | null = null
  let peticiones = 0
  let ultimaCarga: Promise<Datos | null>

  const mensaje = (fallo: unknown) => (fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO')).mensaje
  const codigo = (fallo: unknown) => (fallo instanceof ErrorApp ? fallo.codigo : null)
  // Lo que se veía en el catálogo ya no es lo que hay: además de explicarlo, se vuelve a pedir.
  const DESFASE = new Set(['YA_HAY_PROPUESTA', 'NO_DISPONIBLE', 'NO_EXISTE'])

  // Las retiradas este año o antes ya no se pueden registrar.
  const vigentes = $derived(
    datos?.catalogo.filter((a) => a.retirada_desde === null || a.retirada_desde > datos!.anio) ?? [],
  )
  const grupos = $derived(
    CATEGORIAS.map((c) => ({ ...c, actividades: vigentes.filter((a) => a.categoria === c.id) })).filter(
      (c) => c.actividades.length > 0,
    ),
  )

  /**
   * Vuelve a pedirlo todo y devuelve lo recibido, o null si falla. Si entretanto se pide otra vez, vale la petición
   * más nueva, también para quien esperaba esta.
   */
  const cargar = () => (ultimaCarga = pedir(++peticiones))

  async function pedir(esta: number): Promise<Datos | null> {
    cargando = datos === null
    errorDeCarga = null
    try {
      const [temporada, votaciones, catalogo, ultimas] = await Promise.all([
        llamar<{ hoy: string; anio: number }>('estado_temporada'),
        llamar<Votacion[]>('votaciones_abiertas'),
        llamar<Actividad[]>('catalogo'),
        llamar<Resultado[]>('ultimas_votaciones'),
      ])
      if (esta !== peticiones) return ultimaCarga
      // Si desaparece una tarjeta, lo de debajo sube: que no quede un botón de confirmar donde se acaba de tocar.
      if (datos?.votaciones.some((v) => !votaciones.some((n) => n.id === v.id))) retirando = null
      datos = { hoy: temporada.hoy, anio: temporada.anio, votaciones, catalogo, ultimas }
      return datos
    } catch (fallo) {
      if (esta !== peticiones) return ultimaCarga
      errorDeCarga = mensaje(fallo)
      return null
    } finally {
      if (esta === peticiones) cargando = false
    }
  }

  async function avisar(texto: string, error = false) {
    aviso = { texto, error }
    await tick()
    avisoEl?.focus()
  }

  onMount(async () => {
    const propuesta = location.hash.endsWith('?propuesta=abierta')
    if (propuesta) history.replaceState(null, '', '#/actividades')
    await cargar()
    if (propuesta) await avisar('Propuesta abierta: ya cuenta tu sí.')
  })

  function resultadoDe(votacion: Votacion, nuevos: Datos): string {
    const r = nuevos.ultimas.find((u) => u.nombre === votacion.nombre && u.tipo === votacion.tipo)
    if (!r) return ''
    return ` «${r.nombre}»: ${r.aprobada ? 'aprobada' : 'rechazada'}, ${r.si} sí y ${r.no} no.`
  }

  /** Vuelve a cargar y, si la votación ya no está abierta, cuenta qué ha pasado. */
  async function recargarYContar(votacion: Votacion, contar: (nuevos: Datos) => string) {
    const nuevos = await cargar()
    if (nuevos && !nuevos.votaciones.some((v) => v.id === votacion.id)) await avisar(contar(nuevos))
  }

  /** Alguien la ha cerrado o la ha retirado entretanto. */
  async function explicar(votacion: Votacion, fallo: unknown) {
    if (codigo(fallo) === 'VOTACION_CERRADA') {
      await recargarYContar(votacion, (n) => 'La votación se cerró mientras tanto.' + resultadoDe(votacion, n))
    } else if (codigo(fallo) === 'NO_EXISTE') {
      // Sin resultado: si en las últimas hay otra igual, es de otra vez.
      const quien = votacion.es_mia ? 'Ya habías retirado' : 'Quien la propuso ha retirado'
      await recargarYContar(votacion, () => `${quien} «${votacion.nombre}».`)
    }
  }

  // El aviso de arriba no se quita al responder: todo lo de abajo subiría bajo el dedo.
  async function votar(votacion: Votacion, si: boolean | null) {
    try {
      await llamar('votar', { p_propuesta: votacion.id, p_si: si })
    } catch (fallo) {
      await explicar(votacion, fallo)
      throw fallo
    }
    await recargarYContar(votacion, (n) => 'Se ha cerrado la votación.' + resultadoDe(votacion, n))
  }

  /** Primer paso: no cambia nada. Se abre debajo del botón que lo pide, así que confirmar no aparece bajo el dedo. */
  async function abrirRetirada(evento: Event, votacion: Votacion) {
    if (enviando || retirando === votacion.id) return
    const boton = evento.currentTarget as HTMLElement
    abridorDeRetirada = boton
    retirando = votacion.id
    errorDeRetirar = null
    await tick()
    const paso = document.getElementById(`retirar-${votacion.id}`)
    // Si no se ve entero (la barra tapa abajo), la tarjeta sube al principio, salvo que con eso el botón de confirmar
    // acabara donde se acaba de tocar.
    if (paso && paso.getBoundingClientRect().bottom > innerHeight - 96) {
      const dedo = boton.getBoundingClientRect()
      const antes = scrollY
      boton.closest('li')?.scrollIntoView?.()
      const confirmar = paso.querySelector('[type=submit]')!.getBoundingClientRect()
      if (confirmar.top < dedo.bottom && confirmar.bottom > dedo.top) scrollTo(scrollX, antes)
    }
    paso?.querySelector('p')?.focus({ preventScroll: true })
  }

  async function cancelarRetirada() {
    if (enviando) return
    retirando = null
    errorDeRetirar = null
    await tick()
    abridorDeRetirada?.focus()
  }

  function conEscape(evento: KeyboardEvent) {
    if (evento.key === 'Escape' && retirando) void cancelarRetirada()
  }

  async function retirarPropuesta(evento: SubmitEvent, votacion: Votacion) {
    evento.preventDefault()
    if (enviando) return
    enviando = true
    errorDeRetirar = null
    try {
      await llamar('retirar_propuesta', { p_propuesta: votacion.id })
      retirando = null
      await cargar()
      await avisar('Propuesta retirada.')
    } catch (fallo) {
      errorDeRetirar = { id: votacion.id, texto: mensaje(fallo) }
      await explicar(votacion, fallo)
    } finally {
      enviando = false
    }
  }

  function loQueSePierde(v: Votacion) {
    if (v.han_votado === 0) return 'Todavía no hay votos.'
    if (v.han_votado > 1) return `Se perderán los ${v.han_votado} votos.`
    return v.mi_voto === null ? 'Se perderá el voto que lleva.' : 'Solo has votado tú: se perderá tu voto.'
  }

  function abrir(evento: Event, tipo: 'cambio' | 'retirada', id: string) {
    if (enviando) return
    abridor = evento.currentTarget as HTMLElement
    abierto = { tipo, id }
    puntos = null
    errorDeFormulario = null
    aviso = null
  }

  async function cerrar() {
    abierto = null
    await tick()
    abridor?.focus()
  }

  async function proponer(evento: SubmitEvent) {
    evento.preventDefault()
    if (enviando || !abierto) return
    const { tipo, id } = abierto
    enviando = true
    errorDeFormulario = null
    try {
      if (tipo === 'cambio') await llamar('proponer_cambio', { p_actividad: id, p_puntos: puntos })
      else await llamar('proponer_retirada', { p_actividad: id })
      abierto = null
      await cargar()
      await avisar('Propuesta abierta: ya cuenta tu sí.')
    } catch (fallo) {
      errorDeFormulario = mensaje(fallo)
      const nombre = vigentes.find((a) => a.id === id)?.nombre
      if (DESFASE.has(codigo(fallo) ?? '')) await cargar()
      // Sin formulario donde decirlo, porque se ha cerrado o la actividad ya no está, se dice arriba.
      if (!abierto || !vigentes.some((a) => a.id === id)) {
        abierto = null
        await avisar(`${nombre}. ${mensaje(fallo)}`, true)
      }
    } finally {
      enviando = false
    }
  }

  function pregunta(v: Votacion) {
    if (v.tipo === 'alta') return `¿Añadimos ${v.nombre}?`
    if (v.tipo === 'cambio') return `¿Cambiamos ${v.nombre} a ${enPuntos(v.puntos!)}?`
    return `¿Retiramos ${v.nombre}?`
  }

  function detalle(v: Votacion, hoy: string) {
    const tipo = TIPOS.find((t) => t.id === v.tipo_actividad)!.nombre.toLowerCase()
    const que = {
      alta: `${categoria(v.categoria).nombre}, ${tipo}, ${enPuntos(v.puntos!)}.`,
      cambio: `Pasaría de ${v.puntos_antes} a ${enPuntos(v.puntos!)}.`,
      retirada: 'Dejaría de poder registrarse.',
    }[v.tipo]
    const cuando = v.tipo === 'alta' ? '' : ' Se aplicaría desde el 1 de enero.'
    const quien = v.es_mia ? 'La propones tú.' : `La propone ${v.autor}.`
    const ultima =
      v.mi_voto === null && v.han_votado === v.activas - 1
        ? ' Eres la última persona en votar: al responder se cierra.'
        : ''
    return `${que}${cuando} ${quien} Han votado ${v.han_votado} de ${v.activas}. ${plazo(v.vence_en, hoy)}${ultima}`
  }

  const enfocar = (elemento: HTMLElement) => elemento.focus()
</script>

<div class="actividades">
  <div class="encabezado">
    <h1 class="titular">Actividades</h1>
    <a class={['boton', 'enlace', { 'boton-principal': datos && !vigentes.length && !datos.votaciones.length }]} href="#/proponer">
      Proponer actividad
    </a>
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
    <section aria-labelledby="abiertas">
      <h2 class="titular" id="abiertas">Votaciones abiertas</h2>
      {#if datos.votaciones.length === 0}
        <p class="suelto">No hay votaciones abiertas.</p>
      {/if}
      <ul>
        {#each datos.votaciones as v (v.id)}
          <li class="votacion">
            <!-- Retirar va arriba: nada de lo que cambia al responder puede dejarlo donde estaban las respuestas. -->
            <div class="franja" style:background={categoria(v.categoria).color}>
              <p>{categoria(v.categoria).nombre} · {TIPOS_DE_PROPUESTA[v.tipo]}</p>
              {#if v.es_mia}
                <button
                  type="button"
                  class="boton"
                  aria-expanded={retirando === v.id}
                  onclick={(e) => abrirRetirada(e, v)}
                  onkeydown={conEscape}>Retirar propuesta</button
                >
              {/if}
            </div>
            {#if retirando === v.id}
              <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Escape, desde cualquiera de sus botones) -->
              <form
                id="retirar-{v.id}"
                class="formulario paso"
                aria-label="Retirar la propuesta de {v.nombre}"
                onsubmit={(e) => retirarPropuesta(e, v)}
                onkeydown={conEscape}
              >
                <p class="nota" tabindex="-1">Se borrará la propuesta. {loQueSePierde(v)} No se puede deshacer.</p>
                <div class="botones">
                  <button type="submit" class="boton boton-principal" aria-disabled={enviando}>
                    {enviando ? 'Enviando…' : 'Sí, retirarla'}
                  </button>
                  <button type="button" class="boton" aria-disabled={enviando} onclick={cancelarRetirada}>Cancelar</button>
                </div>
              </form>
            {/if}
            {#if errorDeRetirar?.id === v.id}
              <p class="mensaje mensaje-error fallo" role="alert">{errorDeRetirar.texto}</p>
            {/if}
            <div class="cuerpo">
              <Respuesta
                titulo={pregunta(v)}
                detalle={detalle(v, datos.hoy)}
                opciones={OPCIONES}
                respuesta={v.mi_voto}
                responder={(si) => votar(v, si)}
              />
            </div>
          </li>
        {/each}
      </ul>
    </section>

    <section aria-labelledby="catalogo">
      <h2 class="titular" id="catalogo">Catálogo</h2>
      {#if vigentes.length === 0}
        <p class="suelto">Aún no hay actividades. Propón la primera</p>
      {/if}
      {#each grupos as grupo (grupo.id)}
        <h3 class="franja" style:background={grupo.color}>{grupo.nombre}</h3>
        <ul>
          {#each grupo.actividades as a (a.id)}
            <li class="actividad" aria-label={a.nombre}>
              <p class="nombre">{a.nombre}</p>
              <p>{TIPOS.find((t) => t.id === a.tipo)!.nombre} · {enPuntos(a.puntos)}</p>
              {#if a.retirada_desde !== null}
                <p><strong>Se retira en enero de {a.retirada_desde}.</strong></p>
              {:else if a.puntos_proximo_anio !== a.puntos}
                <p><strong>Desde enero de {datos.anio + 1} valdrá {a.puntos_proximo_anio}.</strong></p>
              {/if}

              <div class="botones">
                <a class="boton boton-azul enlace" href="#/registrar?actividad={a.id}">
                  Registrar <span class="oculto">{a.nombre}</span>
                </a>
                <!-- De una que ya se va a retirar no se puede proponer nada más. -->
                {#if a.retirada_desde === null}
                  <button type="button" class="boton" onclick={(e) => abrir(e, 'cambio', a.id)}>
                    Cambiar puntos <span class="oculto">de {a.nombre}</span>
                  </button>
                  <button type="button" class="boton" onclick={(e) => abrir(e, 'retirada', a.id)}>
                    Retirar <span class="oculto">{a.nombre}</span>
                  </button>
                {/if}
              </div>

              {#if abierto?.id === a.id}
                <form
                  class="formulario"
                  aria-label={abierto.tipo === 'cambio' ? `Cambiar los puntos de ${a.nombre}` : `Retirar ${a.nombre}`}
                  onsubmit={proponer}
                >
                  <p class="nota" tabindex="-1" {@attach enfocar}>
                    {abierto.tipo === 'cambio'
                      ? 'Se vota. Si se aprueba, el nuevo valor se aplica a partir del próximo 1 de enero.'
                      : 'Se vota. Si se aprueba, deja de poder registrarse a partir del próximo 1 de enero.'}
                  </p>
                  {#if abierto.tipo === 'cambio'}<SelectorPuntos bind:valor={puntos} />{/if}
                  {#if errorDeFormulario}<p class="mensaje mensaje-error" role="alert">{errorDeFormulario}</p>{/if}
                  <div class="botones">
                    <button type="submit" class="boton boton-principal" aria-disabled={enviando}>
                      {enviando ? 'Enviando…' : abierto.tipo === 'cambio' ? 'Proponer cambio' : 'Proponer retirada'}
                    </button>
                    <button type="button" class="boton" onclick={cerrar}>Cancelar</button>
                  </div>
                </form>
              {/if}
            </li>
          {/each}
        </ul>
      {/each}
    </section>

    {#if datos.ultimas.length > 0}
      <section aria-labelledby="ultimas">
        <h2 class="titular" id="ultimas">Últimas votaciones</h2>
        <ul aria-labelledby="ultimas">
          {#each datos.ultimas as r, i (i)}
            <li class="actividad">
              <p class="nombre">{r.nombre}</p>
              <p>
                {TIPOS_DE_PROPUESTA[r.tipo]}. {r.aprobada ? '✓ Aprobada' : '✗ Rechazada'}: {r.si} sí, {r.no} no.
              </p>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/if}
</div>

<style>
  .actividades {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 32px;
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

  .aviso {
    padding: 0 16px;
  }

  .actividades > :global(.estado) {
    padding-block: 0;
  }

  .suelto {
    padding: 0 16px;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .franja {
    padding: 8px 16px;
    border-top: 2px solid var(--tinta);
    font-size: 1rem;
    font-weight: 700;
  }

  .cuerpo,
  .actividad {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    padding: 16px;
    border-top: 2px solid var(--tinta);
  }

  /* Si la tarjeta de arriba encoge al deshacer, el botón de retirar de esta no llega donde estaba «Deshacer». */
  .votacion + .votacion {
    margin-top: 32px;
  }

  div.franja {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }

  .paso {
    padding: 16px;
    border-top: 2px solid var(--tinta);
  }

  /* A la vista, los botones van primero: así confirmar queda pegado al de arriba y no llega donde estaban las
     respuestas, que van debajo de la pregunta. Se sigue leyendo antes lo que se pierde. */
  .paso .botones {
    order: -1;
    margin-bottom: 8px;
  }

  .fallo {
    margin: 16px;
  }

  .nombre {
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1.25;
  }

  .enlace {
    text-align: center;
    text-decoration: none;
  }
</style>
