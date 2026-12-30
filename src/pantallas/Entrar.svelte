<script lang="ts">
  import { ErrorApp } from '../lib/errores'
  import { entrar, sesion } from '../lib/sesion.svelte'

  let usuario = $state('')
  let contrasena = $state('')
  let enviando = $state(false)
  let error = $state<ErrorApp | null>(null)

  async function enviar(evento: SubmitEvent) {
    evento.preventDefault()
    if (enviando) return
    enviando = true
    error = null
    try {
      await entrar(usuario, contrasena)
    } catch (fallo) {
      const conocido = fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO')
      // SIN_ACCESO ya deja su aviso arriba.
      if (conocido.codigo !== 'SIN_ACCESO') error = conocido
    } finally {
      enviando = false
    }
  }
</script>

<main class="entrar">
  <h1 class="titular marca">Cuadripuntos</h1>

  <form onsubmit={enviar}>
    {#if sesion.aviso}<p class="aviso" role="status">{sesion.aviso}</p>{/if}

    <label for="usuario">Usuario</label>
    <input
      id="usuario"
      name="usuario"
      autocomplete="username"
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      required
      bind:value={usuario}
    />

    <label for="contrasena">Contraseña</label>
    <input
      id="contrasena"
      name="contrasena"
      type="password"
      autocomplete="current-password"
      required
      bind:value={contrasena}
    />

    {#if error}
      <div class="error">
        <p role="alert">{error.mensaje}</p>
        {#if error.codigo === 'SIN_CONEXION'}
          <button type="submit" class="boton">Reintentar</button>
        {/if}
      </div>
    {/if}

    <button type="submit" class="boton boton-principal" aria-disabled={enviando}>
      {enviando ? 'Entrando…' : 'Entrar'}
    </button>

    <p class="ayuda">¿No recuerdas la contraseña? Pídesela al administrador</p>
  </form>
</main>

<style>
  .entrar {
    max-width: 26rem;
    margin: 0 auto;
  }

  .marca {
    padding: 48px 16px 32px;
    background: var(--tomate);
    font-size: min(2rem, 8vw);
  }

  form {
    display: grid;
    gap: 8px;
    padding: 24px 16px 32px;
  }

  label {
    font-weight: 700;
  }

  input {
    width: 100%;
    min-height: 44px;
    margin-bottom: 8px;
    padding: 8px 12px;
    border: 2px solid var(--tinta);
    border-radius: 0;
    background: var(--blanco);
  }

  .aviso,
  .error {
    margin-bottom: 8px;
    padding: 12px;
    border: 2px solid var(--tinta);
    font-weight: 700;
  }

  .aviso {
    background: var(--sol);
  }

  .error {
    display: grid;
    justify-items: start;
    gap: 8px;
    background: var(--rosa);
  }

  .ayuda {
    margin-top: 8px;
    text-align: center;
  }
</style>
