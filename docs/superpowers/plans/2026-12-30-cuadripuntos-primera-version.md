# Cuadripuntos, primera versión: plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que las 8 personas del grupo puedan entrar, votar actividades, registrar y confirmar lo que hacen y ver sus pistas.

**Architecture:** aplicación Svelte sin servidor en GitHub Pages. Todas las reglas viven en funciones de Postgres; el
navegador solo llama a esas funciones y nunca toca tablas. Una Edge Function gestiona las cuentas.

**Tech Stack:** Svelte 5, Vite 8, TypeScript, Vitest 5, Testing Library, PGlite (Postgres para pruebas, sin Docker),
supabase-js 2, Supabase, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-30-cuadripuntos-design.md`

**Alcance:** fases 1 a 4 del diseño. La fase 5 (clasificación y destape) tendrá su propio plan; hace falta antes del
6 de enero de 2028. Aquí ya quedan protegidos los totales y cerrados los años destapados.

## Global Constraints

- Node 24.15 o posterior. Instalar las últimas versiones estables y versionar `package-lock.json`.
- Interfaz, identificadores propios y mensajes de commit en español. Identificadores sin tildes ni eñes.
- El repositorio es público: sin nombres reales, contraseñas, claves secretas ni copias de datos.
- Ninguna tabla en el esquema `public`. Ninguna función devuelve totales, puestos ni registros ajenos de un año sin
  destapar, tampoco al administrador.
- Toda función expuesta: `security definer set search_path = ''`, empieza por `privado.yo()` y solo tiene `execute`
  para `authenticated` (o `service_role` si se indica).
- Zona horaria de todas las reglas: `Europe/Madrid`. La fecha de «hoy» viene siempre del servidor.
- Textos: contraste mínimo de 4,5:1; zonas táctiles de 44 px; de 320 px en adelante sin desplazamiento horizontal;
  tipografías propias por debajo de 200 KB; todo utilizable con teclado y con el texto al 200 %; respetar
  `prefers-reduced-motion`.
- Colores: tinta `#17161f`, tomate `#ff5a38`, azul `#2b48e0`, sol `#ffc72e`, menta `#1fae7c`, rosa `#ffb0cf`, cielo
  `#9fd4ff`, lila `#d9d5e6`, lima `#c9e265`, blanco.
- Commits en la rama `primera-version`. No publicar ni crear nada en Supabase o GitHub sin el permiso del usuario.

## Review Focus

1. **Id escrito con mayúscula o espacios** (los móviles lo hacen solos): debe entrar igual. → Tarea 3
2. **Doble toque en «Registrar» con mala conexión:** un solo registro. → Tareas 7 y 8
3. **Móvil con la hora mal puesta o en otro país:** «Hoy» es la fecha del servidor. → Tarea 8
4. **«Pádel», «padel » y «PADEL»:** la misma actividad, no tres. → Tarea 5
5. **Bloqueo o sesión caducada con la web abierta:** vuelve a Entrar con un mensaje, sin pantalla rota. → Tarea 3

## Archivos

```
supabase/migrations/   20270101000001_base.sql  …02_actividades.sql  …03_registros.sql  …04_pistas.sql  …05_copia.sql
supabase/functions/admin-usuarios/   index.ts (entrada)  logica.ts (probable sin red)
src/lib/        supabase.ts  api.ts  errores.ts  ruta.svelte.ts  fechas.ts  sesion.svelte.ts  tipos.ts
src/estilos/    app.css (colores, tipografía, base)
src/componentes/ Marco  CuadroPersona  Respuesta  CuentaAtras  TableroAnio  DiezCuadros  Estado
src/pantallas/  Entrar  Inicio  Registrar  MisRegistros  Actividades  Proponer  Temporadas  Cuenta  Administracion
tests/bd/       bd.ts (arnés) y un archivo por migración
tests/web/      un archivo por pantalla
.github/workflows/publicar.yml
```

---

### Task 1: Base de la web, estilo y publicación

**Files:** Create: `package.json`, `vite.config.ts`, `index.html`, `src/main.ts`, `src/App.svelte`, `src/estilos/app.css`,
`.github/workflows/publicar.yml`, `.env.example`, `tests/web/app.test.ts`. Modify: `.gitignore`, `README.md`

**Interfaces — Produces:** órdenes `npm run dev | check | test | build`; variables CSS `--tinta --tomate --azul --sol
--menta --rosa --cielo --lila --lima`; clases `.titular` (Dela Gothic One) y `.boton`, `.boton-principal`, `.boton-azul`.

