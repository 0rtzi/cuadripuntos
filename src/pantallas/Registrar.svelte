<!-- Apuntar algo nuevo, con «?actividad=<id>» si ya se sabe qué, o corregir un registro propio con «?editar=<id>». -->
<script lang="ts">
  import { onMount, tick } from 'svelte'
  import Estado from '../componentes/Estado.svelte'
  import SelectorPersonas from '../componentes/SelectorPersonas.svelte'
  import { llamar } from '../lib/api'
  import { categoria } from '../lib/categorias'
  import { ErrorApp, mensajeDe } from '../lib/errores'
  import { anioDe, ayer, fechaLarga } from '../lib/fechas'
  import { crearPausa } from '../lib/pausa.svelte'
  import { recontar } from '../lib/pendientes.svelte'
  import { ir, ruta } from '../lib/ruta.svelte'
  import { sesion } from '../lib/sesion.svelte'
  import { enumerar, sinTildes } from '../lib/textos'
  import type { Actividad, Pendiente, Persona, Registro, Temporada, Votacion } from '../lib/tipos'

  const PRIMERA_TEMPORADA = 2027
  const RECIENTES = 5
  // Lo que había en pantalla ya no es lo que hay en el servidor.
  const DESFASE = new Set([
    'FECHA_NO_VALIDA', 'FECHA_FUTURA', 'ANIO_CERRADO', 'ANTES_DE_APROBARSE', 'NO_DISPONIBLE', 'NO_EXISTE',
    'PERSONA_NO_VALIDA',
  ])
  // Con esto, el registro que se está editando ya no se puede editar.
  const SIN_EDICION = new Set(['YA_CONFIRMADO', 'NO_PARTICIPAS', 'ANIO_CERRADO'])

  const parametros = new URLSearchParams(ruta.consulta)
  // La pantalla se monta de nuevo si cambia.
  const editar = parametros.get('editar')
  /** La actividad con la que se llega: se elige al cargar y, desde entonces, ya no cuenta. */
  let porElegir = parametros.get('actividad')

  let temporada = $state<Temporada | null>(null)
  let catalogo = $state<Actividad[]>([])
  let activas = $state<Persona[]>([])
  let recientes = $state<string[]>([])
  /** Solo se mira si el catálogo está vacío. Null es que no se sabe. */
  let hayVotaciones = $state<boolean | null>(null)
  let cargando = $state(true)
  let errorDeCarga = $state<string | null>(null)
  /** Por qué no se puede editar lo que se pedía. */
  let sinEdicion = $state<string | null>(null)
  let peticiones = 0

  /** El registro que se corrige, como estaba al abrirlo. */
  let original = $state<Registro | null>(null)
  /** La que va primero porque ya venía elegida. */
  let inicial = $state<string | null>(null)
  let actividadId = $state<string | null>(null)
  let con = $state<string[]>([])
  let cuando = $state<'hoy' | 'ayer' | 'otro'>('hoy')
  let otroDia = $state('')
  /** Si no se ha tocado el día, «Hoy» sigue al servidor aunque pase la medianoche. */
  let diaTocado = false
  let busqueda = $state('')
  let verTodas = $state(false)

  let enviando = $state(false)
  let error = $state<string | null>(null)
  let aviso = $state('')
  let resultado = $state<{ texto: string; id: string | null } | null>(null)
  let pregunta = $state<{ id: string; actividad: string; fecha: string; titulo: string; detalle: string } | null>(null)
  let destacado = $state<HTMLElement>()
  let boton = $state<HTMLElement>()
  let montada = true
  const pausa = crearPausa()

  const comoError = (fallo: unknown) => (fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO'))

  const hoy = $derived(temporada?.hoy ?? '')
  const primerDia = $derived(temporada ? `${temporada.margen_anio ?? temporada.anio}-01-01` : '')
  const hayAyer = $derived(hoy !== '' && ayer(hoy) >= primerDia)
  /** Vacía mientras no se elija «Otro día». */
  const fecha = $derived(cuando === 'hoy' ? hoy : cuando === 'ayer' ? ayer(hoy) : otroDia)
  const fechaValida = $derived(fecha >= primerDia && fecha <= hoy)

  // Como en la base de datos: lo aprobado en 2027 o antes vale para todo 2027; lo demás, desde el día de su aprobación.
  const retirada = (a: Actividad, dia: string) => a.retirada_desde !== null && a.retirada_desde <= anioDe(dia)
  const sinAprobar = (a: Actividad, dia: string) => anioDe(a.aprobada_el) > PRIMERA_TEMPORADA && dia < a.aprobada_el

  // En el margen de enero dos actividades pueden llamarse igual, pero solo una vale para cada día.
  const diaDeReferencia = $derived(fechaValida ? fecha : hoy)
  const disponibles = $derived(
    catalogo.filter((a) => !retirada(a, diaDeReferencia) && !sinAprobar(a, diaDeReferencia)),
  )
  const primeras = $derived(
    [...new Set([inicial, ...recientes])]
      .flatMap((id) => disponibles.find((a) => a.id === id) ?? [])
      .slice(0, RECIENTES),
  )
  const resto = $derived(disponibles.filter((a) => !primeras.includes(a)))
  const visibles = $derived(
    sinTildes(busqueda)
      ? disponibles.filter((a) => sinTildes(a.nombre).includes(sinTildes(busqueda)))
      : verTodas || primeras.length === 0
        ? [...primeras, ...resto]
        : primeras,
  )
  const elegida = $derived(catalogo.find((a) => a.id === actividadId))
  const compartida = $derived(elegida?.tipo === 'compartida')

  // Quien está en el registro sigue pudiendo estar, aunque ya no tenga acceso: solo sale si se le quita.
  const personas = $derived(
    [
      ...activas.filter((p) => p.id !== sesion.perfil?.id),
      ...(original?.personas ?? [])
        .filter((p) => !activas.some((a) => a.id === p.id))
        .map((p) => ({ id: p.id, nombre: p.nombre, inicial: p.nombre.charAt(0).toUpperCase(), color: '#d9d5e6' })),
    ].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
  )
  const elegidas = $derived(compartida ? personas.filter((p) => con.includes(p.id)) : [])

  const conflicto = $derived.by(() => {
    if (!elegida || !fechaValida) return null
    const salida = 'Elige otra actividad u otro día.'
    if (retirada(elegida, fecha)) {
      return `«${elegida.nombre}» se retiró en enero de ${elegida.retirada_desde}: solo vale para días anteriores. ${salida}`
    }
    if (sinAprobar(elegida, fecha)) {
      return `«${elegida.nombre}» se aprobó el ${fechaLarga(elegida.aprobada_el)}: solo vale desde ese día. ${salida}`
    }
    return null
  })
  const resumen = $derived.by(() => {
    if (!elegida) return ''
    const conQuien = elegidas.length > 0 ? ` con ${enumerar(elegidas.map((p) => p.nombre))}` : ''
    return `${elegida.nombre}${conQuien}${fechaValida ? `, ${fechaLarga(fecha)}` : ''}.`
  })

  /** Lo que cambia para otros, o para mí, al guardar. */
  const consecuencias = $derived.by(() => {
    if (!original || !elegida) return []
    const textos: string[] = []
    const quedan = original.personas.filter((p) => elegidas.some((e) => e.id === p.id))
    if (!compartida && original.personas.length > 0) {
      const nombres = original.personas.map((p) => p.nombre)
      textos.push(
        `Es individual: ${enumerar(nombres)} ${nombres.length === 1 ? 'dejará' : 'dejarán'} de estar en este registro.`,
      )
    }
    if (original.actividad === actividadId && original.fecha === fecha) return textos
    const respondieron = quedan.filter((p) => p.estado !== 'sin_responder').map((p) => p.nombre)
    if (respondieron.length > 0) {
      textos.push(
        `Al cambiar la actividad o el día, ${enumerar(respondieron)} ${respondieron.length === 1 ? 'tendrá' : 'tendrán'} que volver a contestar.`,
      )
    }
    if (original.mi_estado === 'no_estuvo') textos.push('Dijiste que no estuviste: al guardar contará que sí.')
    if (original.mi_estado === 'sin_responder') textos.push('No habías dicho si estuviste: al guardar contará que sí.')
    return textos
  })

  // La pregunta es sobre una actividad y un día: si se cambian, ya no viene a cuento.
  const preguntaVigente = $derived(
    pregunta && pregunta.actividad === actividadId && pregunta.fecha === fecha ? pregunta : null,
  )

  function fijarFecha(dia: string) {
    cuando = dia === hoy ? 'hoy' : hayAyer && dia === ayer(hoy) ? 'ayer' : 'otro'
    otroDia = cuando === 'otro' ? dia : ''
  }

  const usadas = (registros: Registro[]) => [
    ...new Set(registros.filter((r) => r.mi_estado === 'confirmada').map((r) => r.actividad)),
  ]

  const pedirDatos = () =>
    Promise.all([
      llamar<Temporada>('estado_temporada'),
      llamar<Actividad[]>('catalogo'),
      llamar<Persona[]>('personas_activas'),
    ])

  function poner([nueva, actividades, gente]: Awaited<ReturnType<typeof pedirDatos>>) {
    ponerTemporada(nueva)
    catalogo = actividades
    activas = gente
    con = con.filter((id) => personas.some((p) => p.id === id))
  }

  /** El día que se había elegido sigue siendo el mismo aunque cambie el de hoy. */
  function ponerTemporada(nueva: Temporada) {
    const antes = fecha
    temporada = nueva
    if (diaTocado) fijarFecha(antes)
  }

  async function cargar() {
    const esta = ++peticiones
    cargando = true
    errorDeCarga = null
    try {
      const datos = await pedirDatos()
      const { anio } = datos[0]
      let registros = await llamar<Registro[]>('mis_registros', { p_anio: anio })
      const faltan = usadas(registros).length < RECIENTES || (editar && !registros.some((r) => r.id === editar))
      if (faltan && anio > PRIMERA_TEMPORADA) {
        registros = [...registros, ...(await llamar<Registro[]>('mis_registros', { p_anio: anio - 1 }))]
      }
      const votaciones =
        datos[1].length === 0 ? await llamar<Votacion[]>('votaciones_abiertas').catch(() => null) : null
      if (esta !== peticiones) return
      poner(datos)
      recientes = usadas(registros)
      hayVotaciones = votaciones && votaciones.length > 0
      if (editar) abrir(registros.find((r) => r.id === editar))
      else preelegir()
    } catch (fallo) {
      if (esta === peticiones) errorDeCarga = comoError(fallo).mensaje
    } finally {
      if (esta === peticiones) cargando = false
    }
  }

  function abrir(registro: Registro | undefined) {
    if (!registro) sinEdicion = 'Ese registro ya no está entre lo que has apuntado.'
    else if (registro.fecha < primerDia) sinEdicion = mensajeDe('ANIO_CERRADO')
    else if (!registro.editable) sinEdicion = mensajeDe(registro.es_mio ? 'YA_CONFIRMADO' : 'NO_ES_TUYA')
    else {
      original = registro
      inicial = actividadId = registro.actividad
      con = registro.personas.map((p) => p.id)
      diaTocado = true
      fijarFecha(registro.fecha)
    }
  }

  function preelegir() {
    const id = porElegir
    if (id === null) return
    porElegir = null
    if (catalogo.some((a) => a.id === id)) inicial = actividadId = id
    else error = 'Esa actividad ya no se puede registrar. Elige otra.'
  }

  /** Vuelve a pedir lo que puede haber cambiado, sin tocar lo elegido. Si falla, se queda lo que había. */
  async function actualizar() {
    const esta = ++peticiones
    const datos = await pedirDatos().catch(() => null)
    if (datos && esta === peticiones) poner(datos)
  }

  /** Al volver a una página que se quedó abierta puede ser ya otro día. */
  async function mirarElDia() {
    if (document.visibilityState !== 'visible' || cargando || !temporada) return
    const nueva = await llamar<Temporada>('estado_temporada').catch(() => null)
    if (nueva && !enviando) ponerTemporada(nueva)
  }

  onMount(() => {
    // Sin ella en la dirección, «Registrar» de la barra no cambia de página y «atrás» vuelve a donde se estaba.
    if (porElegir !== null) history.replaceState(null, '', '#/registrar')
    void cargar()
    return () => {
      montada = false
    }
  })

  async function destacar() {
    await tick()
    destacado?.focus({ preventScroll: true })
    // Con sus botones debajo, que si no quedarían tras la barra de abajo.
    destacado?.scrollIntoView?.({ block: 'center' })
  }

  async function guardar(evento: SubmitEvent) {
    evento.preventDefault()
    if (enviando || preguntaVigente || conflicto || pausa.activa()) return
    aviso = ''
    if (!elegida) error = 'Elige qué has hecho.'
    else if (compartida && elegidas.length === 0) error = mensajeDe('FALTA_GENTE')
    else if (!fechaValida) error = `Elige un día entre el ${fechaLarga(primerDia)} de ${anioDe(primerDia)} y hoy.`
    else await enviar({ p_actividad: elegida.id, p_fecha: fecha, p_con: elegidas.map((p) => p.id) })
  }

  async function enviar(datos: { p_actividad: string; p_fecha: string; p_con: string[] }) {
    enviando = true
    error = null
    try {
      if (original) {
        await llamar('editar_registro', { p_registro: original.id, ...datos })
        // Si entretanto se ha ido a otra pantalla, no se le saca de ella.
        if (montada) volverALaLista('guardado', datos.p_fecha)
        return
      }
      const { id, falta } = await llamar<{ id: string; falta: string[] }>('registrar', datos)
      await terminar(
        falta.length === 0
          ? 'Apuntado. Ya puntúa.'
          : `Apuntado. Falta que ${falta.length === 1 ? 'confirme' : 'confirmen'} ${enumerar(falta)}.`,
        id,
      )
    } catch (fallo) {
      const { codigo, mensaje, detalle } = comoError(fallo)
      if (codigo === 'YA_PENDIENTE' && detalle) await preguntar(detalle, datos.p_actividad, datos.p_fecha)
      else if (original && SIN_EDICION.has(codigo)) {
        if (montada) volverALaLista(codigo, original.fecha)
      } else {
        // Al crear, puede haberse perdido solo la respuesta. Repetirlo es seguro: cada actividad cuenta una vez al día.
        error =
          codigo === 'SIN_CONEXION' && !original
            ? 'No hay conexión, así que puede que ya esté apuntado. Vuelve a intentarlo: no se duplicará.'
            : mensaje
        if (DESFASE.has(codigo)) void actualizar()
      }
    } finally {
      enviando = false
    }
  }

  const volverALaLista = (motivo: string, dia: string) => ir(`#/mis-registros?aviso=${motivo}&anio=${anioDe(dia)}`)

  async function terminar(texto: string, id: string | null) {
    resultado = { texto, id }
    pregunta = null
    error = null
    pausa.empezar()
    await destacar()
  }

  /** Ya hay un registro igual esperando mi respuesta: se ofrece contestar a ese. */
  async function preguntar(id: string, actividad: string, dia: string) {
    // Sin conexión no se sabe de quién es, pero se puede preguntar igual.
    const lista = await llamar<Pendiente[]>('pendientes').catch(() => null)
    const pendiente = lista?.find((p) => p.registro === id)
    if (lista && (!pendiente || pendiente.actividad !== actividad || pendiente.fecha !== dia)) {
      error = 'Lo que ya había apuntado ha cambiado mientras tanto. Vuelve a intentarlo.'
      return
    }
    const mio = pendiente?.creado_por === sesion.perfil?.nombre
    const quien = mio ? 'Ya lo tenías apuntado.' : `${pendiente?.creado_por ?? 'Alguien'} ya lo apuntó.`
    pregunta = {
      id,
      actividad,
      fecha: dia,
      titulo: `${quien} ¿Es lo mismo?`,
      detalle: pendiente
        ? `${pendiente.nombre} con ${enumerar(pendiente.personas.map((p) => p.nombre))}, ${fechaLarga(dia)}.`
        : '',
    }
    pausa.empezar()
    await destacar()
  }

  async function esLoMismo() {
    if (enviando || pausa.activa() || !preguntaVigente) return
    const { id, actividad, fecha: dia } = preguntaVigente
    enviando = true
    error = null
    try {
      await llamar('responder', { p_registro: id, p_estuve: true, p_actividad: actividad, p_fecha: dia })
      await terminar(
        original
          ? 'Confirmado. Lo que estabas cambiando sigue como estaba: si sobra, bórralo en «Lo que has apuntado».'
          : 'Confirmado. No hace falta apuntarlo otra vez.',
        null,
      )
    } catch (fallo) {
      const { codigo, mensaje } = comoError(fallo)
      error = mensaje
      if (codigo === 'HA_CAMBIADO' || codigo === 'NO_PARTICIPAS') pregunta = null
    } finally {
      enviando = false
      void recontar()
    }
  }

  async function esOtraCosa() {
    if (enviando || pausa.activa()) return
    pregunta = null
    error = 'Entonces busca el otro en «Lo que has apuntado», contesta «No estuve» y vuelve a apuntar este.'
    pausa.empezar()
    await tick()
    boton?.focus()
  }

  async function deshacer() {
    if (enviando || pausa.activa() || !resultado?.id) return
    enviando = true
    error = null
    try {
      await llamar('borrar_registro', { p_registro: resultado.id })
      await deshecho()
    } catch (fallo) {
      const { codigo, mensaje } = comoError(fallo)
      // Un intento anterior sí llegó, aunque se perdiera la respuesta.
      if (codigo === 'NO_PARTICIPAS') await deshecho()
      else if (codigo === 'SIN_CONEXION') error = 'No hay conexión, así que puede que siga apuntado. Vuelve a intentarlo.'
      else {
        error = `No se ha deshecho. ${mensaje}`
        if (codigo === 'YA_CONFIRMADO' && resultado) resultado = { texto: 'Apuntado.', id: null }
      }
    } finally {
      enviando = false
    }
  }

  async function deshecho() {
    resultado = null
    aviso = 'Deshecho: no se ha apuntado nada.'
    pausa.empezar()
    await destacar()
  }

  function otra() {
    if (enviando || pausa.activa()) return
    resultado = null
    inicial = actividadId = null
    con = []
    cuando = 'hoy'
    otroDia = ''
    diaTocado = false
    busqueda = ''
    verTodas = false
    error = null
    void cargar()
  }

  /**
   * «Registrar» de la barra lleva a esta misma dirección, así que el navegador no hace nada. Con un resultado en pantalla,
   * empieza otro registro; un formulario a medias se queda como está.
   */
  function alPulsar(evento: MouseEvent) {
    const enlace = (evento.target as Element).closest?.('a[href="#/registrar"]')
    const enOtraPestana = evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.altKey
    if (enlace && !enOtraPestana && resultado && !editar) otra()
  }

  /** Intro en el buscador del móvil no puede apuntar nada. */
  function sinEnviar(evento: KeyboardEvent) {
    if (evento.key === 'Enter') evento.preventDefault()
  }
</script>

<svelte:document onvisibilitychange={mirarElDia} onclick={alPulsar} />

<div class="registrar">
  <div class="encabezado">
    <h1 class="titular">{editar ? 'Editar registro' : 'Registrar'}</h1>
    {#if !resultado}<a href="#/mis-registros">Lo que has apuntado</a>{/if}
  </div>

  <!-- Siempre presente: así el lector de pantalla anuncia el cambio. -->
  <div role="status" class="aviso">
    {#if resultado}
      <p class="mensaje mensaje-hecho resultado" tabindex="-1" bind:this={destacado}>{resultado.texto}</p>
    {:else if aviso}
      <p class="mensaje mensaje-hecho" tabindex="-1" bind:this={destacado}>{aviso}</p>
    {/if}
  </div>

  {#if resultado}
    {#if error}<p class="mensaje mensaje-error" role="alert">{error}</p>{/if}
    <div class="botones">
      {#if resultado.id}
        <button type="button" class="boton" aria-disabled={enviando} onclick={deshacer}>
          {enviando ? 'Deshaciendo…' : 'Deshacer'}
        </button>
      {/if}
      <a class="boton enlace" href="#/mis-registros">Lo que has apuntado</a>
      {#if !editar}<button type="button" class="boton" onclick={otra}>Apuntar otra cosa</button>{/if}
    </div>
  {:else if cargando || errorDeCarga}
    <Estado {cargando} error={errorDeCarga} reintentar={cargar} />
  {:else if sinEdicion}
    <p class="mensaje mensaje-error" role="alert">{sinEdicion}</p>
  {:else if hoy < primerDia}
    <p>Aún no se puede apuntar nada. Se empieza el {fechaLarga(primerDia)} de {anioDe(primerDia)}: ve calentando.</p>
  {:else if catalogo.length === 0}
    <p>
      Aún no hay actividades aprobadas.
      {#if hayVotaciones}Vota las que están abiertas o propón otra.{:else if hayVotaciones === false}Propón la primera.{/if}
      {#if temporada?.anio === PRIMERA_TEMPORADA}
        Cuando se {hayVotaciones === false ? 'apruebe' : 'aprueben'} podrás apuntar también lo que ya hayas hecho en {PRIMERA_TEMPORADA}.
      {/if}
    </p>
    {#if hayVotaciones === false}
      <a class="boton boton-principal enlace" href="#/proponer">Proponer la primera</a>
    {:else}
      <a class="boton boton-principal enlace" href="#/actividades">Ir a Actividades</a>
    {/if}
  {:else}
    <form
      class="formulario"
      novalidate
      aria-label={original ? 'Editar registro' : 'Registrar'}
      onsubmit={guardar}
      onchange={() => (error = null)}
    >
      <fieldset class="opciones-marcables">
        <legend>¿Qué has hecho?</legend>
        <label for="buscar" class="oculto">Buscar actividad</label>
        <input
          id="buscar"
          type="search"
          placeholder="Buscar"
          autocomplete="off"
          enterkeyhint="done"
          bind:value={busqueda}
          onkeydown={sinEnviar}
        />
        {#if temporada?.margen_anio}
          <p class="nota">Para algo de {temporada.margen_anio}, elige primero el día.</p>
        {/if}
        <div class="actividades">
          {#each visibles as a (a.id)}
            <label class="marcable">
              <input type="radio" class="oculto" name="actividad" value={a.id} bind:group={actividadId} />
              <span class="muestra" style:background={categoria(a.categoria).color} aria-hidden="true"></span>
              <span class="nombre">{a.nombre}</span>
            </label>
          {/each}
        </div>
        {#if visibles.length === 0}
          <p class="nota">No hay ninguna actividad así para ese día.</p>
          <a class="boton enlace" href="#/proponer">Proponer actividad</a>
        {:else if !sinTildes(busqueda) && !verTodas && primeras.length > 0 && resto.length > 0}
          <button type="button" class="boton todas" onclick={() => (verTodas = true)}>Ver todas las actividades</button>
        {/if}
      </fieldset>

      {#if compartida}<SelectorPersonas titulo="¿Con quién?" {personas} bind:elegidas={con} />{/if}

      <fieldset class="opciones-marcables">
        <legend>¿Cuándo?</legend>
        <div class="dias">
          <label class="marcable">
            <input
              type="radio"
              class="oculto"
              name="cuando"
              value="hoy"
              bind:group={cuando}
              onclick={() => (diaTocado = true)}
            />
            <span>Hoy <span class="dia">{fechaLarga(hoy)}</span></span>
          </label>
          {#if hayAyer}
            <label class="marcable">
              <input
                type="radio"
                class="oculto"
                name="cuando"
                value="ayer"
                bind:group={cuando}
                onclick={() => (diaTocado = true)}
              />
              <span>Ayer <span class="dia">{fechaLarga(ayer(hoy))}</span></span>
            </label>
          {/if}
          <label class="marcable">
            <input
              type="radio"
              class="oculto"
              name="cuando"
              value="otro"
              bind:group={cuando}
              onclick={() => (diaTocado = true)}
            />
            Otro día
          </label>
        </div>
        {#if cuando === 'otro'}
          <label for="dia" class="que-dia">Qué día</label>
          <input id="dia" type="date" min={primerDia} max={hoy} bind:value={otroDia} />
        {/if}
      </fieldset>

      {#each consecuencias as texto (texto)}<p class="mensaje">{texto}</p>{/each}

      {#if conflicto}
        <p class="mensaje mensaje-error" role="alert">{conflicto}</p>
      {:else if resumen}
        <p class="resumen">{resumen}</p>
      {/if}
      {#if error}<p class="mensaje mensaje-error" role="alert">{error}</p>{/if}

      {#if preguntaVigente}
        <div class="mensaje pregunta" role="group" aria-labelledby="pregunta">
          <p id="pregunta" tabindex="-1" bind:this={destacado}>{preguntaVigente.titulo}</p>
          {#if preguntaVigente.detalle}<p class="detalle">{preguntaVigente.detalle}</p>{/if}
          <div class="botones">
            <button type="button" class="boton boton-principal" aria-disabled={enviando} onclick={esLoMismo}>
              {enviando ? 'Enviando…' : 'Sí, es lo mismo'}
            </button>
            <button type="button" class="boton" aria-disabled={enviando} onclick={esOtraCosa}>No, es otra cosa</button>
          </div>
        </div>
      {:else}
        <div class="botones">
          <button type="submit" class="boton boton-azul enviar" aria-disabled={enviando} bind:this={boton}>
            {enviando ? 'Enviando…' : original ? 'Guardar cambios' : 'Registrar'}
          </button>
          {#if original}
            <a class="boton enlace" href="#/mis-registros?anio={anioDe(original.fecha)}">Cancelar</a>
          {/if}
        </div>
      {/if}
    </form>
  {/if}
</div>

<style>
  .registrar {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    max-width: 40rem;
    padding: 24px 16px 32px;
  }

  .encabezado {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 0 16px;
  }

  .encabezado a {
    display: flex;
    align-items: center;
    min-height: 44px;
    color: inherit;
    font-weight: 700;
  }

  h1 {
    font-size: min(1.375rem, 8vw);
  }

  /* Los avisos vacíos no dejan hueco. */
  .aviso:empty {
    display: none;
  }

  .registrar > :global(.estado) {
    padding: 0;
  }

  .resultado {
    padding: 24px 16px;
    font-size: 1.25rem;
    line-height: 1.35;
  }

  .actividades,
  .dias {
    display: grid;
    padding-top: 2px;
  }

  /* Pegadas: las líneas vecinas se montan para que midan 2 px, no 4. */
  .actividades .marcable,
  .dias .marcable {
    margin-top: -2px;
  }

  .muestra {
    flex: none;
    width: 16px;
    height: 16px;
    border: 2px solid var(--blanco);
  }

  .nombre {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .todas {
    margin-top: 8px;
  }

  .dia {
    font-weight: 400;
  }

  .que-dia {
    display: block;
    margin: 8px 0;
  }

  .resumen {
    font-weight: 700;
  }

  .pregunta {
    display: grid;
    gap: 8px;
    background: var(--sol);
  }

  .detalle {
    font-weight: 400;
  }

  .enviar {
    flex: 1 1 12rem;
    min-height: 56px;
  }

  a.boton {
    justify-self: start;
  }

  .enlace {
    text-align: center;
    text-decoration: none;
  }
</style>
