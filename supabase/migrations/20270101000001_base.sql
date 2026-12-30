-- Personas y calendario de temporadas.
-- El navegador no toca tablas: solo llama a las funciones de public que se conceden al final.

-- Nada de lo que se cree nace con permisos. El de PUBLIC para ejecutar funciones es global: sin «in schema».
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from public, anon, authenticated, service_role;

create schema privado;

create table privado.persona (
  id uuid primary key default gen_random_uuid(),
  auth_id uuid unique references auth.users on delete set null,
  usuario text not null unique check (usuario ~ '^[a-z0-9_-]{2,20}$'),
  nombre text not null check (nombre = btrim(nombre) and char_length(nombre) between 1 and 30),
  inicial text not null check (char_length(inicial) = 1 and inicial <> ' '),
  color text not null unique check (color ~ '^#[0-9a-f]{6}$'),
  activa boolean not null default true,
  admin boolean not null default false
);
alter table privado.persona enable row level security;

-- Reloj y fechas. Todas las reglas van en hora de Madrid.

-- Las pruebas sustituyen esta función para fijar el momento.
create function privado.ahora() returns timestamptz
language sql stable set search_path = ''
as $$ select now() $$;

create function privado.hoy() returns date
language sql stable set search_path = ''
as $$ select (privado.ahora() at time zone 'Europe/Madrid')::date $$;

-- El marcador de un año se destapa el 6 de enero siguiente a las 00:00.
create function privado.destape(anio int) returns timestamptz
language sql stable set search_path = ''
as $$ select make_timestamptz(anio + 1, 1, 6, 0, 0, 0, 'Europe/Madrid') $$;

create function privado.destapado(anio int) returns boolean
language sql stable set search_path = ''
as $$ select privado.ahora() >= privado.destape(anio) $$;

-- Quién llama.

create function privado.yo() returns uuid
language plpgsql stable set search_path = ''
as $$
declare
  persona_id uuid;
begin
  select id into persona_id from privado.persona where auth_id = auth.uid() and activa;
  if persona_id is null then
    raise exception using message = 'SIN_ACCESO';
  end if;
  return persona_id;
end $$;

create function privado.exigir_admin() returns void
language plpgsql stable set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  if not (select admin from privado.persona where id = yo) then
    raise exception using message = 'SOLO_ADMIN';
  end if;
end $$;

-- Escribir personas: recorta y normaliza, y traduce los fallos de las restricciones a códigos.

create function privado.guardar_persona(
  p_id uuid, p_auth_id uuid, p_usuario text, p_nombre text, p_inicial text, p_color text
) returns uuid
language plpgsql set search_path = ''
as $$
declare
  persona_id uuid := p_id;
  v_nombre text := btrim(p_nombre);
  v_inicial text := upper(btrim(p_inicial));
  v_color text := lower(btrim(p_color));
  restriccion text;
begin
  if p_id is null then
    insert into privado.persona(auth_id, usuario, nombre, inicial, color)
    values (p_auth_id, p_usuario, v_nombre, v_inicial, v_color)
    returning id into persona_id;
  else
    update privado.persona set nombre = v_nombre, inicial = v_inicial, color = v_color where id = p_id;
    if not found then
      raise exception using message = 'NO_EXISTE';
    end if;
  end if;
  return persona_id;
exception
  when check_violation or not_null_violation then
    raise exception using message = 'DATOS_NO_VALIDOS';
  when unique_violation then
    get stacked diagnostics restriccion = constraint_name;
    raise exception using message =
      case restriccion when 'persona_color_key' then 'COLOR_OCUPADO' else 'USUARIO_OCUPADO' end;
end $$;

-- Funciones expuestas.

create function public.mi_perfil() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  yo uuid := privado.yo();
begin
  return (
    select jsonb_build_object('id', id, 'usuario', usuario, 'nombre', nombre,
      'inicial', inicial, 'color', color, 'admin', admin)
    from privado.persona where id = yo
  );
end $$;

create function public.personas_activas() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform privado.yo();
  return (
    select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'inicial', inicial, 'color', color)
      order by nombre)
    from privado.persona where activa
  );
end $$;

create function public.estado_temporada() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  primera constant int := 2027;
  hoy date;
  anio int;
  margen int;
  proximo date;
