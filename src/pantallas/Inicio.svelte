<!-- Cuánto falta, quiénes somos, lo que espera mi respuesta y mis pistas. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import CuadroPersona from '../componentes/CuadroPersona.svelte'
  import CuentaAtras from '../componentes/CuentaAtras.svelte'
  import DiezCuadros from '../componentes/DiezCuadros.svelte'
  import Estado from '../componentes/Estado.svelte'
  import Respuesta from '../componentes/Respuesta.svelte'
  import TableroAnio from '../componentes/TableroAnio.svelte'
  import { llamar } from '../lib/api'
  import { ErrorApp } from '../lib/errores'
  import { fechaLarga, nombreDelMes } from '../lib/fechas'
  import { crearPausaDeLista } from '../lib/pausa.svelte'
  import { pedirPendientes, recontar } from '../lib/pendientes.svelte'
  import { conMayuscula, enumerar } from '../lib/textos'
  import type { Pendiente, Persona, Pistas, Resultado, Temporada, Votacion } from '../lib/tipos'
  import { OPCIONES_DE_VOTO, cerrada, desenlace, detalle, pregunta, retirada } from '../lib/votaciones'

  interface Datos {
    temporada: Temporada
    personas: Persona[]
    pistas: Pistas
  }

  /** Algo que espera respuesta: una quedada o una votación. Contestada, se queda hasta salir de la pantalla. */
  type Tarjeta = {
    id: string
    creada_en: string
    respuesta: boolean | null
    /** Por qué ya no se puede contestar ni deshacer. */
    cierre: string | null
    /** Hay una respuesta en camino: lo que se cargue entretanto no la toca. */
    enviando: boolean
  } & ({ quedada: Pendiente; votacion?: undefined } | { votacion: Votacion; quedada?: undefined })

  const OPCIONES_DE_QUEDADA = [
    { texto: 'Estuve', valor: true },
    { texto: 'No estuve', valor: false },
  ]
  const YA_CUENTA = 'Ya tienes esa actividad apuntada ese día, y solo cuenta una vez. Si es la misma, contesta «No estuve».'

  let datos = $state<Datos | null>(null)
  let tarjetas = $state<Tarjeta[]>([])
  let cargando = $state(true)
  let errorDeCarga = $state<string | null>(null)
  let montada = true
  let peticiones = 0
  let ultimaCarga: Promise<void>
  // La actividad y la fecha también cuentan: nadie debe confirmar algo que no ha llegado a ver.
  const pausa = crearPausaDeLista(() =>
    tarjetas.map((t) => ({ id: t.id, botones: [t.respuesta, t.cierre, t.quedada?.actividad, t.quedada?.fecha] })),
  )

  const comoError = (fallo: unknown) => (fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO'))

  const comienzo = $derived(datos ? `${datos.temporada.anio}-01-01` : '')

  /** Como en las demás pantallas: si se pide otra vez entretanto, quien espera esta espera a la más nueva. */
  function cargar(): Promise<void> {
    // Se ha salido con una respuesta en camino: solo queda poner al día el número.
    if (!montada) return recontar()
    return (ultimaCarga = pedir(++peticiones))
  }

  async function pedir(esta: number): Promise<void> {
    cargando = datos === null
    if (errorDeCarga) void pausa.cambiar(() => (errorDeCarga = null), pausa.todas())
    try {
      const [temporada, personas, { quedadas, votaciones }] = await Promise.all([
        llamar<Temporada>('estado_temporada'),
        llamar<Persona[]>('personas_activas'),
        pedirPendientes(),
      ])
      const pistas = await llamar<Pistas>('mis_pistas', { p_anio: temporada.anio })
      const hayCerradas = tarjetas.some(
        (t) => t.votacion && t.respuesta !== null && !t.cierre && !votaciones.some((v) => v.id === t.votacion.id),
      )
      const ultimas = hayCerradas ? await llamar<Resultado[]>('ultimas_votaciones') : []
      if (esta !== peticiones) return ultimaCarga
      personas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      const poner = () => {
        datos = { temporada, personas, pistas }
        tarjetas = juntar(quedadas, votaciones, ultimas)
      }
      // La primera vez no había nada que tocar.
      if (!datos) return poner()
      const cambiaElAviso = datos.temporada.margen_anio !== temporada.margen_anio
      await pausa.cambiar(poner, cambiaElAviso ? pausa.todas() : [])
    } catch (fallo) {
      if (esta !== peticiones) return ultimaCarga
      void pausa.cambiar(() => (errorDeCarga = comoError(fallo).mensaje), pausa.todas())
    } finally {
      if (esta === peticiones) cargando = false
    }
  }

  /** Lo que ya se enseña, puesto al día, y lo nuevo que espera respuesta. */
  function juntar(quedadas: Pendiente[], votaciones: Votacion[], ultimas: Resultado[]): Tarjeta[] {
    const comun = { cierre: null, enviando: false }
    const recibidas: Tarjeta[] = [
      ...quedadas.map((q) => ({ id: `q-${q.registro}`, creada_en: q.creada_en, respuesta: null, ...comun, quedada: q })),
      ...votaciones.map((v) => ({ id: `v-${v.id}`, creada_en: v.creada_en, respuesta: v.mi_voto, ...comun, votacion: v })),
    ]
    const siguen = tarjetas.flatMap((t): Tarjeta[] => {
      if (t.enviando) return [t]
      const recibida = recibidas.find((r) => r.id === t.id)
      if (recibida) return [recibida]
      if (t.cierre) return [t]
      // Sin contestar y ya no está: se contestó en otro sitio, o ya no hace falta.
      if (t.respuesta === null) return []
      return [t.votacion ? { ...t, cierre: desenlace(t.votacion, ultimas) } : t]
    })
    const nuevas = recibidas.filter((r) => r.respuesta === null && !tarjetas.some((t) => t.id === r.id))
    return [...siguen, ...nuevas].sort((a, b) => Date.parse(a.creada_en) - Date.parse(b.creada_en))
  }

  onMount(() => {
    void cargar()
    return () => {
      montada = false
    }
  })

  function alVolver() {
    if (document.visibilityState === 'visible') void cargar()
  }

  async function responder(t: Tarjeta, valor: boolean | null) {
    // Con la respuesta la tarjeta crece o encoge, y las de debajo se mueven.
    pausa.empezar(pausa.desde(t.id))
    t.enviando = true
    try {
      if (t.votacion) await llamar('votar', { p_propuesta: t.votacion.id, p_si: valor })
      else {
        // La actividad y la fecha son las que se están viendo: si ya son otras, el servidor lo rechaza.
        const { registro, actividad, fecha } = t.quedada
        await llamar('responder', { p_registro: registro, p_estuve: valor, p_actividad: actividad, p_fecha: fecha })
      }
    } catch (fallo) {
      throw await explicar(t, comoError(fallo))
    }
    t.enviando = false
    t.respuesta = valor
    const recarga = cargar()
    // Con este voto puede haberse cerrado: hasta saberlo no se ofrece deshacer.
    if (t.votacion) await recarga
  }

  /** Lo que ya no tiene vuelta se dice en la tarjeta, sin moverla. Devuelve el error que hay que enseñar. */
  async function explicar(t: Tarjeta, fallo: ErrorApp): Promise<ErrorApp> {
    const { codigo, mensaje } = fallo
    if (t.votacion && codigo === 'VOTACION_CERRADA') {
      const ultimas = await llamar<Resultado[]>('ultimas_votaciones').catch(() => [])
      t.cierre = cerrada(t.votacion, ultimas, 'La votación se cerró mientras tanto.')
    } else if (t.votacion && codigo === 'NO_EXISTE') {
      t.cierre = retirada(t.votacion)
    } else if (t.quedada && (codigo === 'NO_PARTICIPAS' || codigo === 'ANIO_CERRADO')) {
      t.cierre = mensaje
    }
    t.enviando = false
    if (t.cierre) void cargar()
    // La tarjeta pasa a enseñar cómo ha quedado; el error dice que ha cambiado.
    if (codigo === 'HA_CAMBIADO') await cargar()
    pausa.empezar(pausa.desde(t.id))
    return codigo === 'YA_CUENTA' ? Object.assign(new ErrorApp(codigo), { mensaje: YA_CUENTA }) : fallo
  }

  function titulo(t: Tarjeta) {
    if (t.votacion) return pregunta(t.votacion)
    const con = t.quedada.personas.filter((p) => p.estado !== 'no_estuvo').map((p) => p.nombre)
    return con.length > 0 ? `${t.quedada.nombre} con ${enumerar(con)}` : t.quedada.nombre
  }

  const detalleDe = (t: Tarjeta, hoy: string) =>
    t.votacion
      ? detalle(t.votacion, hoy)
      : `${conMayuscula(fechaLarga(t.quedada.fecha))}. Lo apuntó ${t.quedada.creado_por}.`

  const mes = (numero: number) => nombreDelMes(`2027-${String(numero).padStart(2, '0')}-01`).toLowerCase()
</script>

<svelte:document onvisibilitychange={alVolver} />

<div class="inicio">
  <h1 class="oculto">Inicio</h1>
  <Estado {cargando} error={errorDeCarga} reintentar={cargar} />

  {#if datos}
    <div class="columnas">
      <div>
        <CuentaAtras dias={datos.temporada.dias} anio={datos.temporada.margen_anio} />
        <ul class="grupo" aria-label="El grupo">
          {#each datos.personas as persona (persona.id)}
            <li><CuadroPersona {persona} /></li>
          {/each}
        </ul>

        <section aria-labelledby="te-toca">
          <h2 class="titular" id="te-toca">Te toca</h2>
          {#if datos.temporada.margen_anio}
            <p class="margen">
              {datos.temporada.dias === 1 ? 'Queda 1 día' : `Quedan ${datos.temporada.dias} días`} para confirmar lo de {datos.temporada.margen_anio}
            </p>
          {/if}
          {#if tarjetas.length === 0}
            <p class="suelto">Nada pendiente. Sal a hacer algo</p>
          {:else}
            <ul class="tarjetas">
              {#each tarjetas as t (t.id)}
                <li id={t.id}>
                  <Respuesta
                    titulo={titulo(t)}
                    detalle={detalleDe(t, datos.temporada.hoy)}
                    opciones={t.votacion ? OPCIONES_DE_VOTO : OPCIONES_DE_QUEDADA}
                    respuesta={t.respuesta}
                    cierre={t.cierre}
                    pausada={() => pausa.activa(t.id)}
                    responder={(valor) => responder(t, valor)}
                  />
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      </div>

      <section aria-labelledby="tu-anio">
        <h2 class="titular" id="tu-anio">Tu año, a puntos</h2>
        {#if datos.temporada.hoy < comienzo}
          <p class="suelto">Tus pistas empiezan el {fechaLarga(comienzo)} de {datos.temporada.anio}: ve calentando.</p>
        {:else if !datos.pistas.categorias}
          <p class="suelto">
            {datos.pistas.faltan === 1 ? 'Te falta 1 registro' : `Te faltan ${datos.pistas.faltan} registros`} para ver tus pistas
          </p>
          {#if datos.temporada.margen_anio}<p class="suelto">Con {datos.temporada.anio} se empieza de cero.</p>{/if}
        {:else}
          <TableroAnio meses={datos.pistas.meses} mejor={datos.pistas.mejor_mes} />
          <p class="resumen">
            Tu mejor mes hasta ahora es <strong>{mes(datos.pistas.mejor_mes)}</strong>.
            {#if datos.pistas.companero}Con quien más quedas es <strong>{datos.pistas.companero.nombre}</strong>.{/if}
          </p>
          <p class="resumen">De dónde salen tus puntos, más o menos:</p>
          <DiezCuadros reparto={datos.pistas.categorias} />
        {/if}
        <a class="enlace" href="#/mis-registros">Lo que has apuntado<span aria-hidden="true">&nbsp;→</span></a>
      </section>
    </div>
  {/if}
</div>

<style>
  .inicio {
    padding-bottom: 32px;
  }

  h2 {
    padding: 32px 16px 16px;
    font-size: min(1.375rem, 8vw);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* Ocho por fila; si hay menos, se reparten el ancho. */
  .grupo {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12%, 1fr));
    /* La de arriba separa a quien tenga un color como el de la cuenta atrás. */
    border-block: 2px solid var(--tinta);
  }

  .grupo li {
    display: grid;
  }

  .grupo :global(.cuadro) {
    width: 100%;
    height: auto;
    max-height: 72px;
    aspect-ratio: 1;
    font-size: min(1.125rem, 5vw);
  }

  .tarjetas li {
    padding: 16px;
    border-top: 2px solid var(--tinta);
  }

  .tarjetas li:last-child {
    border-bottom: 2px solid var(--tinta);
  }

  .margen {
    padding: 12px 16px;
    border-top: 2px solid var(--tinta);
    background: var(--sol);
    font-weight: 700;
  }

  .margen + .suelto {
    padding-top: 16px;
    border-top: 2px solid var(--tinta);
  }

  .suelto {
    padding: 0 16px;
  }

  .resumen {
    padding: 16px;
  }

  .resumen + .resumen {
    padding-top: 0;
  }

  .enlace {
    display: block;
    min-height: 44px;
    margin-top: 16px;
    padding: 10px 16px;
    color: inherit;
    font-weight: 700;
  }

  .enlace:focus-visible {
    outline-offset: -4px;
  }

  @media (min-width: 900px) {
    .columnas {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      max-width: 72rem;
    }

    .columnas > section {
      border-left: 2px solid var(--tinta);
    }
  }
</style>
