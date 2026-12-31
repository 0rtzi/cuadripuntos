# Cuadripuntos: diseño

**Fecha:** 2026-12-30 · **Estado:** aprobado por el usuario el 2026-12-30

Las marcas indican de dónde sale cada regla:
**[D]** la decidió el usuario · **[V]** se le enseñó y no puso objeciones · **[P]** propuesta nueva, por revisar.

## 1. Para qué es

Una web privada para una cuadrilla de 8 amigos. Cada uno gana puntos haciendo actividades, muchas de ellas juntos.
El marcador permanece oculto todo el año y se destapa en Reyes.

Lectura propuesta del porqué **[P]**: dar una excusa para quedar más y un final con sorpresa que celebrar juntos.

**Objetivos**
- Registrar una actividad desde el móvil en unos segundos.
- Que el grupo decida qué actividades hay y cuánto valen.
- Que nadie conozca el marcador antes de tiempo desde la web.
- Conservar todos los años y poder consultarlos.

**Fuera de la primera versión**
- Notificaciones por correo o mensajería **[D]**.
- Registro público, varios grupos, chat, fotos y comentarios.
- Funcionar sin conexión.

**Sería un fracaso si…**
- Alguien pudiera sacar el total de otro desde la web o curioseando sus peticiones.
- Registrar diera tanta pereza que la gente lo dejara en febrero.
- Se perdieran los datos de un año.

## 2. Enfoques considerados

| Enfoque | A favor | En contra |
|---|---|---|
| **Svelte (elegido) [D]** | Piezas reutilizables, buenas animaciones, publicación automática | Hay que instalar Node |
| HTML, CSS y JavaScript directos | Nada que instalar | Difícil de mantener con tantas pantallas y estados |

En los dos casos, las reglas viven en la base de datos y no en el navegador, porque GitHub Pages no tiene servidor.

## 3. Reglas

### Personas
- Lista fija. Solo el administrador crea, bloquea y desbloquea usuarios y cambia contraseñas **[D]**.
- Se entra con id de usuario y contraseña **[D]**.
- Cada persona tiene nombre, inicial y un color propio **[V]**.
- El administrador participa como uno más y no puede bloquearse a sí mismo **[P]**.
- Cada uno puede cambiar su propia contraseña. Si la olvida, se la cambia el administrador **[P]**.
- Un bloqueo tiene efecto inmediato, también en sesiones abiertas. Su historial se conserva y deja de contar para las
  votaciones **[P]**.

### Actividades
- Tienen nombre, categoría, tipo (compartida o individual) y puntos.
- Quedan en un catálogo y se registran tantas veces como se hagan, siempre con el mismo valor **[D]**.
- Puntos: número entero del 1 al 10 **[P]**.
- Categorías: Deporte, Comida, Planes, Viajes y Retos **[P]**.
- El administrador puede corregir erratas en el nombre o la categoría, nunca los puntos **[P]**.

### Votaciones
- Cualquiera propone una actividad con sus puntos; el resto vota sí o no **[D]**.
- El voto de quien propone cuenta como sí. Puede retirar la propuesta mientras esté abierta **[P]**.
- Duran 7 días, o hasta que voten todas las personas activas **[V]**.
- Se aprueba con más síes que noes y si ha votado al menos la mitad de las personas activas. Con 8, son 4 **[V]**.
- Hasta el cierre solo se ve cuántos han votado. Después, el resultado, sin decir quién votó qué **[V, detalle P]**.
- El voto se puede cambiar mientras siga abierta **[P]**.
- También se puede proponer cambiar los puntos o retirar una actividad. Si se aprueba, se aplica desde el 1 de enero
  siguiente al cierre de la votación **[V para los puntos, P para retirar]**.
- No puede haber dos actividades vigentes o propuestas con el mismo nombre. Lo rechazado se puede volver a proponer
  **[P]**.
