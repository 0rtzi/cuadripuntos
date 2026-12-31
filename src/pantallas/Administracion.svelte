<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import CuadroPersona from '../componentes/CuadroPersona.svelte'
  import Estado from '../componentes/Estado.svelte'
  import { administrar, llamar } from '../lib/api'
  import { seLee } from '../lib/color'
  import { descargarCopia } from '../lib/copia'
  import { ErrorApp } from '../lib/errores'
  import { cargarPerfil, sesion } from '../lib/sesion.svelte'
  import type { Persona } from '../lib/tipos'

  interface Fila extends Persona {
    usuario: string
    activa: boolean
    admin: boolean
    con_acceso: boolean
  }

  type Formulario = 'crear' | 'editar' | 'contrasena'

  // Para proponer a quien se crea un color que nadie tenga: los ocho de la paleta y, si están cogidos, otros que
  // también dejan leer la inicial.
  const COLORES = [
    '#ff5a38', '#2b48e0', '#ffc72e', '#1fae7c', '#ffb0cf', '#9fd4ff', '#d9d5e6', '#c9e265',
    '#8a3ffc', '#00c2d1', '#8d5524', '#a9a6b8',
  ]

  let personas = $state<Fila[] | null>(null)
  let cargando = $state(true)
  let errorDeCarga = $state<string | null>(null)

  /** El único formulario abierto; `id` es null al crear. */
  let abierto = $state<{ tipo: Formulario; id: string | null } | null>(null)
  let datos = $state({ usuario: '', nombre: '', inicial: '', color: '', contrasena: '' })
  let enviando = $state(false)
  /** El resultado de la última acción, junto a la fila en la que se hizo (null: arriba). */
  let resultado = $state<{ id: string | null; texto: string; error: boolean } | null>(null)
  /** A quiénes la base de datos ya les ha cortado el acceso sin que se haya podido bloquear también su cuenta. */
  const aMedias = new SvelteSet<string>()
  let abridor: HTMLElement | null = null

  const mensaje = (fallo: unknown) => (fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO')).mensaje

  async function pedirLista() {
    const lista = await llamar<Fila[]>('admin_personas')
    personas = lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    errorDeCarga = null
  }

  async function cargar() {
    cargando = personas === null
    errorDeCarga = null
    try {
      await pedirLista()
    } catch (fallo) {
      errorDeCarga = mensaje(fallo)
    } finally {
      cargando = false
    }
  }

  onMount(() => void cargar())

  function abrir(evento: Event, tipo: Formulario, persona?: Fila) {
    // Mientras se envía, el formulario no cambia: la respuesta cerraría otro.
    if (enviando) return
    abridor = evento.currentTarget as HTMLElement
    abierto = { tipo, id: persona?.id ?? null }
    const libre = COLORES.find((color) => !personas?.some((p) => p.color === color))
    datos = {
      usuario: '',
      nombre: persona?.nombre ?? '',
      inicial: persona?.inicial ?? '',
      color: persona?.color ?? libre ?? COLORES[0],
      contrasena: '',
    }
    resultado = null
  }

  async function cerrar() {
    abierto = null
    resultado = null
    await tick()
    abridor?.focus()
  }

  /**
   * Hace algo con una persona, vuelve a pedir la lista y dice si ha salido bien. Si falla, el formulario sigue como
   * estaba. `hecho` recibe a la persona como ha quedado en la lista, o nada si la lista no ha llegado.
   */
  async function hacer(
    id: string | null,
    accion: () => Promise<unknown>,
    hecho: (persona?: Fila) => string,
  ): Promise<boolean> {
    if (enviando) return false
    enviando = true
    resultado = null
    try {
      await accion()
      await cargar()
      if (abierto) await cerrar()
      const persona = errorDeCarga ? undefined : personas?.find((p) => p.id === id)
      resultado = { id, texto: hecho(persona), error: false }
      return true
    } catch (fallo) {
      resultado = { id, texto: mensaje(fallo), error: true }
      // Puede haberse hecho una parte, o todo y haberse perdido la respuesta. Si la lista tampoco llega, basta con el
      // aviso que ya hay.
      if (!(fallo instanceof ErrorApp && fallo.codigo === 'SIN_ACCESO')) await pedirLista().catch(() => {})
      return false
    } finally {
      enviando = false
    }
  }

  /** Lo hecho y si con eso ya puede entrar: puede que la hayan bloqueado o cambiado desde otro dispositivo. */
  const comoQueda = (hecho: string, puede: string) => (persona?: Fila) => {
    if (!persona) return `${hecho}.`
    const { nombre, activa, con_acceso } = persona
    if (!activa) return `${hecho}, pero ${nombre} sigue con el bloqueo y no puede entrar. Pulsa «Desbloquear».`
    if (!con_acceso) return `${hecho}, pero ${nombre} no tiene cuenta y no puede entrar. Pulsa «Dar acceso».`
    return `${nombre} ${puede}.`
  }

  function enviar(evento: SubmitEvent, persona?: Fila) {
    evento.preventDefault()
    if (!abierto) return
    const { tipo, id } = abierto
    const { usuario, nombre, inicial, color, contrasena } = datos

    if (tipo !== 'contrasena' && !seLee(color)) {
      resultado = { id, texto: new ErrorApp('COLOR_ILEGIBLE').mensaje, error: true }
    } else if (tipo === 'crear') {
      void hacer(
        id,
        () => administrar({ tipo: 'crear', usuario, nombre, inicial, color, contrasena }),
        () => `${nombre.trim()} ya puede entrar.`,
      )
    } else if (tipo === 'editar') {
      void hacer(
        id,
        async () => {
          await llamar('admin_editar_persona', { p_id: id, p_nombre: nombre, p_inicial: inicial, p_color: color })
          // Mi cuadro de la esquina cambia con mis datos.
          if (id === sesion.perfil?.id) await cargarPerfil()
        },
        () => 'Cambios guardados.',
      )
    } else if (persona) {
      void hacer(
        id,
        () => administrar({ tipo: persona.con_acceso ? 'contrasena' : 'dar_acceso', id: persona.id, contrasena }),
        persona.con_acceso ? () => 'Contraseña cambiada.' : comoQueda('Cuenta creada', 'ya puede entrar'),
      )
    }
  }

  async function bloquear(persona: Fila) {
    if (enviando) return
    abierto = null
    const { id, nombre } = persona
    if (await hacer(id, () => administrar({ tipo: 'bloquear', id }), () => `${nombre} ya no puede entrar.`)) {
      aMedias.delete(id)
    } else if (personas?.some((p) => p.id === id && !p.activa)) {
      aMedias.add(id)
      resultado = {
        id,
        texto: `${nombre} ya no puede entrar, pero el bloqueo se ha quedado a medias. Pulsa «Terminar de bloquear».`,
        error: true,
      }
    }
  }

  /** Si sale bien, su botón desaparece: el foco pasa al de al lado. */
  async function terminar(evento: Event, persona: Fila) {
    const vecino = (evento.currentTarget as HTMLElement).previousElementSibling as HTMLElement
    await bloquear(persona)
    await tick()
    if (!aMedias.has(persona.id)) vecino.focus({ preventScroll: true })
  }

  async function desbloquear(persona: Fila) {
    if (enviando) return
    abierto = null
    const { id } = persona
    const hecho = comoQueda('Bloqueo quitado', 'puede volver a entrar')
    if (await hacer(id, () => administrar({ tipo: 'desbloquear', id }), hecho)) aMedias.delete(id)
  }

  let preparandoCopia = $state(false)
  /** Cómo ha ido la última copia. De lo que contiene no llega nada aquí: verlo estropearía la sorpresa. */
  let copia = $state<{ texto: string; error: boolean } | null>(null)

  async function copiar() {
    if (preparandoCopia) return
    preparandoCopia = true
    copia = null
    try {
      const archivo = await descargarCopia()
      copia = { texto: `Copia preparada: busca ${archivo} en tus descargas y guárdala en un sitio privado.`, error: false }
    } catch (fallo) {
      copia = { texto: `No se ha guardado ninguna copia. ${mensaje(fallo)}`, error: true }
    } finally {
      preparandoCopia = false
    }
  }

  const enfocar = (elemento: HTMLElement) => elemento.focus()
</script>

{#snippet aviso(id: string | null)}
  <!-- Siempre presente: así el lector de pantalla anuncia el cambio. -->
  <div role="status">
    {#if resultado?.id === id && !resultado.error}<p class="mensaje mensaje-hecho">{resultado.texto}</p>{/if}
  </div>
  <!-- Con un formulario abierto, el fallo sale dentro de él. -->
  {#if resultado?.id === id && resultado.error && !(abierto && abierto.id === id)}
    <p class="mensaje mensaje-error" role="alert">{resultado.texto}</p>
  {/if}
{/snippet}

{#snippet ficha()}
  <label for="nombre">Nombre</label>
  <input id="nombre" required maxlength="30" autocomplete="off" bind:value={datos.nombre} />
  <label for="inicial">Inicial</label>
  <input id="inicial" required maxlength="1" autocomplete="off" bind:value={datos.inicial} />
  <label for="color">Color</label>
  <input id="color" type="color" bind:value={datos.color} />
{/snippet}

{#snippet pie(accion: string)}
  {#if resultado?.error && resultado.id === abierto?.id}
    <p class="mensaje mensaje-error" role="alert">{resultado.texto}</p>
  {/if}
  <div class="botones">
    <button type="submit" class="boton boton-principal" aria-disabled={enviando}>
      {enviando ? 'Enviando…' : accion}
    </button>
    <button type="button" class="boton" onclick={cerrar}>Cancelar</button>
  </div>
{/snippet}

<div class="administracion">
  <h1 class="titular">Administración</h1>

  <Estado {cargando} error={errorDeCarga} reintentar={cargar} />

  {#if personas}
    <section>
      <h2 class="titular">Personas</h2>

      <button
        type="button"
        class={['boton', { 'boton-principal': !abierto }]}
        aria-expanded={abierto?.tipo === 'crear'}
        onclick={(e) => abrir(e, 'crear')}>Crear persona</button
      >
      {@render aviso(null)}

      {#if abierto?.tipo === 'crear'}
        <form class="formulario" aria-label="Crear persona" onsubmit={enviar}>
          <label for="usuario">Usuario</label>
          <input
            id="usuario"
            required
            maxlength="20"
            autocomplete="off"
            autocapitalize="none"
            autocorrect="off"
            spellcheck="false"
            aria-describedby="usuario-nota"
            bind:value={datos.usuario}
            {@attach enfocar}
          />
          <p id="usuario-nota" class="nota">Con él se entra. De 2 a 20 letras sin tildes, números o guiones.</p>
          {@render ficha()}
          <label for="clave">Contraseña</label>
          <input id="clave" type="password" required maxlength="72" autocomplete="new-password" aria-describedby="clave-nota" bind:value={datos.contrasena} />
          <p id="clave-nota" class="nota">Entre 8 y 72 caracteres.</p>
          {@render pie('Crear')}
        </form>
      {/if}

      <ul>
        {#each personas as persona (persona.id)}
          <li aria-label={persona.nombre}>
            <div class="quien">
              <CuadroPersona {persona} />
              <p>
                <strong>{persona.nombre}</strong><br />
                {persona.usuario} ·
                {!persona.activa ? 'Bloqueada' : persona.con_acceso ? 'Puede entrar' : 'Sin cuenta'}
                {#if persona.admin}· Administra{/if}
              </p>
            </div>

            <div class="botones">
              <button type="button" class="boton" onclick={(e) => abrir(e, 'editar', persona)}>
                Editar <span class="oculto">a {persona.nombre}</span>
              </button>
              <button type="button" class="boton" onclick={(e) => abrir(e, 'contrasena', persona)}>
                {#if persona.con_acceso}
                  Cambiar contraseña <span class="oculto">de {persona.nombre}</span>
                {:else}
                  Dar acceso <span class="oculto">a {persona.nombre}</span>
                {/if}
              </button>
              {#if persona.id !== sesion.perfil?.id}
                <!-- Un solo botón que cambia de texto: así conserva el foco. -->
                <button
                  type="button"
                  class="boton"
                  aria-disabled={enviando}
                  onclick={() => (persona.activa ? bloquear(persona) : desbloquear(persona))}
                >
                  {persona.activa ? 'Bloquear' : 'Desbloquear'} <span class="oculto">a {persona.nombre}</span>
                </button>
                {#if !persona.activa && aMedias.has(persona.id)}
                  <button type="button" class="boton" aria-disabled={enviando} onclick={(e) => terminar(e, persona)}>
                    Terminar de bloquear <span class="oculto">a {persona.nombre}</span>
                  </button>
                {/if}
              {/if}
            </div>

            {@render aviso(persona.id)}

            {#if abierto?.id === persona.id && abierto.tipo === 'editar'}
              <form class="formulario" aria-label="Editar a {persona.nombre}" onsubmit={enviar}>
                <!-- El foco entra en el formulario al abrirlo. -->
                <p class="nota" tabindex="-1" {@attach enfocar}>Editar a {persona.nombre}</p>
                {@render ficha()}
                {@render pie('Guardar')}
              </form>
            {:else if abierto?.id === persona.id}
              <form class="formulario" aria-label="Contraseña de {persona.nombre}" onsubmit={(e) => enviar(e, persona)}>
                <label for="clave">Contraseña nueva</label>
                <input
                  id="clave"
                  type="password"
                  required
                  maxlength="72"
                  autocomplete="new-password"
                  aria-describedby="clave-nota"
                  bind:value={datos.contrasena}
                  {@attach enfocar}
                />
                <p id="clave-nota" class="nota">Entre 8 y 72 caracteres. Luego díselo a {persona.nombre}.</p>
                {@render pie('Guardar')}
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <section>
    <h2 class="titular">Copia de seguridad</h2>
    <p>Es lo único que permite recuperar los datos si se pierden. Descarga una al mes.</p>
    <p id="copia-aviso">
      <strong>
        El archivo contiene los registros de todo el mundo y lo que ha votado cada uno. Si lo abres, te estropeas la
        sorpresa.
      </strong>
    </p>
    <button
      type="button"
      class="boton"
      aria-disabled={preparandoCopia}
      aria-describedby="copia-aviso"
      onclick={copiar}
    >
      {preparandoCopia ? 'Preparando la copia…' : 'Descargar copia de seguridad'}
    </button>
    <div role="status">
      {#if copia && !copia.error}<p class="mensaje mensaje-hecho">{copia.texto}</p>{/if}
    </div>
    {#if copia?.error}<p class="mensaje mensaje-error" role="alert">{copia.texto}</p>{/if}
  </section>
</div>

<style>
  .administracion {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
    max-width: 40rem;
    padding: 24px 16px 32px;
  }

  .administracion > :global(.estado) {
    padding: 0;
  }

  h1 {
    font-size: min(1.375rem, 8vw);
    overflow-wrap: anywhere;
  }

  h2 {
    font-size: min(1.125rem, 7vw);
  }

  section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: start;
    gap: 16px;
  }

  ul {
    justify-self: stretch;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    padding: 24px 0;
    border-top: 2px solid var(--tinta);
  }

  form {
    justify-self: stretch;
  }

  .quien {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
  }

  .quien p,
  .mensaje {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  /* Los avisos vacíos no dejan hueco, pero siguen ahí para el lector de pantalla: por eso no «display: none». */
  [role='status']:empty {
    position: absolute;
  }
</style>