begin
  perform privado.yo();
  hoy := privado.hoy();
  -- Antes de la primera temporada, la que está en curso es esa.
  anio := greatest(extract(year from hoy)::int, primera);
  -- Del 1 al 5 de enero el año anterior sigue tapado y admite cambios.
  if anio > primera and not privado.destapado(anio - 1) then
    margen := anio - 1;
  end if;
  proximo := (privado.destape(coalesce(margen, anio)) at time zone 'Europe/Madrid')::date;
  return jsonb_build_object(
    'hoy', hoy,
    'anio', anio,
    'proximo_destape', proximo,
    'dias', proximo - hoy,
    'margen_anio', margen,
    'destapados', array(
      select a from generate_series(primera, anio - 1) as a where privado.destapado(a) order by a
    )
  );
end $$;

-- Administrar personas.

create function public.admin_personas() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform privado.exigir_admin();
  return (
    select jsonb_agg(jsonb_build_object('id', id, 'usuario', usuario, 'nombre', nombre, 'inicial', inicial,
      'color', color, 'activa', activa, 'admin', admin, 'con_acceso', auth_id is not null) order by nombre)
    from privado.persona
  );
end $$;

create function public.admin_editar_persona(p_id uuid, p_nombre text, p_inicial text, p_color text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform privado.exigir_admin();
  if p_id is null then
    raise exception using message = 'NO_EXISTE';
  end if;
  perform privado.guardar_persona(p_id, null, null, p_nombre, p_inicial, p_color);
end $$;

-- Solo para la Edge Function admin-usuarios, que antes comprueba que quien llama administra. Con service_role no hay
-- persona que llame, así que no empiezan por privado.yo().
-- Las que cambian quién está activo ponen al día las votaciones (migración de actividades) antes, para que lo ya
-- vencido cuente a las personas de entonces, y después, por si ya no falta nadie por votar.

create function public.srv_crear_persona(p_auth_id uuid, p_usuario text, p_nombre text, p_inicial text, p_color text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  persona_id uuid;
begin
  perform privado.cerrar_propuestas();
  persona_id := privado.guardar_persona(null, p_auth_id, p_usuario, p_nombre, p_inicial, p_color);
  perform privado.cerrar_propuestas();
  return persona_id;
end $$;

create function public.srv_vincular(p_id uuid, p_auth_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update privado.persona set auth_id = p_auth_id where id = p_id and auth_id is null;
  if not found then
    raise exception using message =
      case when exists (select from privado.persona where id = p_id) then 'YA_TIENE_ACCESO' else 'NO_EXISTE' end;
  end if;
end $$;

-- Antes de borrar una cuenta: solo un «sí» rotundo permite hacerlo.
create function public.srv_cuenta_sin_persona(p_auth_id uuid) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  return p_auth_id is not null and not exists (select from privado.persona where auth_id = p_auth_id);
end $$;

-- La cuenta de la persona, o null si no tiene, para cambiarla en Auth.
create function public.srv_cuenta(p_id uuid) returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  cuenta uuid;
begin
  select auth_id into cuenta from privado.persona where id = p_id;
  if not found then
    raise exception using message = 'NO_EXISTE';
  end if;
  return cuenta;
end $$;

-- También devuelve la cuenta, como srv_cuenta(), para vetarla después en Auth.
create function public.srv_activar(p_id uuid, p_activa boolean) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  cuenta uuid;
begin
  perform privado.cerrar_propuestas();
  update privado.persona set activa = p_activa where id = p_id returning auth_id into cuenta;
  if not found then
    raise exception using message = 'NO_EXISTE';
  end if;
  perform privado.cerrar_propuestas();
  return cuenta;
end $$;

grant execute on function
  public.admin_personas(),
  public.admin_editar_persona(uuid, text, text, text),
  public.mi_perfil(),
  public.personas_activas(),
  public.estado_temporada()
to authenticated;

grant execute on function
  public.srv_crear_persona(uuid, text, text, text, text),
  public.srv_vincular(uuid, uuid),
  public.srv_cuenta(uuid),
  public.srv_cuenta_sin_persona(uuid),
  public.srv_activar(uuid, boolean)
to service_role;
