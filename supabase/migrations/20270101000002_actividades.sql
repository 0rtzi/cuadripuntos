-- Catálogo de actividades y votaciones del grupo.

-- Nombres. Se comparan sin mayúsculas, sin tildes y con espacios simples: «Pádel», «padel » y «PADEL» son lo mismo.

-- Como se guarda y se enseña: recortado, con espacios simples y con cada tilde unida a su letra.
create function privado.limpiar_nombre(nombre text) returns text
language sql immutable set search_path = ''
as $$ select btrim(regexp_replace(normalize(nombre, NFC), '[\s\u00a0]+', ' ', 'g')) $$;

-- Separa cada letra de sus signos y quita solo los que siguen a una vocal: la ñ y la ç se conservan.
create function privado.clave(nombre text) returns text
language sql immutable set search_path = ''
as $$
  select normalize(regexp_replace(lower(normalize(privado.limpiar_nombre(nombre), NFD)),
    '([aeiou])[\u0300-\u036f]+', '\1', 'g'), NFC)
$$;

-- Lo que admite cada dato, igual en el catálogo que en las propuestas.
create domain privado.nombre_actividad as text check (char_length(value) between 1 and 40);
create domain privado.categoria_actividad as text
  check (value in ('deporte', 'comida', 'planes', 'viajes', 'retos'));
create domain privado.tipo_actividad as text check (value in ('compartida', 'individual'));
create domain privado.puntos_actividad as int check (value between 1 and 10);

create table privado.actividad (
  id uuid primary key default gen_random_uuid(),
  nombre privado.nombre_actividad not null,
  clave text not null check (clave = privado.clave(nombre)),
  categoria privado.categoria_actividad not null,
  tipo privado.tipo_actividad not null,
  aprobada_el date not null,
  -- Primer año en que ya no se puede registrar.
  retirada_desde int
);
alter table privado.actividad enable row level security;
-- El nombre de una actividad retirada se puede volver a usar. Entre que se aprueba la retirada y el 1 de enero lo sigue
-- protegiendo privado.nombre_ocupado(), porque un índice no sabe qué día es.
create unique index actividad_clave_vigente on privado.actividad (clave) where retirada_desde is null;

create table privado.valor (
  actividad_id uuid not null references privado.actividad,
  -- Primer año en que se aplica.
  anio int not null,
  puntos privado.puntos_actividad not null,
  primary key (actividad_id, anio)
);
alter table privado.valor enable row level security;

create table privado.propuesta (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  autor uuid not null references privado.persona,
  abierta_el timestamptz not null,
  vence_en timestamptz not null,
  -- La que se quiere cambiar o retirar; en un alta, la que se creó al aprobarla.
  actividad_id uuid references privado.actividad,
  -- Datos del alta. Los puntos, también los del cambio.
  nombre privado.nombre_actividad,
  categoria privado.categoria_actividad,
  tipo_actividad privado.tipo_actividad,
  puntos privado.puntos_actividad,
  -- El resultado se escribe una vez, al cerrar, y no se recalcula.
  cerrada_el timestamptz,
  aprobada boolean,
  votos_si int,
  votos_no int,
  constraint propuesta_datos check (case tipo
    when 'alta' then num_nulls(nombre, categoria, tipo_actividad, puntos) = 0
      and (actividad_id is not null) = coalesce(aprobada, false)
    when 'cambio' then num_nulls(actividad_id, puntos) = 0 and num_nonnulls(nombre, categoria, tipo_actividad) = 0
    when 'retirada' then actividad_id is not null and num_nonnulls(nombre, categoria, tipo_actividad, puntos) = 0
    else false
  end),
  constraint propuesta_resultado check (num_nulls(cerrada_el, aprobada, votos_si, votos_no) in (0, 4))
);
alter table privado.propuesta enable row level security;
create unique index propuesta_abierta_por_actividad on privado.propuesta (actividad_id) where cerrada_el is null;
create unique index propuesta_abierta_por_nombre on privado.propuesta (privado.clave(nombre)) where cerrada_el is null;

create table privado.voto (
  propuesta_id uuid not null references privado.propuesta on delete cascade,
  persona_id uuid not null references privado.persona,
  si boolean not null,
  primary key (propuesta_id, persona_id)
);
alter table privado.voto enable row level security;

create function privado.anio_de(momento timestamptz) returns int
language sql stable set search_path = ''
as $$ select extract(year from momento at time zone 'Europe/Madrid')::int $$;

