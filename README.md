# cuadripuntos
Página web para contar puntos de cuadrilla en diferentes actividades


## Desarrollo

Hace falta Node 24.15 o posterior. `npm install` y después `npm run dev`; `npm run check`, `npm test` y `npm run build`
para comprobar.

El `.npmrc` lleva `bin-links=false` para que se pueda instalar en discos sin enlaces simbólicos (exFAT), así que los
scripts llaman a cada herramienta con `node node_modules/...` y `npx` no funciona.

## Probar en el navegador sin Supabase

`scripts/servidor-local.ts` imita lo justo de Supabase sobre un Postgres en memoria (PGlite) con las migraciones
reales. Es solo para desarrollo: los datos son inventados, se pierden al pararlo y nada de él entra en `dist/`.

1. Crea `.env.local` (git lo ignora) con estos dos valores:

   ```
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=clave-local
   ```

2. En una terminal, `npm run servidor`. Escucha solo en `127.0.0.1:54321`.
3. En otra, `npm run dev` y abre la dirección que indique.

Personas inventadas: `ana` (administra), `benat`, `carla`, `dani`, `eva`, `iker`, `jon` y `maite`. Todas entran con la
contraseña de desarrollo `cuadros-y-puntos`. El mismo servidor imita la Edge
Function `admin-usuarios` con su lógica de verdad, así que Administración funciona en local.

Para fijar la fecha del servidor: `CUADRIPUNTOS_AHORA=2028-01-03T12:00:00+01:00 npm run servidor`.

Para usar un proyecto de Supabase de verdad, pon sus valores en `.env.local` (ver `.env.example`).

## Primer arranque: quién administra

Solo la primera vez, con el proyecto de Supabase recién creado y sus migraciones aplicadas. **Si vas a restaurar una
copia, sáltatelo**: la copia ya trae a quien administra.

1. En el panel de Supabase, **Authentication → Users → Add user → Create new user**. El correo es tu usuario seguido de
   `@cuadripuntos.invalid`, en minúsculas; no es un correo de verdad. Elige la contraseña con la que entrarás y deja
   marcado «Auto Confirm User».
2. En **SQL Editor**, pega esto, cambia `tu-usuario` (sale dos veces), `Tu nombre`, tu inicial y tu color, y pulsa
   **Run**. El usuario es el del paso 1, sin la arroba ni lo que sigue.

   ```sql
   insert into privado.persona (auth_id, admin, usuario, nombre, inicial, color)
   select id, true, 'tu-usuario', 'Tu nombre', 'T', '#ff5a38'
   from auth.users where email = 'tu-usuario' || '@cuadripuntos.invalid'
   returning usuario, nombre;
   ```

   Debe salir una fila con tu usuario y tu nombre. Si no sale ninguna, el usuario no coincide con el correo del paso 1.
3. Entra en la web y crea a las demás personas en **Administración**.

## Copia de seguridad

El plan gratuito de Supabase no ofrece copias que se puedan descargar: **este archivo es lo único que permite recuperar
la historia del grupo.**

### Hacerla

En la web, **Administración → Descargar copia de seguridad**. Se guarda un archivo `cuadripuntos-AAAA-MM-DD.json`.

- Contiene los registros de todo el mundo: si lo abres, te estropeas la sorpresa. No lleva contraseñas.
- Descarga una al mes y otra antes de cualquier cambio en Supabase, y guárdalas en dos sitios privados. Conserva también
  las antiguas.
- No la subas a este repositorio, que es público, ni la mandes al grupo.

### Restaurarla

Si Supabase solo ha pausado el proyecto, no hace falta: se reactiva desde su panel.

La copia se restaura **en un proyecto nuevo y vacío**; en uno que ya tenga datos se niega. No borres el proyecto anterior
hasta comprobar que todo está en el nuevo. No hace falta escribir ninguna clave en ningún archivo.

1. **Crea las tablas.** En el proyecto nuevo de Supabase, abre **SQL Editor** y ejecuta de uno en uno, por orden, los
   archivos de `supabase/migrations`: pega el contenido, pulsa **Run**, borra y sigue con el siguiente.