- [ ] **Paso 1:** crear la rama `primera-version` y hacer un commit con `CLAUDE.md`, `.gitignore` y `docs/`.
- [ ] **Paso 2:** generar la plantilla `svelte-ts` de Vite en una carpeta temporal y traer solo lo necesario. Añadir
  `vitest`, `jsdom`, `@testing-library/svelte`, `@electric-sql/pglite`, `@supabase/supabase-js`,
  `@fontsource/dela-gothic-one` y `@fontsource-variable/onest`. Si `svelte-check` no admite la última versión de
  TypeScript, usar la más alta que admita. `base: '/cuadripuntos/'`. En Vitest, dos proyectos: `bd` (entorno node) y
  `web` (jsdom).
- [ ] **Paso 3: prueba que falla** (`tests/web/app.test.ts`)

```ts
test('muestra el nombre de la web', () => {
  render(App)
  expect(screen.getByText('Cuadripuntos')).toBeInTheDocument()
})
```

- [ ] **Paso 4:** `npm test` → falla. Implementar `App.svelte` y `app.css` según «Dirección visual» de `CLAUDE.md`; solo
  el subconjunto latino de cada fuente. `index.html` con `lang="es"` y `<meta name="robots" content="noindex">`.
- [ ] **Paso 5:** `npm run check && npm test && npm run build` → todo correcto, y los `.woff2` de `dist/` suman menos de
  200 KB.
- [ ] **Paso 6:** `publicar.yml`: en cada push a `main`, `npm ci`, `check`, `test`, `build` y despliegue con las acciones
  oficiales de Pages. En pull requests, lo mismo sin desplegar. `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`
  salen de las variables del repositorio.
- [ ] **Paso 7:** commit `Base de la web y publicación`.

### Task 2: Base de datos, personas y calendario

**Files:** Create: `supabase/migrations/20270101000001_base.sql`, `tests/bd/bd.ts`, `tests/bd/base.test.ts`

**Interfaces — Produces:**
- Tabla `privado.persona(id uuid pk, auth_id uuid unique null → auth.users on delete set null, usuario text unique,
  nombre text, inicial text, color text unique, activa bool, admin bool)`. `usuario` cumple `^[a-z0-9_-]{2,20}$`.
- `privado.ahora() timestamptz`, `privado.hoy() date`, `privado.destape(anio int) timestamptz`,
  `privado.destapado(anio int) bool`, `privado.yo() uuid` (id de la persona activa; si no, error `SIN_ACCESO`),
  `privado.exigir_admin() void` (error `SOLO_ADMIN`)
- `public.mi_perfil() → {id, usuario, nombre, inicial, color, admin}`
- `public.personas_activas() → [{id, nombre, inicial, color}]`
- `public.estado_temporada() → {hoy, anio, proximo_destape, dias, margen_anio, destapados}`
- Errores: siempre `raise exception using message = '<CODIGO>'`; datos extra en `detail`.
- Arnés de pruebas:

```ts
export interface Bd {
  sql<T>(texto: string, params?: unknown[]): Promise<T[]>          // como dueño
  fijarAhora(iso: string): Promise<void>                            // sustituye privado.ahora()
  como(usuario: string | null): {                                   // null = anon
    rpc<T>(funcion: string, args?: Record<string, unknown>): Promise<T>
    sql<T>(texto: string): Promise<T[]>
  }
  id(usuario: string): string
}
export async function crearBd(): Promise<Bd>  // 8 personas: ana (admin) benat carla dani eva iker jon maite
```

- [ ] **Paso 1: arnés.** Antes de las migraciones, PGlite recibe esta imitación de Supabase. Concede permisos de más a
  propósito, para que las pruebas fallen si la migración no los retira:

```sql
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
```

  `como()` abre una transacción con `set local role` y `set_config('request.jwt.claim.sub', …, true)`. `fijarAhora` usa
  `create or replace function`, nunca un ajuste que un cliente pudiera cambiar en producción.
- [ ] **Paso 2:** comprobar que PGlite resuelve `now() at time zone 'Europe/Madrid'`. Si no puede, parar y proponer al
  usuario un segundo proyecto de Supabase para pruebas.
- [ ] **Paso 3: pruebas que fallan** (`base.test.ts`)