-- La temporada en curso en ese momento. Antes de la primera, la primera.
create function privado.temporada_de(momento timestamptz) returns int
language sql stable set search_path = ''
as $$ select greatest(privado.anio_de(momento), 2027) $$;

-- ¿Se puede registrar todavía en ese año una actividad con esa fecha de retirada?
create function privado.vigente(retirada_desde int, anio int) returns boolean
language sql immutable set search_path = ''
as $$ select retirada_desde is null or retirada_desde > anio $$;

-- Lo que vale una actividad en un año: el último valor fijado hasta entonces.
create function privado.puntos(actividad uuid, anio int) returns int
language sql stable set search_path = ''
as $$
  select v.puntos from privado.valor v
  where v.actividad_id = puntos.actividad and v.anio <= puntos.anio
  order by v.anio desc limit 1
$$;

-- Cierra las propuestas vencidas o votadas por todas las personas activas y aplica su resultado.
--
-- Bloqueo: hay un único cerrojo para todas las votaciones, que se toma aquí y dura hasta que termina la transacción.
-- Toda función que propone, vota, retira, corrige o cambia quién está activo pasa primero por aquí, así que van de una
-- en una: nadie cierra dos veces, los dos últimos votos se ven entre sí y un nombre no se ocupa a la vez desde dos
-- móviles. Bloquear solo las filas no bastaría, porque el resultado depende también de los votos y de las personas. Con
-- ocho personas la espera no se nota. Las funciones que lo usan no pueden ser «stable»: tras esperar, cada consulta
-- tiene que ver lo que acaba de guardar quien iba delante.
create function privado.cerrar_propuestas() returns void
language plpgsql set search_path = ''
as $$
declare
  ahora timestamptz := privado.ahora();
  activas int;
  p record;
  sale boolean;
  id_actividad uuid;
begin
  -- El número solo identifica el cerrojo.
  perform pg_advisory_xact_lock(20270101);
  select count(*) into activas from privado.persona where activa;
  for p in
    select pr.*, v.si, v.no, least(pr.vence_en, ahora) as cierre
    from privado.propuesta pr
    cross join lateral (
      select count(*) filter (where voto.si) as si, count(*) filter (where not voto.si) as no
      from privado.voto join privado.persona on persona.id = voto.persona_id
      where voto.propuesta_id = pr.id and persona.activa
    ) v
    where pr.cerrada_el is null and (pr.vence_en <= ahora or v.si + v.no >= activas)
    order by cierre, pr.abierta_el, pr.id
  loop
    sale := p.si > p.no and 2 * (p.si + p.no) >= activas;
    id_actividad := p.actividad_id;
    if sale and p.tipo = 'alta' then
      insert into privado.actividad(nombre, clave, categoria, tipo, aprobada_el)
      values (p.nombre, privado.clave(p.nombre), p.categoria, p.tipo_actividad,
        (p.cierre at time zone 'Europe/Madrid')::date)
      returning id into id_actividad;
      insert into privado.valor(actividad_id, anio, puntos)
      values (id_actividad, privado.temporada_de(p.cierre), p.puntos);
    elsif sale and p.tipo = 'cambio' then
      -- Si ya había otro cambio aprobado para ese año, vale el último.
      insert into privado.valor(actividad_id, anio, puntos)
      values (id_actividad, privado.anio_de(p.cierre) + 1, p.puntos)
      on conflict (actividad_id, anio) do update set puntos = excluded.puntos;
    elsif sale and p.tipo = 'retirada' then
      update privado.actividad set retirada_desde = privado.anio_de(p.cierre) + 1 where id = id_actividad;
    end if;
    update privado.propuesta
    set cerrada_el = p.cierre, aprobada = sale, votos_si = p.si, votos_no = p.no, actividad_id = id_actividad
    where id = p.id;
  end loop;
end $$;

-- ¿Lleva ya ese nombre otra actividad vigente o una propuesta abierta?
create function privado.nombre_ocupado(nombre text, salvo uuid default null) returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select from privado.actividad a
    where a.clave = privado.clave(nombre_ocupado.nombre) and a.id is distinct from salvo
      and privado.vigente(a.retirada_desde, privado.anio_de(privado.ahora()))
  ) or exists (
    select from privado.propuesta p
    where p.cerrada_el is null and privado.clave(p.nombre) = privado.clave(nombre_ocupado.nombre)
  )
$$;

-- Proponer: lo común a los tres tipos.

create function privado.exigir_puntos(puntos int) returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if puntos::privado.puntos_actividad is null then
    raise exception using message = 'PUNTOS_NO_VALIDOS';
  end if;
