<!-- Una pregunta con sus botones y, al contestar, la respuesta con «Deshacer». No sabe qué se está preguntando. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { ErrorApp } from '../lib/errores'

  let {
    titulo,
    detalle,
    opciones,
    respuesta = null,
    cierre = null,
    pausada = () => false,
    responder,
  }: {
    titulo: string
    detalle: string
    opciones: { texto: string; valor: boolean }[]
    /** La que ya estaba dada al cargar. */
    respuesta?: boolean | null
    /** Por qué ya no se puede contestar ni deshacer. Sustituye a los botones. */
    cierre?: string | null
    /** Mientras diga que sí, los toques no cuentan, porque iban a lo que había antes en ese sitio, y los botones lo enseñan. */
    pausada?: () => boolean
    /** Con null se quita la respuesta. Si falla, lanza. */
    responder: (valor: boolean | null) => Promise<void>
  } = $props()

  const id = $props.id()
  /** La que se sabe guardada en el servidor. */
  let guardada = $derived(respuesta)
  /** La que se está enviando: se enseña ya, sin que la pise una recarga que llegue entretanto. */
  let enVuelo = $state<{ valor: boolean | null } | null>(null)
  const dada = $derived(enVuelo ? enVuelo.valor : guardada)
  const enviando = $derived(enVuelo !== null)
  const inactiva = $derived(enviando || pausada())
  let error = $state<string | null>(null)
  let quitada = $state(false)
  let raiz = $state<HTMLElement>()

  const elegida = $derived(opciones.find((o) => o.valor === dada))
  const marca = (valor: boolean) => (valor ? '✓' : '✗')

  /** Los botones pulsados desaparecen: el foco pasa a lo que los sustituye, salvo que ya esté en otra parte. */
  async function enfocar(selector: string, opciones?: FocusOptions) {
    await tick()
    const activo = document.activeElement
    if (!raiz?.isConnected || (activo && activo !== document.body && !raiz.contains(activo))) return
    raiz.querySelector<HTMLElement>(selector)?.focus(opciones)
  }

  async function enviar(valor: boolean | null) {
    if (inactiva) return
    error = null
    const antes = dada
    enVuelo = { valor }
    quitada = valor === null
    void enfocar(valor === null ? `[data-valor="${antes}"]` : '.deshacer')
    try {
      await responder(valor)
      guardada = valor
      // Tras una espera la página puede estar ya en otro sitio: que no se desplace.
      void enfocar('.cierre', { preventScroll: true })
    } catch (fallo) {
      quitada = false
      error = (fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO')).mensaje
      enVuelo = null
      void enfocar(`.cierre, .deshacer, [data-valor="${valor ?? antes}"]`, { preventScroll: true })
    } finally {
      enVuelo = null
    }
  }
</script>

<article bind:this={raiz} aria-labelledby="{id}-titulo">
  <h3 id="{id}-titulo">{titulo}</h3>
  <p id="{id}-detalle" class="detalle">{detalle}</p>

  <!-- Siempre presente: así el lector de pantalla anuncia el cambio. -->
  <div role="status">
    {#if elegida}
      <span class="hecha">{marca(elegida.valor)} {elegida.texto}</span>
    {:else if quitada}
      <span class="oculto">Respuesta quitada</span>
    {/if}
    {#if cierre}<p class="mensaje cierre" tabindex="-1">{cierre}</p>{/if}
  </div>

  {#if cierre}
    <!-- Sin botones: ya no hay nada que hacer aquí. -->
  {:else if elegida}
    <button
      type="button"
      class="boton deshacer"
      aria-disabled={inactiva}
      aria-describedby="{id}-titulo"
      onclick={() => enviar(null)}>Deshacer</button
    >
  {:else}
    <div class="opciones">
      {#each opciones as opcion (opcion.valor)}
        <button
          type="button"
          class={['boton', { 'boton-principal': opcion.valor }]}
          data-valor={opcion.valor}
          aria-disabled={inactiva}
          aria-describedby="{id}-titulo"
          onclick={() => enviar(opcion.valor)}>{opcion.texto}</button
        >
      {/each}
    </div>
  {/if}

  {#if error && !cierre}<p class="mensaje mensaje-error" role="alert">{error}</p>{/if}
</article>

<style>
  article {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  h3 {
    font-size: 1.125rem;
    line-height: 1.25;
  }

  .detalle {
    color: #55535f;
  }

  .hecha {
    font-size: 1.125rem;
    font-weight: 700;
  }

  /* Los dos pegados; con letra grande, uno encima de otro. */
  .opciones {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(7em, 1fr));
  }

  .deshacer {
    justify-self: start;
  }
</style>