```ts
test.each([
  ['2027-01-03T12:00:00+01:00', { anio: 2027, proximo_destape: '2028-01-06', dias: 368, margen_anio: null, destapados: [] }],
  ['2027-06-14T12:00:00+02:00', { anio: 2027, proximo_destape: '2028-01-06', dias: 206, margen_anio: null, destapados: [] }],
  ['2028-01-03T12:00:00+01:00', { anio: 2028, proximo_destape: '2028-01-06', dias: 3, margen_anio: 2027, destapados: [] }],
  ['2028-01-05T22:59:59Z',      { anio: 2028, proximo_destape: '2028-01-06', dias: 1, margen_anio: 2027, destapados: [] }],
  ['2028-01-05T23:00:00Z',      { anio: 2028, proximo_destape: '2029-01-06', dias: 366, margen_anio: null, destapados: [2027] }],
])('temporada en %s', async (ahora, esperado) => {
  await bd.fijarAhora(ahora)
  expect(await bd.como('ana').rpc('estado_temporada')).toMatchObject(esperado)
})
test('una persona bloqueada pierde el acceso al momento', async () => {
  await bd.sql(`update privado.persona set activa = false where usuario = 'dani'`)
  await expect(bd.como('dani').rpc('mi_perfil')).rejects.toThrow('SIN_ACCESO')
})
test('nadie lee tablas ni usa funciones internas', async () => {
  for (const quien of ['ana', 'benat', null])
    await expect(bd.como(quien).sql('select * from privado.persona')).rejects.toThrow(/permission denied/)
  await expect(bd.como(null).rpc('mi_perfil')).rejects.toThrow(/permission denied/)
})
test('no hay tablas en public y todas las de privado tienen RLS', async () => { /* consulta pg_class: 0 filas en ambos casos */ })
```

- [ ] **Paso 4:** ejecutar, ver el fallo e implementar la migración. Empieza retirando los permisos por defecto de
  `public` (tablas, secuencias y funciones, también a `PUBLIC`). La primera temporada es 2027.
- [ ] **Paso 5:** `npx vitest run --project bd` → correcto. Commit `Personas y calendario de temporadas`.

### Task 3: Entrar y marco de la aplicación

**Files:** Create: `src/lib/*.ts`, `src/componentes/{Marco,CuadroPersona,Estado}.svelte`, `src/pantallas/Entrar.svelte`,
`tests/web/{entrar,marco,errores}.test.ts`. Modify: `src/App.svelte`

**Interfaces**
- Consumes: `mi_perfil`, `estado_temporada`
- Produces:
  - `entrar(usuario: string, contrasena: string): Promise<void>`, `salir(): Promise<void>`
  - `sesion: { perfil: Perfil | null; aviso: string | null }`
  - `llamar<T>(funcion: string, args?: object): Promise<T>`: lanza `ErrorApp { codigo: string; mensaje: string; detalle?: string }`
  - `correoInterno(usuario: string): string` → `<usuario recortado y en minúsculas>@cuadripuntos.invalid`
  - `ruta.actual: string`, `ir(ruta: string): void`. Rutas: `#/`, `#/registrar`, `#/mis-registros`, `#/actividades`,
    `#/proponer`, `#/temporadas`, `#/cuenta`, `#/administracion`
  - `Marco` recibe `pendientes: number`; `CuadroPersona` recibe `persona` y `elegida?: boolean`; `Estado` recibe
    `cargando`, `error` y `reintentar`

- [ ] **Paso 1: pruebas que fallan**

```ts
test('acepta el id con mayúsculas y espacios', () => expect(correoInterno('  Ana ')).toBe('ana@cuadripuntos.invalid'))
test('el error no aclara qué dato falla', async () => {
  /* signInWithPassword simulado devuelve error de credenciales */
  expect(await screen.findByRole('alert')).toHaveTextContent('El usuario o la contraseña no coinciden.')
  expect(screen.getByLabelText('Usuario')).toHaveValue('ana')   // lo escrito se conserva
})
test('SIN_ACCESO cierra la sesión y lo explica en Entrar', async () => {
  expect(await screen.findByText('Tu sesión se ha cerrado. Vuelve a entrar.')).toBeInTheDocument()
})
test('la barra marca la sección actual y cuenta los pendientes', () => {
  expect(screen.getByRole('link', { name: /Inicio.*2 pendientes/ })).toHaveAttribute('aria-current', 'page')
})
test('un código desconocido da un mensaje útil', () =>
  expect(mensajeDe('XYZ')).toBe('Algo ha fallado. Inténtalo de nuevo.'))
```

