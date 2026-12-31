<script lang="ts">
  import SelectorPuntos from '../componentes/SelectorPuntos.svelte'
  import { llamar } from '../lib/api'
  import { CATEGORIAS, TIPOS } from '../lib/categorias'
  import { ErrorApp } from '../lib/errores'
  import { ir, ruta } from '../lib/ruta.svelte'
  import type { Categoria, TipoActividad } from '../lib/tipos'

  let nombre = $state('')
  let categoria = $state<Categoria | null>(null)
  let tipo = $state<TipoActividad | null>(null)
  let puntos = $state<number | null>(null)
  let enviando = $state(false)
  let error = $state<string | null>(null)

  async function proponer(evento: SubmitEvent) {
    evento.preventDefault()
    if (enviando) return
    enviando = true
    error = null
    try {
      await llamar('proponer_alta', { p_nombre: nombre, p_categoria: categoria, p_tipo: tipo, p_puntos: puntos })
      // Si entretanto se ha ido a otra pantalla, no se le saca de ella.
      if (ruta.actual === '#/proponer') ir('#/actividades?propuesta=abierta')
    } catch (fallo) {
      error = (fallo instanceof ErrorApp ? fallo : new ErrorApp('DESCONOCIDO')).mensaje
    } finally {
      enviando = false
    }
  }
</script>

<div class="proponer">
  <h1 class="titular">Proponer actividad</h1>
  <p>El grupo vota durante 7 días, o hasta que votéis todos. Tu voto ya cuenta como sí.</p>

  <form class="formulario" aria-label="Proponer actividad" onsubmit={proponer}>
    <label for="nombre">Nombre</label>
    <input id="nombre" required maxlength="40" autocomplete="off" bind:value={nombre} />

    <fieldset class="opciones-marcables">
      <legend>Categoría</legend>
      <div class="botones">
        {#each CATEGORIAS as c (c.id)}
          <label class="marcable">
            <input type="radio" class="oculto" name="categoria" required value={c.id} bind:group={categoria} />
            <span class="muestra" style:background={c.color} aria-hidden="true"></span>
            {c.nombre}
          </label>
        {/each}
      </div>
    </fieldset>

    <fieldset class="opciones-marcables">
      <legend>Tipo</legend>
      <div class="tipos">
        {#each TIPOS as t (t.id)}
          <label class="marcable">
            <input type="radio" class="oculto" name="tipo" required value={t.id} bind:group={tipo} />
            <span><strong>{t.nombre}</strong><br />{t.nota}</span>
          </label>
        {/each}
      </div>
    </fieldset>

    <SelectorPuntos bind:valor={puntos} />

    {#if error}<p class="mensaje mensaje-error" role="alert">{error}</p>{/if}
    <div class="botones">
      <button type="submit" class="boton boton-principal" aria-disabled={enviando}>
        {enviando ? 'Enviando…' : 'Proponer'}
      </button>
      <a class="boton enlace" href="#/actividades">Cancelar</a>
    </div>
  </form>
</div>

<style>
  .proponer {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    max-width: 40rem;
    padding: 24px 16px 32px;
  }

  h1 {
    font-size: min(1.375rem, 8vw);
  }

  .muestra {
    flex: none;
    width: 16px;
    height: 16px;
    border: 2px solid var(--blanco);
  }

  .tipos {
    display: grid;
    gap: 8px;
  }

  /* Solo el nombre del tipo va en negrita. */
  .tipos span {
    font-weight: 400;
  }

  .enlace {
    text-decoration: none;
  }
</style>
