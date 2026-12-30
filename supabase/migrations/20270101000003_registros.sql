-- Registros y confirmaciones: de aquí salen los puntos.
--
-- Secreto: hasta el destape nadie sabe qué ha hecho otra persona, salvo en los registros en los que participa. Por eso lo
-- ajeno y lo que no existe dan el mismo error, y ningún código cuenta nada de alguien fuera del registro. El único detalle
-- que acompaña a un error es el id de YA_PENDIENTE, que es de un registro en el que está quien llama.
--
-- Bloqueo: siempre en este orden, así que no hay interbloqueos.
--   1. El cerrojo de las votaciones, dentro de privado.cerrar_propuestas(). Lo toman todas las funciones expuestas de este
--      archivo, y quien bloquea a alguien también, así que nadie pierde el acceso a mitad de una operación.
--   2. La fila de «registro», en privado.registro_para_cambiar(). Todo lo que cambia un registro pasa por ella antes de
--      mirar sus participaciones: de una edición y una confirmación simultáneas, la segunda ve lo que hizo la primera.
--   3. Las filas de «participacion».
-- El primero ya pone a todos en fila; el segundo protege cada registro aunque algún día una función deje de tomarlo.
-- Como en las votaciones, estas funciones no pueden ser «stable».

create table privado.registro (
  id uuid primary key default gen_random_uuid(),
  actividad_id uuid not null references privado.actividad,
  fecha date not null check (fecha >= '2027-01-01'),
  creado_por uuid not null references privado.persona,
  creado_en timestamptz not null,
  -- Para la clave ajena de las participaciones.
  unique (id, actividad_id, fecha)
);
alter table privado.registro enable row level security;

-- Quien registra también tiene la suya. La actividad y la fecha se repiten aquí para poder garantizar «una vez al día».
create table privado.participacion (
  registro_id uuid not null,
  persona_id uuid not null references privado.persona,
  actividad_id uuid not null,
  fecha date not null,
  estado text not null check (estado in ('sin_responder', 'confirmada', 'no_estuvo')),
  primary key (registro_id, persona_id),
  foreign key (registro_id, actividad_id, fecha) references privado.registro (id, actividad_id, fecha)
    on update cascade on delete cascade
);
alter table privado.participacion enable row level security;
-- Cada actividad cuenta una vez por persona y día, aunque lleguen dos peticiones a la vez.
create unique index participacion_una_al_dia on privado.participacion (persona_id, actividad_id, fecha)
  where estado = 'confirmada';

-- Para fechas sueltas: convertirlas antes en un momento dependería de la zona horaria de la sesión.
create function privado.anio_de(dia date) returns int
language sql immutable set search_path = ''
as $$ select extract(year from dia)::int $$;

-- Lo que puntúa y cuánto: lo confirmado de los registros individuales o con al menos dos confirmaciones.
create view privado.puntuan as
select p.registro_id, p.persona_id, p.actividad_id, p.fecha, privado.anio_de(p.fecha) as anio,
  privado.puntos(p.actividad_id, privado.anio_de(p.fecha)) as puntos
from privado.participacion p
join privado.actividad a on a.id = p.actividad_id
where p.estado = 'confirmada' and (a.tipo = 'individual' or (
  select count(*) from privado.participacion o where o.registro_id = p.registro_id and o.estado = 'confirmada'
) >= 2);

-- Comprobaciones.

-- Con quién, sin repetir a nadie y sin contar a quien llama.
create function privado.acompanantes(con uuid[], yo uuid) returns uuid[]
language sql immutable set search_path = ''
as $$ select array(select distinct c from unnest(con) as c where c is distinct from yo) $$;

create function privado.exigir_acompanantes(p_actividad uuid, con uuid[]) returns void
language plpgsql stable set search_path = ''
as $$
declare
  individual boolean := (select tipo = 'individual' from privado.actividad where id = p_actividad);
begin
  if individual and cardinality(con) > 0 then
    raise exception using message = 'DATOS_NO_VALIDOS';
  elsif not individual and cardinality(con) = 0 then
    raise exception using message = 'FALTA_GENTE';
  end if;
end $$;

-- ¿Se puede registrar esa actividad, ese día y con esa gente?
create function privado.exigir_registrable(p_actividad uuid, p_fecha date, con uuid[]) returns void
language plpgsql stable set search_path = ''
as $$
declare
  a privado.actividad;
begin
  -- La primera comprobación no sobra: privado.destapado() da por destapados los años anteriores a 2027.
  if p_fecha is null or p_fecha < '2027-01-01' then
    raise exception using message = 'FECHA_NO_VALIDA';
  elsif p_fecha > privado.hoy() then
    raise exception using message = 'FECHA_FUTURA';
  elsif privado.destapado(privado.anio_de(p_fecha)) then
    raise exception using message = 'ANIO_CERRADO';
  end if;
  select * into a from privado.actividad where id = p_actividad;
  if not found then
    raise exception using message = 'NO_EXISTE';
  elsif not privado.vigente(a.retirada_desde, privado.anio_de(p_fecha)) then
    raise exception using message = 'NO_DISPONIBLE';
  -- Lo aprobado en 2027 o antes vale para todo 2027.
  elsif privado.anio_de(a.aprobada_el) > 2027 and p_fecha < a.aprobada_el then
    raise exception using message = 'ANTES_DE_APROBARSE';
  end if;
  perform privado.exigir_acompanantes(p_actividad, con);