- [ ] **Paso 2:** implementar. Un 401 o `SIN_ACCESO` en cualquier llamada cierra la sesión. Sin conexión: «No hay conexión.
  Lo que has escrito sigue aquí.» con «Reintentar». El campo de usuario lleva `autocapitalize="none"` y
  `autocomplete="username"`. Bajo el botón «Entrar»: «¿No recuerdas la contraseña? Pídesela al administrador».
- [ ] **Paso 3:** `Marco`: barra inferior con Inicio, Actividades, Registrar y Temporadas hasta 899 px; columna izquierda
  desde 900 px. Cuadro con la inicial arriba a la derecha, que lleva a `#/cuenta`.
- [ ] **Paso 4:** pruebas correctas; revisar a 320, 375 y 1280 px en el navegador. Commit `Entrar y navegación`.

### Task 4: Administrar personas y tu cuenta

**Files:** Create: `supabase/functions/admin-usuarios/{index,logica}.ts`, `src/pantallas/{Administracion,Cuenta}.svelte`,
`tests/web/{logica-admin,administracion,cuenta}.test.ts`. Modify: `20270101000001_base.sql`, `tests/bd/base.test.ts`

**Interfaces — Produces:**
- `public.admin_personas() → [{id, usuario, nombre, inicial, color, activa, admin, con_acceso}]` (solo administrador)
- `public.admin_editar_persona(p_id, p_nombre, p_inicial, p_color) void`
- Solo para `service_role`: `srv_crear_persona(p_auth_id, p_usuario, p_nombre, p_inicial, p_color) uuid`,
  `srv_vincular(p_id, p_auth_id) void`, `srv_activar(p_id, p_activa) uuid` (devuelve `auth_id`)
- `manejar(accion: Accion, deps: Deps): Promise<{ estado: number; cuerpo: object }>`, con
  `Accion = {tipo:'crear', usuario, nombre, inicial, color, contrasena} | {tipo:'dar_acceso', id, contrasena} |
  {tipo:'contrasena', id, contrasena} | {tipo:'bloquear', id} | {tipo:'desbloquear', id}`

- [ ] **Paso 1: pruebas que fallan**

```ts
test('quien no es administrador recibe 403 y no se toca nada')
test('si falla crear la persona, se borra la cuenta recién creada')      // deps.borrarCuenta llamado con su id
test('bloquear desactiva primero en la base de datos y después en Auth')
test('el administrador no puede bloquearse: NO_A_TI')
test('contraseña de menos de 8 caracteres: CONTRASENA_CORTA')
// base de datos
await expect(bd.como('benat').rpc('admin_personas')).rejects.toThrow('SOLO_ADMIN')
await expect(bd.como('ana').rpc('srv_activar', { p_id: bd.id('dani'), p_activa: false })).rejects.toThrow(/permission denied/)
```

- [ ] **Paso 2:** implementar `logica.ts` sin importar nada de Deno. `index.ts` usa `withSupabase({ auth: 'user' })` de
  `npm:@supabase/server@1`, comprueba con la sesión de quien llama que `mi_perfil().admin` es cierto y pasa a `manejar`
  las operaciones con `supabaseAdmin`. Bloquear usa `ban_duration: '876000h'`; desbloquear, `'none'`. Mantener
  `verify_jwt` activo y responder a las peticiones `OPTIONS`.
- [ ] **Paso 3:** pantallas. Administración solo aparece si `perfil.admin`. Tu cuenta: contraseña actual, nueva (mínimo 8) y
  «Cerrar sesión»; antes de cambiarla, comprobar la actual volviendo a entrar.
- [ ] **Paso 4:** pruebas correctas. Commit `Administración de personas`.

### Task 5: Actividades y votaciones (reglas)

**Files:** Create: `supabase/migrations/20270101000002_actividades.sql`, `tests/bd/actividades.test.ts`. Modify:
`20270101000001_base.sql` (las funciones `srv_*` que cambian quién está activo llaman a `cerrar_propuestas` antes y después)

**Interfaces — Produces:**
- Tablas `privado.actividad(id, nombre, clave unique, categoria, tipo, aprobada_el date, retirada_desde int null)`,
  `privado.valor(actividad_id, anio, puntos, pk(actividad_id, anio))`, `privado.propuesta`, `privado.voto`
- Categorías: `deporte comida planes viajes retos`. Tipos: `compartida individual`. Puntos: entero de 1 a 10.
- `privado.puntos(actividad uuid, anio int) int`: el valor con mayor `anio` que no supere el pedido
- `privado.cerrar_propuestas() void`: cierra lo vencido o votado por todos y fija el resultado
- `public.proponer_alta(p_nombre, p_categoria, p_tipo, p_puntos) uuid`, `proponer_cambio(p_actividad, p_puntos) uuid`,
  `proponer_retirada(p_actividad) uuid`, `retirar_propuesta(p_propuesta) void`
