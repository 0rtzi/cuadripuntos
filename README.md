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

## Preparar un proyecto de Supabase

Con el proyecto recién creado y vacío, tanto para el primer arranque como para restaurar una copia. Los archivos que hay
que copiar se abren en GitHub, y su botón de copiar se lleva el contenido entero.

1. **Crea las tablas.** En el panel de Supabase, abre **SQL Editor** y ejecuta de uno en uno, por orden, los archivos de
   `supabase/migrations`: pega el contenido, pulsa **Run**, bórralo y sigue con el siguiente. Con
   `…02_actividades.sql` y `…03_registros.sql` puede pedirte confirmación porque ve órdenes de borrar. Es lo esperado:
   acepta, porque ahí solo se definen y no borran nada.
2. **Cierra el registro y pide contraseñas largas.** En la configuración general de **Authentication**, desactiva «Allow
   new users to sign up» y guarda. En la misma sección, abre el proveedor **Email**, pon **8** como longitud mínima de la
   contraseña (viene con menos) y guarda.
3. **Despliega la función que gestiona las cuentas.** Sin ella no funcionan «Crear persona» ni «Dar acceso».
   1. En **Edge Functions**, pulsa **Deploy a new function → Via Editor**.
   2. Sustituye todo el contenido de `index.ts` por el de `supabase/functions/admin-usuarios/index.ts`.
   3. Añade en el mismo editor otro archivo que se llame exactamente `logica.ts`, con el contenido de
      `supabase/functions/admin-usuarios/logica.ts`.
   4. Como nombre de la función, escribe exactamente `admin-usuarios`.
   5. Si aparece la opción de comprobar el JWT («Verify JWT»), déjala activada, como viene.
   6. Pulsa **Deploy function** y espera a que diga que ha terminado. Suele tardar menos de un minuto.
4. **Conecta la web.** Si estás restaurando una copia, déjalo para cuando lo pida «Restaurarla». En GitHub:
   1. En **Settings → Secrets and variables → Actions → Variables**, pon la dirección del proyecto en `VITE_SUPABASE_URL`
      y su clave *publicable* (la que empieza por `sb_publishable_`, nunca la secreta) en
      `VITE_SUPABASE_PUBLISHABLE_KEY`.
   2. Solo la primera vez, en **Settings → Pages**, elige **GitHub Actions** como origen («Source»). Sin esto, publicar
      da error.
   3. En **Actions → Publicar**, pulsa **Run workflow** con la rama `main`.

## Primer arranque: quién administra

Solo la primera vez, con el proyecto ya preparado. **Si vas a restaurar una copia, sáltatelo**: la copia ya trae a quien
administra.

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
3. Entra en la web y crea a las demás personas en **Administración**. **Hazlo antes de que nadie proponga nada, tampoco
   tú.** Una votación se cierra en cuanto han votado todas las personas que hay: si estás solo, lo que propongas se
   aprueba al instante. Y lo aprobado no se puede borrar, solo retirar, y eso no se aplica hasta enero.

## Copia de seguridad

El plan gratuito de Supabase no ofrece copias que se puedan descargar: **este archivo es lo único que permite recuperar
la historia del grupo.**

### Hacerla

En la web, **Administración → Descargar copia de seguridad**. Se guarda un archivo `cuadripuntos-AAAA-MM-DD.json`.

- El archivo contiene los registros de todo el mundo y lo que ha votado cada uno. Si lo abres, te estropeas la sorpresa.
  No lleva contraseñas.
- Descarga una al mes y otra antes de cualquier cambio en Supabase, y guárdalas en dos sitios privados. Conserva también
  las antiguas.
- No la subas a este repositorio, que es público, ni la mandes al grupo.

### Restaurarla

Si Supabase solo ha pausado el proyecto, no hace falta: se reactiva desde su panel.

La copia se restaura **en un proyecto nuevo y vacío**; en uno que ya tenga datos se niega. No borres el proyecto anterior
hasta comprobar que todo está en el nuevo. No hace falta escribir ninguna clave en ningún archivo.

1. **Prepara el proyecto nuevo** con los pasos 1, 2 y 3 de «Preparar un proyecto de Supabase». El 4, conectar la web,
   todavía no.
2. **Restaura la copia.** Abre el archivo con un editor de texto sencillo, como el Bloc de notas (no Word), selecciona
   todo y cópialo. En **SQL Editor**, abre una consulta nueva y, por precaución, **ponle nombre antes de pegar nada**
   (por ejemplo, «restaurar»): a las que no lo tienen, Supabase podría ponerles título con una IA y enviarle la copia.
   Pega esto, sustituye la línea del medio por lo copiado y pulsa **Run**:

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
   de `@cuadripuntos.invalid`. Con esto ves qué usuario tenías; crea otra cuenta con él y repite:

   ```sql
   select usuario from privado.persona where admin;
   ```

4. **Conecta la web** al proyecto nuevo, con el paso 4 de «Preparar un proyecto de Supabase», y espera a que termine de
   publicarse.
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
   mitad de una. Ejecuta esto una vez por trozo, en una consulta con nombre, como en el paso 2, y cambiando el número
   (1, 2, 3…) y la línea del medio:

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
| `invalid input syntax for type json` | El texto está cortado, o el editor de texto le ha añadido algo. Ábrelo como UTF-8 sin BOM y vuelve a copiarlo entero. |
| `COPIA_DANADA` | Falta una parte o algo ha cambiado. Vuelve a copiarlo y, si sigue igual, usa otra copia. |
| `NO_VACIA` | Ese proyecto ya tiene datos. Hace falta uno recién creado, sin hacer el «Primer arranque». |
| `VERSION_NO_VALIDA` | No es una copia de Cuadripuntos, o es de una versión más moderna de la web que estas migraciones. |
| `ESTRUCTURA_DISTINTA` | Las tablas no son las de cuando se hizo la copia. Comprueba que has ejecutado todas las migraciones. |
| `already exists` | Eso ya estaba ejecutado. Si es una migración, sigue con la siguiente. Si es `trozo`, bórrala con `drop table privado.trozo;` y empieza los trozos de nuevo. |
| `duplicate key` | Al pegar trozos, ese número ya está usado: comprueba por cuál vas. En «Primer arranque», ya estaba hecho. |
| `function privado.restaurar(unknown) does not exist` o `schema "privado" does not exist` | Faltan las migraciones: están en «Preparar un proyecto de Supabase». |
