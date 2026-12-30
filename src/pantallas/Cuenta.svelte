<script lang="ts">
  import CuadroPersona from '../componentes/CuadroPersona.svelte'
  import { ErrorApp } from '../lib/errores'
  import { ir } from '../lib/ruta.svelte'
  import { cambiarContrasena, salir, sesion } from '../lib/sesion.svelte'

  let actual = $state('')
  let nueva = $state('')
  let enviando = $state(false)
  let error = $state<string | null>(null)
  let hecho = $state(false)

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault()
    if (enviando) return
    error = null
    hecho = false
    if (nueva.length < 8) {
      error = new ErrorApp('CONTRASENA_CORTA').mensaje
      return
    }
    enviando = true
    try {
      await cambiarContrasena(actual, nueva)
      actual = ''
      nueva = ''
      hecho = true
    } catch (fallo) {
      error = (fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO')).mensaje
    } finally {
      enviando = false
    }
  }

  async function cerrar() {
    ir('#/')
    await salir()
  }
</script>

<div class="cuenta">
  <h1 class="titular">Tu cuenta</h1>

  {#if sesion.perfil}
    <div class="quien">
      <CuadroPersona persona={sesion.perfil} />
      <p><strong>{sesion.perfil.nombre}</strong><br />Usuario: {sesion.perfil.usuario}</p>
    </div>

    {#if sesion.perfil.admin}
      <a class="boton" href="#/administracion">Administración</a>
    {/if}

    <form class="formulario" onsubmit={enviar}>
      <h2 class="titular">Cambiar contraseña</h2>
      <!-- Para que el gestor de contraseñas sepa de quién es. -->
      <input class="oculto" autocomplete="username" value={sesion.perfil.usuario} readonly tabindex="-1" aria-hidden="true" />

      <label for="actual">Contraseña actual</label>
      <input id="actual" type="password" autocomplete="current-password" required bind:value={actual} />

      <label for="nueva">Contraseña nueva</label>
      <input id="nueva" type="password" autocomplete="new-password" required maxlength="72" aria-describedby="nueva-nota" bind:value={nueva} />
      <p id="nueva-nota" class="nota">Entre 8 y 72 caracteres.</p>

      {#if error}<p class="mensaje mensaje-error" role="alert">{error}</p>{/if}
      <!-- Siempre presente: así el lector de pantalla anuncia el cambio. -->
      <div role="status">{#if hecho}<p class="mensaje mensaje-hecho">Contraseña cambiada.</p>{/if}</div>

      <button type="submit" class="boton boton-principal" aria-disabled={enviando}>
        {enviando ? 'Cambiando…' : 'Cambiar contraseña'}
      </button>
    </form>

    <button type="button" class="boton" onclick={cerrar}>Cerrar sesión</button>
  {/if}
</div>

<style>
  .cuenta {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 32px;
    max-width: 26rem;
    padding: 24px 16px 32px;
  }

  h1 {
    font-size: min(1.375rem, 8vw);
  }

  h2 {
    margin-bottom: 8px;
    font-size: min(1.125rem, 7vw);
  }

  .quien {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
  }

  a.boton {
    text-decoration: none;
  }
</style>