- `public.votar(p_propuesta, p_si boolean) void`: con `null` quita el voto
- `public.votaciones_abiertas() → [{id, tipo, nombre, categoria, tipo_actividad, puntos, puntos_antes, autor, vence_en,
  han_votado, activas, mi_voto, es_mia}]`
- `public.catalogo() → [{id, nombre, categoria, tipo, puntos, puntos_proximo_anio, retirada_desde, aprobada_el}]`
- `public.ultimas_votaciones() → [{nombre, tipo, aprobada, si, no, cerrada_el}]` (10 últimas, sin decir quién votó qué)
- `public.admin_corregir_actividad(p_id, p_nombre, p_categoria) void`

- [ ] **Paso 1: pruebas que fallan.** Una por línea, con estos valores (8 activas salvo que se diga):

| Prueba | Situación | Resultado |
|---|---|---|
| mayoría | proponente + 2 sí, 1 no; pasan 7 días | aprobada |
| empate | 2 sí, 2 no; pasan 7 días | rechazada |
| participación | 3 sí, 0 no; pasan 7 días | rechazada |
| participación justa | 4 sí; pasan 7 días | aprobada |
| antes de tiempo | votan las 8 | se cierra en ese momento |
| aún abierta | 4 sí a los 6 días y 23 h | sigue abierta |
| bloqueo posterior | rechazada por participación (3 de 8) y luego se bloquean dos | sigue rechazada |
| bloqueo durante | votan 7 y se bloquea a la octava | se cierra; los votos de bloqueados no cuentan |
| nombre repetido | existe «Pádel»; se propone «padel » o «PADEL» | `NOMBRE_REPETIDO` |
| cambio de puntos | de 5 a 8, aprobado en junio de 2027 | `puntos(…, 2027) = 5`, `puntos(…, 2028) = 8` |
| cambio en enero | abierto el 28/12/2027, cierra el 04/01/2028 | se aplica desde 2029 |
| retirada | aprobada en 2027 | disponible en 2027, no en 2028 |
| dos propuestas | segunda sobre la misma actividad | `YA_HAY_PROPUESTA` |
| fuera de rango | 0, 11 | `PUNTOS_NO_VALIDOS` |
| retirar propuesta ajena | benat sobre la de ana | `NO_ES_TUYA` |
| secreto del voto | `votaciones_abiertas` con votos emitidos | no contiene `si`, `no` ni quién ha votado |

- [ ] **Paso 2:** implementar. Aprobada si `si > no` y `2 * (si + no) >= activas`. Una propuesta vencida se cierra con
  fecha de su vencimiento, no la de la consulta. `clave` es el nombre recortado, en minúsculas, sin tildes y con espacios
  simples. Toda función pública de esta tarea llama primero a `cerrar_propuestas()`, que bloquea las filas que cierra.
- [ ] **Paso 3:** pruebas correctas. Commit `Reglas de actividades y votaciones`.

### Task 6: Pantallas de actividades

**Files:** Create: `src/pantallas/{Actividades,Proponer}.svelte`, `src/componentes/Respuesta.svelte`,
`tests/web/{actividades,proponer}.test.ts`

**Interfaces**
- Consumes: las funciones públicas de la Tarea 5
- Produces: `Respuesta` recibe `titulo`, `detalle`, `opciones: [{texto, valor: boolean}, …]`,
  `responder(valor: boolean | null): Promise<void>` y muestra el resultado con «Deshacer», que llama con `null`

- [ ] **Paso 1: pruebas que fallan:** votar muestra «✓ Sí» y «Deshacer», y al deshacer vuelven los botones; si falla el
  envío, vuelven los botones con el error; el último voto avisa «Eres la última persona en votar: al responder se cierra»;
  «Proponer actividad» conserva lo escrito tras `NOMBRE_REPETIDO` y muestra «Ya existe una actividad con ese nombre.».
- [ ] **Paso 2:** implementar. Primero «Votaciones abiertas» («Han votado 4 de 8. Quedan 3 días.»), después el catálogo por
  categorías y al final «Últimas votaciones». Cada actividad del catálogo ofrece «Registrar», «Cambiar puntos» y
  «Retirar»; las dos últimas abren una propuesta y avisan de que se aplicaría en enero. Los colores de categoría: deporte tomate, comida rosa, planes menta, viajes
  cielo, retos lila. Catálogo vacío: «Aún no hay actividades. Propón la primera».