- Cada actividad puede tener una sola propuesta abierta a la vez **[P]**.
- El resultado queda fijado al cierre: bloquear o crear personas después no lo cambia **[P]**.

### Registros
- Quien registra indica actividad, fecha y, si es compartida, con quién.
- La fecha no puede ser futura. Las actividades aprobadas durante 2027 valen para cualquier día de ese año; las
  aprobadas después, desde el día de su aprobación **[V para 2027, P para el resto]**.
- Las individuales puntúan al momento **[D]**.
- Las compartidas se confirman persona a persona **[D]**. Estados: *sin responder*, *confirmada*, *no estuvo*. Quien
  registra queda confirmado automáticamente.
- **Puntúan todos los confirmados en cuanto hay al menos dos [V].** Si después se baja de dos, deja de puntuar hasta
  que vuelva a haberlos.
- Cada actividad cuenta una vez por persona y día **[V]**. Se comprueba al registrar para uno mismo y al confirmar
  para los demás, nunca revelando a quien registra qué ha hecho otra persona.
- Si alguien va a registrar algo que ya tiene pendiente de confirmar ese mismo día, la web le ofrece confirmarlo en
  lugar de duplicarlo **[P]**.
- Corregir **[V, detalle P]**:
  - Todo se puede corregir hasta que se destape el marcador de ese año.
  - Quien registra puede editar o borrar mientras nadie más haya confirmado. Si cambia la actividad o la fecha, las
    respuestas vuelven a *sin responder*, y quien tuviera delante la versión anterior no puede contestar a la nueva sin
    verla. Después solo puede quitarse a sí mismo o añadir a alguien que faltaba.
  - Cada participante puede cambiar su respuesta.

### Temporadas
- Del 1 de enero al 31 de diciembre. La primera es 2027 **[D]**. La temporada de un registro es el año de su fecha.
- Del 1 al 5 de enero hay un margen para confirmar lo pendiente del año anterior **[V]**. También se puede registrar lo
  hecho en diciembre, para que quepa la Nochevieja **[P: cambia lo que se enseñó, que era solo confirmar]**.
- El 6 de enero a las 00:00, hora peninsular española, el marcador se destapa solo y el año queda cerrado. Lo no
  confirmado no puntúa **[V]**.
- La temporada nueva empieza el 1 de enero, sin esperar al destape **[V]**.
- Los empates comparten puesto **[P]**.

## 4. Qué se ve y cuándo

| Dato | Antes del destape | Después |
|---|---|---|
| Valor de cada actividad | Todos | Todos |
| Registros propios y quedadas en las que participo | Yo, sin sumas | Todos |
| Pistas (abajo) | Solo yo, sobre mí | Todos |
| Totales y puestos | **Nadie desde la web, tampoco el administrador** | Todos |
| Actividades de otra persona en las que no participo | Nadie | Todos |

**Pistas:** solo valores aproximados, nunca un total **[D, detalle P]**.
- Reparto por categoría, redondeado de 10 en 10 para que llene justo diez cuadros.
- El año en 12 cuadros, con un punto por mes de cuatro tamaños respecto al mejor mes.
- Mejor mes y persona con quien más quedas.
- Aparecen a partir de 5 registros que puntúen. Antes, un texto cuenta cuántos faltan.

**Límites aceptados:** cada uno puede sumar sus propios puntos a mano, y quien comparte una quedada sabe quién más fue.
El dueño del proyecto de Supabase puede consultar la base de datos por fuera de la web.
Al bloquear a alguien con una votación abierta, el número de votos permite deducir si esa persona había votado, y la
votación puede cerrarse antes si ya han votado las demás **[P]**.

## 5. Pantallas

Navegación en móvil: barra inferior con **Inicio, Actividades, Registrar y Temporadas**. En ordenador: la misma, en
una columna a la izquierda. El cuadro con la inicial, arriba a la derecha, abre **Tu cuenta** y, para el administrador,
**Administración**.