exception
  when check_violation then
    raise exception using message = 'PUNTOS_NO_VALIDOS';
end $$;

create function privado.exigir_proponible(p_actividad uuid) returns void
language plpgsql stable set search_path = ''
as $$
declare
  retirada int;
begin
  select retirada_desde into retirada from privado.actividad where id = p_actividad;
  if not found then
    raise exception using message = 'NO_EXISTE';
  elsif retirada is not null then
    raise exception using message = 'NO_DISPONIBLE';
  elsif exists (select from privado.propuesta where actividad_id = p_actividad and cerrada_el is null) then
    raise exception using message = 'YA_HAY_PROPUESTA';
  end if;
end $$;

-- Quien propone vota que sí. Si no falta nadie más por votar, se cierra aquí mismo.
create function privado.abrir_propuesta(
  p_autor uuid, p_tipo text, p_actividad uuid, p_puntos int,
  p_nombre text default null, p_categoria text default null, p_tipo_actividad text default null
) returns uuid
language plpgsql set search_path = ''
as $$
declare
  propuesta uuid;
begin
  begin
    -- 168 horas exactas: que en medio cambie la hora no alarga ni acorta los siete días.
    insert into privado.propuesta(
      tipo, autor, abierta_el, vence_en, actividad_id, puntos, nombre, categoria, tipo_actividad)
    values (
      p_tipo, p_autor, privado.ahora(), privado.ahora() + interval '168 hours', p_actividad, p_puntos,
      p_nombre, p_categoria, p_tipo_actividad)
    returning id into propuesta;
  exception
    when check_violation then
      raise exception using message = 'DATOS_NO_VALIDOS';
  end;
  insert into privado.voto(propuesta_id, persona_id, si) values (propuesta, p_autor, true);
  perform privado.cerrar_propuestas();
  return propuesta;
end $$;

-- Funciones expuestas. Todas ponen al día las votaciones antes de hacer nada y, como eso puede esperar al cerrojo,
-- comprueban después otra vez a quien llama: pueden haberle bloqueado entretanto. Si acaban en error, ese cierre se
-- deshace con lo demás y lo repite, con la misma fecha, la siguiente llamada.

create function public.proponer_alta(p_nombre text, p_categoria text, p_tipo text, p_puntos int) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  perform privado.exigir_puntos(p_puntos);
  if privado.nombre_ocupado(p_nombre) then
    raise exception using message = 'NOMBRE_REPETIDO';
  end if;
  return privado.abrir_propuesta(yo, 'alta', null, p_puntos, privado.limpiar_nombre(p_nombre), p_categoria, p_tipo);
end $$;

create function public.proponer_cambio(p_actividad uuid, p_puntos int) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  perform privado.exigir_proponible(p_actividad);
  perform privado.exigir_puntos(p_puntos);
  -- Se compara con el valor que tendrá el año que viene, que es el que sustituiría.
  if p_puntos = privado.puntos(p_actividad, privado.anio_de(privado.ahora()) + 1) then
    raise exception using message = 'PUNTOS_IGUALES';
  end if;
  return privado.abrir_propuesta(yo, 'cambio', p_actividad, p_puntos);
end $$;

create function public.proponer_retirada(p_actividad uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  perform privado.exigir_proponible(p_actividad);
  return privado.abrir_propuesta(yo, 'retirada', p_actividad, null);
end $$;

-- La propuesta retirada se borra con sus votos: no llegó a tener resultado.
create function public.retirar_propuesta(p_propuesta uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
  p privado.propuesta;
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  select * into p from privado.propuesta where id = p_propuesta;
  if not found then
    raise exception using message = 'NO_EXISTE';
  elsif p.autor <> yo then
    raise exception using message = 'NO_ES_TUYA';
  elsif p.cerrada_el is not null then
    raise exception using message = 'VOTACION_CERRADA';
  end if;
  delete from privado.propuesta where id = p_propuesta;
end $$;

-- Con null quita el voto.
create function public.votar(p_propuesta uuid, p_si boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
  cierre timestamptz;
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  select cerrada_el into cierre from privado.propuesta where id = p_propuesta;
  if not found then
    raise exception using message = 'NO_EXISTE';
  elsif cierre is not null then
    raise exception using message = 'VOTACION_CERRADA';
  end if;
  if p_si is null then
    delete from privado.voto where propuesta_id = p_propuesta and persona_id = yo;
  else
    insert into privado.voto(propuesta_id, persona_id, si) values (p_propuesta, yo, p_si)
    on conflict (propuesta_id, persona_id) do update set si = excluded.si;
  end if;
  perform privado.cerrar_propuestas();
end $$;

-- Dice cuántas personas activas han votado, nunca qué ni quiénes. El único voto que se devuelve es el propio.
create function public.votaciones_abiertas() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id,
      'tipo', p.tipo,
      'nombre', coalesce(a.nombre, p.nombre),
      'categoria', coalesce(a.categoria, p.categoria),
      'tipo_actividad', coalesce(a.tipo, p.tipo_actividad),
      'puntos', p.puntos,
      'puntos_antes', privado.puntos(a.id, privado.anio_de(privado.ahora()) + 1),
      'autor', autor.nombre,
      'creada_en', p.abierta_el,
      'vence_en', p.vence_en,
      'han_votado', (
        select count(*) from privado.voto v join privado.persona q on q.id = v.persona_id
        where v.propuesta_id = p.id and q.activa
      ),
      'activas', (select count(*) from privado.persona where activa),
      'mi_voto', (select v.si from privado.voto v where v.propuesta_id = p.id and v.persona_id = yo),
      'es_mia', p.autor = yo
    ) order by p.abierta_el, p.id), '[]')
    from privado.propuesta p
    join privado.persona autor on autor.id = p.autor
    left join privado.actividad a on a.id = p.actividad_id
    where p.cerrada_el is null
  );