- [ ] **Paso 3:** pruebas correctas y revisión a 320 y 1280 px. Commit `Pantallas de actividades`.

### Task 7: Registros y confirmaciones (reglas)

**Files:** Create: `supabase/migrations/20270101000003_registros.sql`, `tests/bd/registros.test.ts`

**Interfaces — Produces:**
- `privado.registro(id, actividad_id, fecha, creado_por, creado_en, unique(id, actividad_id, fecha))`
- `privado.participacion(registro_id, persona_id, actividad_id, fecha, estado)`, con clave ajena
  `(registro_id, actividad_id, fecha)` hacia `registro` y `on update cascade on delete cascade`. Estados:
  `sin_responder confirmada no_estuvo`. Índice único parcial `(persona_id, actividad_id, fecha) where estado =
  'confirmada'`: garantiza «una vez al día» aunque lleguen dos peticiones a la vez.
- Vista `privado.puntuan(registro_id, persona_id, actividad_id, fecha, anio, puntos)`: participaciones confirmadas de
  registros individuales o con al menos dos confirmadas
- `public.registrar(p_actividad, p_fecha, p_con uuid[]) → {id, falta: [nombres]}`
- `public.responder(p_registro, p_estuve boolean, p_actividad, p_fecha) void`: actividad y fecha son las que se tenían
  delante; si el registro ya no las tiene, `HA_CAMBIADO` y no se toca nada. `null` vuelve a *sin responder*; sirve también para que quien
  registra se quite
- `public.editar_registro(p_registro, p_actividad, p_fecha, p_con uuid[]) void`, `borrar_registro(p_registro) void`,
  `anadir_personas(p_registro, p_con uuid[]) void`
- `public.mis_registros(p_anio) → [{id, actividad, nombre, categoria, puntos, fecha, es_mio, mi_estado, puntua, editable,
  personas: [{id, nombre, estado}]}]`
- `public.pendientes() → [{registro, nombre, fecha, creado_por, personas}]`, de más antiguo a más reciente

- [ ] **Paso 1: pruebas que fallan**

| Prueba | Situación | Resultado |
|---|---|---|
| individual | ana registra «Correr» | puntúa ana |
| compartida | ana registra tenis con benat | nadie puntúa; al confirmar benat, puntúan los dos |
| de cuatro | carla no responde, dani dice que no | puntúan ana y benat |
| baja a uno | benat cambia a «no estuve» | deja de puntuar ana |
| dos veces el mismo día | ana repite tenis | `YA_CUENTA` |
| dos peticiones iguales a la vez | `Promise.allSettled` de dos `registrar` | una correcta y otra `YA_CUENTA` |
| ya pendiente | benat registra tenis teniendo el de ana sin responder | `YA_PENDIENTE`, con el id en `detail` |
| sin chivarse | carla registra tenis con benat, que ya tiene otro ese día | se acepta; benat recibe `YA_CUENTA` al confirmar |
| futuro | fecha de mañana | `FECHA_FUTURA` |
| antes de 2027 | 2026-12-31 | `FECHA_NO_VALIDA` |
| 2027 hacia atrás | aprobada en junio, fecha de febrero de 2027 | se acepta |
| 2028 hacia atrás | aprobada en junio de 2028, fecha de mayo de 2028 | `ANTES_DE_APROBARSE` |
| Nochevieja | el 03/01/2028, fecha 31/12/2027 | se acepta con el valor de 2027 |
| año destapado | el 06/01/2028, registrar, responder, editar o borrar algo de 2027 | `ANIO_CERRADO` |
| editar con confirmados | benat ya confirmó | `YA_CONFIRMADO` |
| editar la fecha | carla había dicho que no | vuelve a `sin_responder` |
| tarjeta antigua | ana cambia fecha o actividad y benat responde a lo que veía antes (sí, no o deshacer) | `HA_CAMBIADO`, sin cambios |
| ajeno | dani responde a algo en lo que no está | `NO_PARTICIPAS` |
| compartida sin nadie | `p_con` vacío o solo quien registra | `FALTA_GENTE` |
| persona bloqueada en `p_con` | dani bloqueado | `PERSONA_NO_VALIDA` |
| secreto | `mis_registros` y `pendientes` de dani | nada de ana y benat, ni ningún total |