**Entrar.** Id, contraseña y botón «Entrar». El error no aclara cuál de los dos falla. Debajo: «¿No recuerdas la
contraseña? Pídesela al administrador».

**Inicio.** Por orden: cuenta atrás, los ocho colores del grupo, «Te toca» y «Tu año, a puntos».

```
┌──────────────────────┐
│ Cuadripuntos       I │
├──────────────────────┤
│ 206                  │
│ días para destapar   │
│ el marcador          │
├─A─B─C─D─E─I─J─M──────┤
│ Te toca              │
│ Tenis con Beñat      │
│ Sábado 12 de junio   │
│ [ Estuve ][No estuve]│
├──────────────────────┤
│ Tu año, a puntos     │
│ E F M A M J          │
│ J A S O N D          │
│ Lo que has apuntado →│
├──────────────────────┤
│ Inicio Activ. ＋ Temp.│
└──────────────────────┘
```

- «Te toca» reúne quedadas por confirmar y votaciones abiertas, de más antigua a más reciente. Tras responder, la
  tarjeta muestra la respuesta y «Deshacer». El icono de Inicio lleva el número de pendientes.
- Sin pendientes: «Nada pendiente. Sal a hacer algo».
- Del 1 al 5 de enero, un aviso recuerda que queda poco para confirmar lo del año anterior.
- En ordenador, la cuenta atrás y «Te toca» van a la izquierda y las pistas a la derecha.

**Registrar.** Una sola pantalla: qué (las usadas hace poco primero, con buscador), con quién (los colores del grupo,
solo si es compartida) y cuándo (Hoy, Ayer u Otro día). Al terminar: «Apuntado. Falta que confirme Beñat», con
«Deshacer».

**Lo que has apuntado.** Lista por meses con el estado de cada registro y acciones para corregir. Muestra el valor de
cada actividad, pero no sumas.

**Actividades.** Primero las votaciones abiertas y después el catálogo por categorías. Botón «Proponer actividad». Desde
cada actividad se puede proponer cambiar sus puntos o retirarla.

**Temporadas.** Lista de años. El año en curso aparece tapado, con la cuenta atrás. Dentro de un año destapado:
clasificación, reparto por categoría, tablero de meses y registros de cada persona. Si aún no hay ninguno: «Aquí
aparecerá 2027 cuando se destape».

**El destape.** La primera vez que alguien entra desde el 6 de enero, ocho cuadros tapados se levantan del último puesto
al primero, uno a uno y al ritmo de quien mira. Se puede saltar y volver a ver desde Temporadas. Con movimiento
reducido, los puestos aparecen sin animación.

**Administración.** Personas (crear, bloquear, cambiar contraseña, nombre y color), corrección de erratas en actividades
y «Descargar copia de seguridad», que avisa de que el archivo contiene datos que estropean la sorpresa.

**Tu cuenta.** Cambiar contraseña y cerrar sesión.

**En todas:** estado de carga visible, error con explicación y «Reintentar», y ningún dato escrito se pierde si falla la
conexión.

## 6. Aspecto

Estilo «Cuadros y puntos» **[D]**. La paleta, las tipografías y los recursos están en `CLAUDE.md`, apartado «Dirección
visual».

- Tono juguetón, no infantil **[D]**: el humor va en los textos, nunca a costa de que se entiendan.
- El color nunca es la única pista: las personas llevan inicial y los estados, palabra o icono.
- Contraste mínimo de 4,5:1, zonas táctiles de 44 px, uso completo con teclado y texto ampliable al 200 %.
- Desde 320 px de ancho, sin desplazamiento horizontal.
- Tipografías servidas desde la propia web, con menos de 200 KB en total.

## 7. Cómo se construye

- **Web:** Svelte, Vite y TypeScript, sin servidor. Direcciones con `#`, porque GitHub Pages no admite rutas propias de
  una aplicación.