end $$;

-- Bloquea el registro y lo devuelve, si quien llama puede cambiarlo.
create function privado.registro_para_cambiar(p_registro uuid, yo uuid, solo_autor boolean) returns privado.registro
language plpgsql set search_path = ''
as $$
declare
  r privado.registro;
begin
  select * into r from privado.registro where id = p_registro for update;
  if not found or (solo_autor and r.creado_por <> yo)
    or not exists (select from privado.participacion where registro_id = r.id and persona_id = yo) then
    raise exception using message = 'NO_PARTICIPAS';
  elsif privado.destapado(privado.anio_de(r.fecha)) then
    raise exception using message = 'ANIO_CERRADO';
  end if;
  return r;
end $$;

-- Desde que confirma alguien más, quien registró ya no puede editar ni borrar.
create function privado.confirmado_por_otros(r privado.registro) returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select from privado.participacion
    where registro_id = r.id and persona_id <> r.creado_por and estado = 'confirmada'
  )
$$;

create function privado.exigir_sin_confirmar(r privado.registro) returns void
language plpgsql stable set search_path = ''
as $$
begin
  if privado.confirmado_por_otros(r) then
    raise exception using message = 'YA_CONFIRMADO';
  end if;
end $$;

-- Participaciones.

-- La respuesta de una persona, tenga ya participación o no.
create function privado.poner_estado(r privado.registro, persona uuid, p_estado text) returns void
language plpgsql set search_path = ''
as $$
begin
  insert into privado.participacion(registro_id, persona_id, actividad_id, fecha, estado)
  values (r.id, persona, r.actividad_id, r.fecha, p_estado)
  on conflict (registro_id, persona_id) do update set estado = excluded.estado;
exception
  -- Solo puede ser participacion_una_al_dia.
  when unique_violation then
    raise exception using message = 'YA_CUENTA';
end $$;

-- Quien registra queda confirmado, salvo que ese día ya tenga la misma actividad: contada, o pendiente de responder.
create function privado.confirmar_autor(r privado.registro) returns void
language plpgsql set search_path = ''
as $$
declare
  pendiente uuid;
begin
  perform privado.poner_estado(r, r.creado_por, 'confirmada');
  select p.registro_id into pendiente
  from privado.participacion p join privado.registro otro on otro.id = p.registro_id
  where p.persona_id = r.creado_por and p.actividad_id = r.actividad_id and p.fecha = r.fecha
    and p.estado = 'sin_responder'
  order by otro.creado_en, otro.id limit 1;
  if found then
    raise exception using message = 'YA_PENDIENTE', detail = pendiente;
  end if;
end $$;

-- A quien ya está no se le toca la respuesta, ni importa si le han bloqueado después.
create function privado.sumar_personas(r privado.registro, con uuid[]) returns void
language plpgsql set search_path = ''
as $$
declare
  nuevas uuid[] := array(
    select c from unnest(con) as c
    where not exists (select from privado.participacion where registro_id = r.id and persona_id = c)
  );
begin
  if exists (
    select from unnest(nuevas) as n where not exists (select from privado.persona where id = n and activa)
  ) then
    raise exception using message = 'PERSONA_NO_VALIDA';
  end if;
  insert into privado.participacion(registro_id, persona_id, actividad_id, fecha, estado)
  select r.id, n, r.actividad_id, r.fecha, 'sin_responder' from unnest(nuevas) as n;
end $$;

-- Las demás personas de un registro, para enseñárselas a quien participa en él.
create function privado.otras_personas(registro uuid, yo uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'nombre', q.nombre, 'estado', p.estado)
    order by q.nombre, q.id), '[]')
  from privado.participacion p join privado.persona q on q.id = p.persona_id
  where p.registro_id = registro and p.persona_id <> yo
$$;

-- Funciones expuestas. Como las de actividades, ponen al día las votaciones y vuelven a comprobar a quien llama.

-- «falta» son los nombres de quienes tienen que confirmar: siempre todos los que no son quien registra, para que no se
-- note si alguno ya había hecho lo mismo ese día.
create function public.registrar(p_actividad uuid, p_fecha date, p_con uuid[]) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
  con uuid[] := privado.acompanantes(p_con, yo);
  r privado.registro;
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  perform privado.exigir_registrable(p_actividad, p_fecha, con);
  insert into privado.registro(actividad_id, fecha, creado_por, creado_en)
  values (p_actividad, p_fecha, yo, privado.ahora())
  returning * into r;
  perform privado.confirmar_autor(r);
  perform privado.sumar_personas(r, con);
  return jsonb_build_object(
    'id', r.id,
    'falta', array(select nombre from privado.persona where id = any(con) order by nombre)
  );