- [ ] **Paso 2:** implementar. El año de un registro es el de su fecha y los puntos salen de `privado.puntos(actividad,
  año)`. Convertir la violación del índice único en `YA_CUENTA`.
- [ ] **Paso 3:** pruebas correctas. Commit `Reglas de registros y confirmaciones`.

### Task 8: Registrar y «Lo que has apuntado»

**Files:** Create: `src/pantallas/{Registrar,MisRegistros}.svelte`, `src/lib/fechas.ts`,
`tests/web/{registrar,mis-registros,fechas}.test.ts`

**Interfaces**
- Consumes: Tarea 7, `catalogo`, `personas_activas`, `estado_temporada().hoy`
- Produces: `fechaLarga('2027-06-12') → 'sábado 12 de junio'`, `ayer(hoy: string): string`

- [ ] **Paso 1: pruebas que fallan**

```ts
test('dos toques seguidos envían un solo registro', …)          // registrar llamado 1 vez; el botón queda desactivado
test('«Hoy» es la fecha del servidor aunque el móvil diga otra', async () => {
  vi.setSystemTime('2027-06-20'); /* estado_temporada.hoy = '2027-06-14' */
  expect(registrar).toHaveBeenCalledWith(expect.objectContaining({ p_fecha: '2027-06-14' }))
})
test('«Con quién» solo aparece en actividades compartidas', …)
test('al terminar dice quién falta', …)                          // «Apuntado. Falta que confirme Beñat.» y «Deshacer»
test('YA_PENDIENTE ofrece confirmar lo que ya existe', …)        // «Beñat ya lo apuntó. ¿Es lo mismo?» → responder(id, true, actividad, fecha)
test('si falla la conexión, lo elegido sigue ahí', …)
test('la lista muestra el valor de cada registro y ninguna suma', …)
```

- [ ] **Paso 2:** implementar Registrar en una sola pantalla: qué (las 5 usadas hace poco primero y buscador que ignora
  tildes), con quién (cuadros de color con inicial y nombre) y cuándo (Hoy, Ayer, Otro día). Admite `?actividad=<id>`.
- [ ] **Paso 3:** implementar la lista por meses, con el estado en palabras («Puntúa», «Falta otra confirmación», «No
  estuviste») y las acciones que permita `editable`. Borrar se puede deshacer durante 6 segundos antes de enviarse.
- [ ] **Paso 4:** pruebas correctas y revisión a 320 y 1280 px. Commit `Registrar y corregir`.

### Task 9: Inicio, pistas y Temporadas

**Files:** Create: `supabase/migrations/20270101000004_pistas.sql`, `src/pantallas/{Inicio,Temporadas}.svelte`,
`src/componentes/{CuentaAtras,TableroAnio,DiezCuadros}.svelte`, `tests/bd/pistas.test.ts`, `tests/web/inicio.test.ts`

**Interfaces**
- Consumes: `privado.puntuan`, `pendientes`, `votaciones_abiertas`, `estado_temporada`, `Respuesta`
- Produces: `public.mis_pistas(p_anio) → {faltan: int} | {faltan: 0, categorias: [{categoria, decimos}], meses: int[12],
  mejor_mes: int, companero: {id, nombre} | null}`

- [ ] **Paso 1: pruebas que fallan**

```ts
// ana: tenis (deporte, 5) ×2 en marzo, cena (comida, 6) en marzo, museo (planes, 2, individual) ×2 en enero
expect(await pistas('ana')).toEqual({ faltan: 0,
  categorias: [{ categoria: 'deporte', decimos: 5 }, { categoria: 'comida', decimos: 3 }, { categoria: 'planes', decimos: 2 }],
  meses: [1, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0], mejor_mes: 3, companero: { id: bd.id('benat'), nombre: 'Beñat' } })
test('tres categorías iguales suman diez cuadros', …)     // decimos: [4, 3, 3], en el orden fijo de categorías
test('con 3 registros que puntúan solo dice que faltan 2', …)   // toEqual({ faltan: 2 })
test('ninguna función expuesta devuelve totales', …)      // recorre todas las de authenticated como ana y como benat:
                                                          // ninguna clave total|suma|puesto|clasificacion
```

- [ ] **Paso 2:** implementar. Décimos por el método del resto mayor; los empates, por el orden `deporte comida planes viajes
  retos`. Tamaño de cada mes: `ceil(4 * puntos_mes / puntos_mejor_mes)`. Mes o compañero empatados: el más reciente.