end $$;

-- Las actividades que se pueden registrar. Las que se retiran un 1 de enero siguen hasta el destape, porque aún se
-- puede registrar diciembre: con su «retirada_desde» y con lo que valían entonces.
create function public.catalogo() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  temporada int := privado.temporada_de(privado.ahora());
  -- El primer año que admite registros.
  abierto int := case when temporada > 2027 and not privado.destapado(temporada - 1)
    then temporada - 1 else temporada end;
begin
  perform privado.yo();
  perform privado.cerrar_propuestas();
  perform privado.yo();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', id,
      'nombre', nombre,
      'categoria', categoria,
      'tipo', tipo,
      'puntos', privado.puntos(id, least(temporada, retirada_desde - 1)),
      'puntos_proximo_anio', privado.puntos(id, temporada + 1),
      'retirada_desde', retirada_desde,
      'aprobada_el', aprobada_el
    ) order by clave, retirada_desde nulls first), '[]')
    from privado.actividad
    where privado.vigente(retirada_desde, abierto)
  );
end $$;

create function public.ultimas_votaciones() returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform privado.yo();
  perform privado.cerrar_propuestas();
  perform privado.yo();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'nombre', nombre, 'tipo', tipo, 'aprobada', aprobada, 'si', votos_si, 'no', votos_no, 'cerrada_el', cerrada_el
    ) order by cerrada_el desc, id), '[]')
    from (
      select p.id, coalesce(a.nombre, p.nombre) as nombre, p.tipo, p.aprobada, p.votos_si, p.votos_no, p.cerrada_el
      from privado.propuesta p left join privado.actividad a on a.id = p.actividad_id
      where p.cerrada_el is not null
      order by p.cerrada_el desc, p.id limit 10
    ) ultimas
  );
end $$;

-- Para erratas: ni los puntos ni el tipo se tocan.
create function public.admin_corregir_actividad(p_id uuid, p_nombre text, p_categoria text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  retirada int;
begin
  perform privado.exigir_admin();
  perform privado.cerrar_propuestas();
  perform privado.exigir_admin();
  select retirada_desde into retirada from privado.actividad where id = p_id;
  if not found then
    raise exception using message = 'NO_EXISTE';
  end if;
  -- Una ya retirada no ocupa nombre, así que tampoco choca con las vigentes.
  if privado.vigente(retirada, privado.anio_de(privado.ahora())) and privado.nombre_ocupado(p_nombre, p_id) then
    raise exception using message = 'NOMBRE_REPETIDO';
  end if;
  begin
    update privado.actividad
    set nombre = privado.limpiar_nombre(p_nombre), clave = privado.clave(p_nombre), categoria = p_categoria
    where id = p_id;
  exception
    when check_violation or not_null_violation then
      raise exception using message = 'DATOS_NO_VALIDOS';
  end;
end $$;

grant execute on function
  public.proponer_alta(text, text, text, int),
  public.proponer_cambio(uuid, int),
  public.proponer_retirada(uuid),
  public.retirar_propuesta(uuid),
  public.votar(uuid, boolean),
  public.votaciones_abiertas(),
  public.catalogo(),
  public.ultimas_votaciones(),
  public.admin_corregir_actividad(uuid, text, text)
to authenticated;