2. **Restaura la copia.** Abre el archivo con un editor de texto sencillo, como el Bloc de notas (no Word), selecciona
   todo y cópialo. Pega esto en **SQL Editor**, sustituye la línea del medio por lo copiado y pulsa **Run**:

   ```sql
   select privado.restaurar($copia$
   PEGA AQUÍ EL CONTENIDO DEL ARCHIVO
   $copia$);
   ```

   Si termina sin error, está todo. Si da error, no se ha guardado nada; mira la tabla de abajo.
3. **Vuelve a entrar tú.** Las cuentas y las contraseñas no van en la copia. Crea la tuya como en el paso 1 de «Primer
   arranque», con el mismo usuario que tenías, y vincúlala con esto, que no hay que cambiar:

   ```sql
   update privado.persona set auth_id = cuenta.id
   from auth.users as cuenta
   where persona.admin and cuenta.email = persona.usuario || '@cuadripuntos.invalid'
   returning persona.usuario, persona.nombre;
   ```

   Debe salir una fila con tu usuario y tu nombre. Si no sale ninguna, el correo de la cuenta no es tu usuario seguido
   de `@cuadripuntos.invalid`.
4. **Conecta la web al proyecto nuevo.** Despliega en él la función `admin-usuarios` (carpeta `supabase/functions`) y
   desactiva el registro de usuarios nuevos en **Authentication**. En GitHub, **Settings → Secrets and variables →
   Actions → Variables**, pon la dirección y la clave *publicable* del proyecto nuevo en `VITE_SUPABASE_URL` y
   `VITE_SUPABASE_PUBLISHABLE_KEY`, y vuelve a ejecutar la acción **Publicar** de la rama `main`.
5. **Da acceso al resto.** Entra en la web y, en **Administración**, pulsa **Dar acceso** en cada persona y ponle una
   contraseña nueva. Quien estuviera bloqueado lo sigue estando.
6. **Borra el rastro.** El editor de Supabase guarda las consultas: borra en su lista las que llevan la copia pegada.

### Si el archivo no cabe en el editor

El editor de Supabase rechaza los textos muy grandes (suele avisar con «Query is too large»), y en uno o dos años la copia
puede llegar a ese tamaño. En ese caso, cambia el paso 2 por este, que la pega a trozos:

1. Prepara dónde dejarlos:

   ```sql
   create table privado.trozo (numero int primary key, texto text not null);
   alter table privado.trozo enable row level security;
   ```

2. Ve copiando el archivo de principio a fin en trozos de unas 2.000 líneas. Corta siempre entre dos líneas, nunca por la
   mitad de una. Ejecuta esto una vez por trozo, cambiando el número (1, 2, 3…) y la línea del medio:

   ```sql
   insert into privado.trozo values (1, $copia$
   PEGA AQUÍ UN TROZO
   $copia$);
   ```

3. Únelos y restaura. Si falta un trozo, o hay uno repetido o cambiado de orden, da error y no se guarda nada:

   ```sql
   select privado.restaurar((select string_agg(texto, '' order by numero) from privado.trozo)::jsonb);
   drop table privado.trozo;
   ```

   Si Supabase pide confirmar que se borra una tabla, acepta: es la de los trozos. Si te has equivocado en alguno,
   ejecuta solo `drop table privado.trozo;` y empieza otra vez por el 1.

### Si da error

| Mensaje | Qué pasa y qué hacer |
|---|---|
| `invalid input syntax for type json` | El texto está cortado o incompleto. Vuelve a copiarlo entero. |
| `COPIA_DANADA` | Falta una parte o algo ha cambiado. Vuelve a copiarlo y, si sigue igual, usa otra copia. |
| `NO_VACIA` | Ese proyecto ya tiene datos. Hace falta uno recién creado, sin hacer el «Primer arranque». |
| `VERSION_NO_VALIDA` | No es una copia de Cuadripuntos, o es de una versión más moderna de la web que estas migraciones. |
| `ESTRUCTURA_DISTINTA` | Las tablas no son las de cuando se hizo la copia. Comprueba que has ejecutado todas las migraciones. |
| `function privado.restaurar(unknown) does not exist` o `schema "privado" does not exist` | Falta el paso 1. |