- [ ] **Paso 3:** Inicio en el orden del diseño: cuenta atrás, colores del grupo, «Te toca», «Tu año, a puntos» y enlace «Lo que
  has apuntado». Las respuestas a quedadas usan «Estuve» y «No estuve». Textos: sin pendientes, «Nada pendiente. Sal a
  hacer algo»; sin pistas, «Te faltan N registros para ver tus pistas»; en el margen, «Quedan N días para confirmar lo de
  2027». Con 1, en singular. Los datos se refrescan al volver a la pestaña. Dos columnas desde 900 px.
- [ ] **Paso 4:** los tableros llevan un texto equivalente para lectores de pantalla («Marzo, tu mejor mes»). Temporadas
  muestra el año en curso tapado, con la cuenta atrás y «Aquí aparecerá 2027 cuando se destape».
- [ ] **Paso 5:** pruebas correctas. Comparar con la opción C de `.superpowers/bocetos/estilo-v1.html` a 375 px y revisar a
  320 y 1280 px. Commit `Inicio y pistas`.

### Task 10: Copia de seguridad

**Files:** Create: `supabase/migrations/20270101000005_copia.sql`, `tests/bd/copia.test.ts`. Modify: `Administracion.svelte`,
`README.md`

**Interfaces — Produces:** `public.admin_copia() → {version: 1, creada_en, tablas: {…}}` (solo administrador; todas las
tablas de `privado`, sin contraseñas ni `auth_id`) y `privado.restaurar(p_copia jsonb) void` (solo el dueño, y solo con la
base vacía: error `NO_VACIA`)

- [ ] **Paso 1: prueba que falla:** llenar una base con todos los casos de la Tarea 7, copiarla, restaurarla en otra vacía y
  comparar: `admin_copia().tablas` idéntico en ambas y `mis_pistas` igual tras vincular de nuevo las cuentas. `benat`
  recibe `SOLO_ADMIN`.
- [ ] **Paso 2:** implementar. El botón «Descargar copia de seguridad» avisa antes: «El archivo contiene los registros de
  todo el mundo. Si lo abres, te estropeas la sorpresa.». Nombre: `cuadripuntos-AAAA-MM-DD.json`.
- [ ] **Paso 3:** explicar en `README.md` cómo restaurar: migraciones, `privado.restaurar`, vincular al administrador y «Dar
  acceso» al resto con contraseñas nuevas. Commit `Copia de seguridad`.

### Task 11: Puesta en marcha

**Files:** Create: `scripts/comprobar-secreto.mjs`. Modify: `README.md`, `CLAUDE.md`

Cada paso marcado con 👤 necesita al usuario.

- [ ] **Paso 1** 👤: con su permiso, y tras enseñarle el coste, crear el proyecto de Supabase en una región europea. Aplicar
  las migraciones y desplegar `admin-usuarios`.
- [ ] **Paso 2** 👤: en Authentication, desactivar el registro de usuarios nuevos y fijar en 8 el mínimo de la contraseña.
- [ ] **Paso 3** 👤: el usuario crea su cuenta de Auth en el panel, con el correo `<su id>@cuadripuntos.invalid` y la
  contraseña que él elija. El SQL del `README.md` la vincula como administrador. Si Supabase rechaza el dominio
  `.invalid`, cambiar la constante en `src/lib/supabase.ts` y `logica.ts` por un subdominio de un dominio del usuario.
- [ ] **Paso 4:** revisar los avisos de seguridad de Supabase (`get_advisors`) y corregir los que apliquen.
- [ ] **Paso 5** 👤: guardar las dos variables públicas en GitHub y activar Pages con origen «GitHub Actions». Con su permiso,
  subir la rama, abrir la pull request y fusionarla.
- [ ] **Paso 6:** `comprobar-secreto.mjs` pide usuario y contraseña de una persona de prueba, que escribe el usuario en su
  terminal, y llama a la API por fuera de la web. Resultado esperado: ninguna tabla accesible, ninguna función `srv_*` ni
  de `privado`, ningún registro ajeno y registro público rechazado.
- [ ] **Paso 7:** en la web publicada, comprobar el recorrido completo con dos personas de prueba: proponer, votar, registrar,
  confirmar, deshacer y bloquear a una con la sesión abierta. Después, borrar los datos de prueba con permiso del usuario.
- [ ] **Paso 8** 👤: alguien de la cuadrilla registra una quedada desde su móvil, sin ayuda. Objetivo: menos de 20 segundos.
- [ ] **Paso 9:** actualizar el estado en `CLAUDE.md` y anotar que falta el plan de la fase 5. Commit `Puesta en marcha`.