- **Publicación:** una acción de GitHub pasa las pruebas, compila y publica en cada cambio de `main`.
- **Datos:** Supabase, con el esquema en migraciones versionadas. Región europea.

### Seguridad
- El navegador no lee ni escribe tablas directamente: usa funciones de base de datos que aplican las reglas de los
  apartados 3 y 4 y devuelven solo lo permitido. RLS activo en todas las tablas y sin permisos por defecto.
- Cada función comprueba que la persona esté activa. Los totales solo salen de una función que comprueba antes la fecha
  del destape, con el reloj del servidor.
- El id de usuario se convierte en un correo interno ficticio para Supabase Auth, con la confirmación ya hecha. No se
  guardan correos reales. El registro público queda desactivado.
- Crear, bloquear y cambiar contraseñas ajenas pasa por una Edge Function que verifica que quien llama es el
  administrador. La clave secreta solo existe ahí.
- El repositorio es público: sin nombres reales, contraseñas ni copias de datos. Los datos de prueba son inventados.
- La web pide a los buscadores que no la indexen.

### Datos

| Entidad | Contenido |
|---|---|
| Persona | id de usuario, nombre, inicial, color, activa, administrador |
| Actividad | nombre, categoría, tipo, fecha de aprobación, año de retirada |
| Valor | actividad, puntos, año desde el que se aplica |
| Propuesta | tipo (alta, cambio de puntos, retirada), datos, autor, apertura, cierre, resultado |
| Voto | propuesta, persona, sí o no |
| Registro | actividad, fecha, quién lo creó |
| Participación | registro, persona, estado |

Los puntos de una participación salen del valor vigente en el año de su fecha. El cierre de votaciones y el destape se
resuelven por fecha al consultar, sin tareas programadas. El resultado de una votación se guarda en la primera consulta
tras el cierre, contando las personas activas en el momento de cerrar.

### Conservación
- La copia es un archivo con todos los datos, y debe existir un modo probado de restaurarla.
- Supabase pausa los proyectos gratuitos con poca actividad y avisa por correo a su dueño alrededor de una semana antes.
  Se reactivan desde su panel. Se acepta este riesgo en lugar de pagar un plan.

## 8. Cómo sabremos que funciona

- **Secreto:** con la sesión de una persona normal y con la del administrador, llamando a Supabase por fuera de la web, no
  se obtiene ningún total ni ningún registro ajeno antes del destape.
- **Fechas:** 31 de diciembre, 1, 5 y 6 de enero, a ambos lados de la medianoche en hora peninsular.
- **Reglas:** pruebas de votos (empate, participación justa, último voto), de confirmaciones (dos confirmados, bajar a uno,
  duplicados) y de cambios de puntos entre años.
- **Bloqueo:** una persona bloqueada con la sesión abierta deja de ver y escribir al momento.
- **Uso:** alguien de la cuadrilla registra una quedada desde su móvil, sin ayuda, en menos de 20 segundos.
- **Copia:** se restaura en un proyecto vacío y los datos coinciden.

## 9. Orden de construcción

1. Base, estilo, acceso y administración de personas.
2. Actividades y votaciones.
3. Registrar, confirmar y corregir.
4. Pistas de Inicio y copia de seguridad. **Aquí el grupo ya puede empezar a usarla.**
5. Temporadas y destape, que no hacen falta hasta enero de 2028.

## 10. Decisiones que quedan para quien construya

Nombres internos, organización del código, animaciones concretas, textos menores y herramientas de prueba.

**Dónde se prueba la base de datos:** con PGlite, un Postgres que corre dentro de las pruebas y no necesita Docker. Nunca
contra los datos reales.

**Necesita al usuario:** instalar Node, aprobar la creación del proyecto de Supabase, activar GitHub Pages y dar de alta a
las ocho personas.

## 11. Ideas para más adelante

Retomar las notificaciones. Como paso intermedio, un botón para compartir a mano por WhatsApp lo que está pendiente.
