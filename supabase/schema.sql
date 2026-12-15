-- ASISTAPP Minimarket — esquema Supabase
-- Ejecutar en: Supabase > SQL Editor (o ya fue creado con scripts/setup-db.mjs)

create extension if not exists pgcrypto;

create table if not exists public.trabajadores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  dni text unique,
  usuario text unique not null,
  clave text not null,               -- texto plano en esta versión. Ver README (seguridad)
  telefono text default '',
  sueldo numeric(10,2) not null default 1230,
  hora_entrada text not null default '08:00',   -- formato HH:MM
  rol text not null default 'trabajador' check (rol in ('admin','trabajador')),
  activo boolean not null default true,
  created_at timestamptz default now()
);

create table if not exists public.asistencias (
  id uuid primary key default gen_random_uuid(),
  trabajador_id uuid not null references public.trabajadores(id) on delete cascade,
  fecha date not null,
  hora_entrada text,
  hora_salida text,
  minutos_tardanza int not null default 0,
  descuento numeric(10,2) not null default 0,
  metodo text not null default 'qr' check (metodo in ('qr','codigo','manual')),
  created_at timestamptz default now(),
  unique (trabajador_id, fecha)
);
create index if not exists idx_asistencias_fecha on public.asistencias(fecha);
create index if not exists idx_asistencias_trabajador on public.asistencias(trabajador_id);

create table if not exists public.configuracion (
  id int primary key check (id = 1),
  nombre_negocio text not null default 'Minimarket',
  tolerancia_minutos int not null default 10,
  hora_entrada_default text not null default '08:00',
  token_secreto text not null default 'minimarket-asist-2026'
);
insert into public.configuracion (id) values (1) on conflict (id) do nothing;

-- Permisos para la anon key (además de las políticas RLS de abajo)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.trabajadores to anon, authenticated;
grant select, insert, update, delete on public.asistencias to anon, authenticated;
grant select, insert, update, delete on public.configuracion to anon, authenticated;

-- RLS: políticas permisivas para la anon key (login propio de la app)
alter table public.trabajadores enable row level security;
alter table public.asistencias enable row level security;
alter table public.configuracion enable row level security;

drop policy if exists "todo_trabajadores" on public.trabajadores;
create policy "todo_trabajadores" on public.trabajadores
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "todo_asistencias" on public.asistencias;
create policy "todo_asistencias" on public.asistencias
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "todo_configuracion" on public.configuracion;
create policy "todo_configuracion" on public.configuracion
  for all to anon, authenticated using (true) with check (true);

-- Sin perfiles de prueba: solo la cuenta administradora inicial.
-- Los trabajadores reales se crean desde la app (Personal y sueldos).
-- Cambia la contraseña inicial tras el primer ingreso.
insert into public.trabajadores (nombre, dni, usuario, clave, telefono, sueldo, hora_entrada, rol) values
  ('Administrador', null, 'admin', 'admin123', '', 1500, '08:00', 'admin')
on conflict (usuario) do update set
  nombre = excluded.nombre, sueldo = excluded.sueldo,
  hora_entrada = excluded.hora_entrada, rol = excluded.rol, activo = true;

-- Elimina cuentas de prueba creadas en versiones anteriores (y sus asistencias)
delete from public.trabajadores
where usuario in ('juan','maria','carlos','ana');
