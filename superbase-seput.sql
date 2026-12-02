-- =====================================================
-- Bitácora SAMIC - Configuración de base de datos
-- Pegar completo en Supabase > SQL Editor > Run
-- =====================================================

-- 1) Perfiles (uno por cada persona que se registra)
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  nombre text not null,
  anio text,
  rol text not null default 'residente' check (rol in ('residente','instructor')),
  creado timestamptz default now()
);

-- 2) Sesiones de simulación
create table public.sesiones (
  id bigint generated always as identity primary key,
  creado timestamptz default now(),
  residente_id uuid not null references public.profiles(id) on delete cascade,
  registrado_por uuid not null references public.profiles(id),
  residente text not null,
  anio text,
  instructor text,
  fecha date not null,
  ejercicio text not null,
  tiempos int[] default '{}',
  intentos int default 0,
  mejor_seg int,
  promedio_seg int,
  tipo_eval text check (tipo_eval in ('GOALS','OSATS')),
  puntaje int,
  maximo int,
  estado text,
  debriefing text
);

create index sesiones_residente_idx on public.sesiones(residente_id, fecha);

-- 3) Función auxiliar: ¿el usuario actual es instructor?
create or replace function public.es_instructor()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and rol = 'instructor'
  );
$$;

-- 4) Al crear una cuenta, se crea el perfil automáticamente (siempre como 'residente')
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, nombre, anio, rol)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'anio',
    'residente'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5) Seguridad por fila (RLS)
alter table public.profiles enable row level security;
alter table public.sesiones enable row level security;

-- Perfiles: cada uno ve el suyo; el instructor ve todos
create policy "perfiles_select" on public.profiles
  for select using (id = auth.uid() or public.es_instructor());

-- Sesiones: el residente ve las suyas; el instructor ve todas
create policy "sesiones_select" on public.sesiones
  for select using (residente_id = auth.uid() or public.es_instructor());

-- Sesiones: el residente carga las suyas; el instructor puede cargar de cualquiera
create policy "sesiones_insert" on public.sesiones
  for insert with check (
    registrado_por = auth.uid()
    and (residente_id = auth.uid() or public.es_instructor())
  );

-- Solo el instructor puede borrar sesiones
create policy "sesiones_delete" on public.sesiones
  for delete using (public.es_instructor());

-- =====================================================
-- 6) Convertir a una persona en instructor
--    (ejecutar DESPUÉS de que esa persona se haya registrado)
-- =====================================================
-- update public.profiles set rol = 'instructor' where email = 'tu-email@ejemplo.com';