end $$;

-- Con null vuelve a «sin responder». «p_actividad» y «p_fecha» son las que se tenían delante: quien registró puede haberlas
-- cambiado entretanto, y nadie debe confirmar algo que no ha visto. Se comparan con la fila ya bloqueada.
create function public.responder(p_registro uuid, p_estuve boolean, p_actividad uuid, p_fecha date) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
  r privado.registro;
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  r := privado.registro_para_cambiar(p_registro, yo, false);
  if (p_actividad, p_fecha) is distinct from (r.actividad_id, r.fecha) then
    raise exception using message = 'HA_CAMBIADO';
  end if;
  -- De una individual no se quita nadie: se borra.
  if (select tipo = 'individual' from privado.actividad where id = r.actividad_id) then
    raise exception using message = 'DATOS_NO_VALIDOS';
  end if;
  perform privado.poner_estado(r, yo,
    case when p_estuve then 'confirmada' when not p_estuve then 'no_estuvo' else 'sin_responder' end);
end $$;

-- «p_con» es la lista completa: quien no esté en ella sale del registro.
create function public.editar_registro(p_registro uuid, p_actividad uuid, p_fecha date, p_con uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
  con uuid[] := privado.acompanantes(p_con, yo);
  r privado.registro;
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  r := privado.registro_para_cambiar(p_registro, yo, true);
  perform privado.exigir_sin_confirmar(r);
  perform privado.exigir_registrable(p_actividad, p_fecha, con);
  delete from privado.participacion where registro_id = r.id and persona_id <> yo and persona_id <> all(con);
  if (p_actividad, p_fecha) is distinct from (r.actividad_id, r.fecha) then
    -- Las respuestas eran para otra cosa: se empieza de nuevo, como al registrar.
    update privado.participacion set estado = 'sin_responder' where registro_id = r.id;
    update privado.registro set actividad_id = p_actividad, fecha = p_fecha where id = r.id returning * into r;
    perform privado.confirmar_autor(r);
  end if;
  perform privado.sumar_personas(r, con);
end $$;

create function public.borrar_registro(p_registro uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
  r privado.registro;
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  r := privado.registro_para_cambiar(p_registro, yo, true);
  perform privado.exigir_sin_confirmar(r);
  delete from privado.registro where id = r.id;
end $$;

create function public.anadir_personas(p_registro uuid, p_con uuid[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
  con uuid[] := privado.acompanantes(p_con, yo);
  r privado.registro;
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  r := privado.registro_para_cambiar(p_registro, yo, true);
  perform privado.exigir_acompanantes(r.actividad_id, con);
  perform privado.sumar_personas(r, con);
end $$;

-- Solo los registros en los que participa quien llama, con el valor de cada uno y sin sumas, totales ni recuentos.
create function public.mis_registros(p_anio int) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id,
      'actividad', a.id,
      'nombre', a.nombre,
      'categoria', a.categoria,
      'puntos', privado.puntos(a.id, p_anio),
      'fecha', r.fecha,
      'es_mio', r.creado_por = yo,
      'mi_estado', mia.estado,
      'puntua', exists (select from privado.puntuan x where x.registro_id = r.id and x.persona_id = yo),
      'editable', r.creado_por = yo and not privado.destapado(p_anio) and not privado.confirmado_por_otros(r),
      'personas', privado.otras_personas(r.id, yo)
    ) order by r.fecha desc, r.creado_en desc, r.id), '[]')
    from privado.participacion mia
    join privado.registro r on r.id = mia.registro_id
    join privado.actividad a on a.id = r.actividad_id
    where mia.persona_id = yo and privado.anio_de(r.fecha) = p_anio
  );
end $$;

-- Lo que falta por responder a quien llama y todavía está a tiempo.
create function public.pendientes() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  perform privado.cerrar_propuestas();
  perform privado.yo();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'registro', r.id,
      'actividad', a.id,
      'nombre', a.nombre,
      'fecha', r.fecha,
      'creada_en', r.creado_en,
      'creado_por', autor.nombre,
      'personas', privado.otras_personas(r.id, yo)
    ) order by r.fecha, r.creado_en, r.id), '[]')
    from privado.participacion mia
    join privado.registro r on r.id = mia.registro_id
    join privado.actividad a on a.id = r.actividad_id
    join privado.persona autor on autor.id = r.creado_por
    where mia.persona_id = yo and mia.estado = 'sin_responder' and not privado.destapado(privado.anio_de(r.fecha))
  );
end $$;

grant execute on function
  public.registrar(uuid, date, uuid[]),
  public.responder(uuid, boolean, uuid, date),
  public.editar_registro(uuid, uuid, date, uuid[]),
  public.borrar_registro(uuid),
  public.anadir_personas(uuid, uuid[]),
  public.mis_registros(int),
  public.pendientes()
to authenticated;
