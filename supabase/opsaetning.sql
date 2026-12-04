-- Indsamling – opsætning af database i Supabase
-- Kopiér HELE filen ind i Supabase → SQL Editor → New query, og tryk Run.
-- Kan køres flere gange uden at ødelægge noget.
--
-- Sikkerhedsmodel:
--   * Tabellerne har Row Level Security slået til og INGEN regler. Ingen kan derfor
--     læse eller skrive direkte i dem. Al adgang går gennem funktionerne herunder,
--     som selv tjekker, hvem der spørger.
--   * Administrator = en bruger, der står i tabellen ind_admins.
--   * Bidragyder = en anonym bruger, der har åbnet et projekt med link + kode.
--     Han kan kun se og ændre det ene projekt.
--   * Projektkoden gemmes kun som en hash (bcrypt), aldrig i klartekst.

create extension if not exists pgcrypto with schema extensions;

-- 1. Tabeller
create table if not exists public.ind_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
create table if not exists public.ind_projekter (
  id uuid primary key default gen_random_uuid(),
  navn text not null,
  token text not null unique,
  kode_hash text not null,
  info jsonb not null default '{}'::jsonb,
  oprettet timestamptz not null default now(),
  opdateret timestamptz not null default now()
);
create table if not exists public.ind_medlemmer (
  user_id uuid not null references auth.users (id) on delete cascade,
  projekt_id uuid not null references public.ind_projekter (id) on delete cascade,
  navn text not null default '',
  oprettet timestamptz not null default now(),
  primary key (user_id, projekt_id)
);
create table if not exists public.ind_kategorier (
  projekt_id uuid not null references public.ind_projekter (id) on delete cascade,
  kategori text not null,
  note text not null default '',
  findes_ikke boolean not null default false,
  opdateret timestamptz not null default now(),
  primary key (projekt_id, kategori)
);
create table if not exists public.ind_filer (
  id uuid primary key,
  projekt_id uuid not null references public.ind_projekter (id) on delete cascade,
  kategori text not null,
  navn text not null,
  sti text not null,
  stoerrelse bigint not null default 0,
  type text not null default '',
  uploadet_af text not null default '',
  oprettet timestamptz not null default now()
);
create index if not exists ind_filer_projekt_idx on public.ind_filer (projekt_id);
create table if not exists public.ind_forsoeg (
  token text not null,
  tid timestamptz not null default now()
);
create index if not exists ind_forsoeg_idx on public.ind_forsoeg (token, tid);

-- 2. Luk for al direkte adgang til tabellerne
alter table public.ind_admins enable row level security;
alter table public.ind_projekter enable row level security;
alter table public.ind_medlemmer enable row level security;
alter table public.ind_kategorier enable row level security;
alter table public.ind_filer enable row level security;
alter table public.ind_forsoeg enable row level security;
revoke all on public.ind_admins, public.ind_projekter, public.ind_medlemmer,
  public.ind_kategorier, public.ind_filer, public.ind_forsoeg from anon, authenticated;

-- 3. Hjælpefunktioner
create or replace function public.ind_er_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ind_admins a where a.user_id = (select auth.uid()));
$$;

-- Har den aktuelle bruger adgang til projektet? (administrator eller medlem)
create or replace function public.ind_har_adgang(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.ind_admins a where a.user_id = (select auth.uid()))
    or exists (select 1 from public.ind_medlemmer m where m.user_id = (select auth.uid()) and m.projekt_id = p_id)
  );
$$;

-- Samme tjek, men ud fra mappenavnet i fil-lageret (første led i stien er projektets id)
create or replace function public.ind_adgang(p_mappe text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_mappe is null or p_mappe !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.ind_har_adgang(p_mappe::uuid);
end $$;

-- 4. Administrator: opret, vis, skift kode, slet
create or replace function public.ind_opret_projekt(p_navn text, p_kode text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.ind_projekter;
begin
  if not public.ind_er_admin() then raise exception 'Kun administrator'; end if;
  if length(trim(coalesce(p_navn, ''))) = 0 then raise exception 'Navn mangler'; end if;
  if length(coalesce(p_kode, '')) < 4 then raise exception 'Koden skal være mindst 4 tegn'; end if;
  insert into public.ind_projekter (navn, token, kode_hash)
  values (trim(p_navn), encode(extensions.gen_random_bytes(16), 'hex'),
          extensions.crypt(p_kode, extensions.gen_salt('bf', 10)))
  returning * into v;
  return jsonb_build_object('id', v.id, 'navn', v.navn, 'token', v.token);
end $$;

create or replace function public.ind_admin_liste() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.ind_er_admin() then raise exception 'Kun administrator'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'navn', p.navn, 'token', p.token, 'info', p.info, 'oprettet', p.oprettet,
      'kategorier', coalesce((select jsonb_object_agg(k.kategori, jsonb_build_object('note', k.note, 'findes_ikke', k.findes_ikke))
                              from public.ind_kategorier k where k.projekt_id = p.id), '{}'::jsonb),
      'antal', coalesce((select jsonb_object_agg(x.kategori, x.n)
                         from (select f.kategori, count(*) as n from public.ind_filer f where f.projekt_id = p.id group by f.kategori) x), '{}'::jsonb),
      'medlemmer', coalesce((select jsonb_agg(distinct m.navn) from public.ind_medlemmer m where m.projekt_id = p.id and m.navn <> ''), '[]'::jsonb)
    ) order by p.oprettet desc)
    from public.ind_projekter p), '[]'::jsonb);
end $$;

create or replace function public.ind_skift_kode(p_id uuid, p_kode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.ind_er_admin() then raise exception 'Kun administrator'; end if;
  if length(coalesce(p_kode, '')) < 4 then raise exception 'Koden skal være mindst 4 tegn'; end if;
  update public.ind_projekter set kode_hash = extensions.crypt(p_kode, extensions.gen_salt('bf', 10)), opdateret = now() where id = p_id;
  -- Alle, der har åbnet projektet med den gamle kode, skal skrive den nye
  delete from public.ind_medlemmer where projekt_id = p_id;
  delete from public.ind_forsoeg where token = (select token from public.ind_projekter where id = p_id);
end $$;

-- Sletter projektets rækker. Selve filerne slettes af appen først (gennem fil-lagerets API).
create or replace function public.ind_slet_projekt(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.ind_er_admin() then raise exception 'Kun administrator'; end if;
  delete from public.ind_projekter where id = p_id;
end $$;

-- 5. Bidragyder: åbn et projekt med link (token) + kode
-- Returnerer altid et svar i stedet for at fejle, så fejlforsøg bliver talt med.
create or replace function public.ind_tilslut(p_token text, p_kode text, p_navn text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.ind_projekter; v_uid uuid := (select auth.uid()); v_fejl int;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'fejl', 'login'); end if;
  delete from public.ind_forsoeg where tid < now() - interval '1 day';
  select count(*) into v_fejl from public.ind_forsoeg where token = left(coalesce(p_token, ''), 64) and tid > now() - interval '15 minutes';
  if v_fejl >= 8 then return jsonb_build_object('ok', false, 'fejl', 'spaerret'); end if;
  select * into v from public.ind_projekter where token = p_token;
  if not found or v.kode_hash <> extensions.crypt(coalesce(p_kode, ''), v.kode_hash) then
    insert into public.ind_forsoeg (token) values (left(coalesce(p_token, ''), 64));
    return jsonb_build_object('ok', false, 'fejl', 'forkert');
  end if;
  insert into public.ind_medlemmer (user_id, projekt_id, navn) values (v_uid, v.id, left(trim(coalesce(p_navn, '')), 80))
  on conflict (user_id, projekt_id) do update set navn = excluded.navn;
  return jsonb_build_object('ok', true, 'id', v.id, 'navn', v.navn);
end $$;

-- 6. Læs og skriv i ét projekt (administrator eller medlem)
create or replace function public.ind_hent(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.ind_projekter;
begin
  if not public.ind_har_adgang(p_id) then raise exception 'Ingen adgang'; end if;
  select * into v from public.ind_projekter where id = p_id;
  if not found then raise exception 'Projektet findes ikke'; end if;
  return jsonb_build_object(
    'id', v.id, 'navn', v.navn, 'info', v.info,
    'kategorier', coalesce((select jsonb_object_agg(k.kategori, jsonb_build_object('note', k.note, 'findes_ikke', k.findes_ikke))
                            from public.ind_kategorier k where k.projekt_id = p_id), '{}'::jsonb),
    'filer', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kategori', f.kategori, 'navn', f.navn, 'sti', f.sti,
                              'stoerrelse', f.stoerrelse, 'type', f.type, 'uploadet_af', f.uploadet_af, 'oprettet', f.oprettet) order by f.oprettet)
                       from public.ind_filer f where f.projekt_id = p_id), '[]'::jsonb));
end $$;

create or replace function public.ind_gem_info(p_id uuid, p_info jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.ind_har_adgang(p_id) then raise exception 'Ingen adgang'; end if;
  if length(p_info::text) > 20000 then raise exception 'For meget tekst'; end if;
  update public.ind_projekter set info = coalesce(p_info, '{}'::jsonb), opdateret = now() where id = p_id;
end $$;

create or replace function public.ind_gem_kategori(p_id uuid, p_kategori text, p_note text, p_findes_ikke boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.ind_har_adgang(p_id) then raise exception 'Ingen adgang'; end if;
  insert into public.ind_kategorier (projekt_id, kategori, note, findes_ikke)
  values (p_id, left(p_kategori, 60), left(coalesce(p_note, ''), 10000), coalesce(p_findes_ikke, false))
  on conflict (projekt_id, kategori) do update set note = excluded.note, findes_ikke = excluded.findes_ikke, opdateret = now();
  update public.ind_projekter set opdateret = now() where id = p_id;
end $$;

create or replace function public.ind_tilfoej_fil(p_fil uuid, p_projekt uuid, p_kategori text, p_navn text, p_sti text, p_stoerrelse bigint, p_type text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_navn text;
begin
  if not public.ind_har_adgang(p_projekt) then raise exception 'Ingen adgang'; end if;
  if p_sti is null or position(p_projekt::text || '/' in p_sti) <> 1 then raise exception 'Forkert sti'; end if;
  select m.navn into v_navn from public.ind_medlemmer m where m.user_id = (select auth.uid()) and m.projekt_id = p_projekt;
  if v_navn is null and public.ind_er_admin() then v_navn := 'Administrator'; end if;
  insert into public.ind_filer (id, projekt_id, kategori, navn, sti, stoerrelse, type, uploadet_af)
  values (p_fil, p_projekt, left(p_kategori, 60), left(p_navn, 300), p_sti, coalesce(p_stoerrelse, 0), left(coalesce(p_type, ''), 120), coalesce(v_navn, ''))
  on conflict (id) do nothing;
  update public.ind_projekter set opdateret = now() where id = p_projekt;
end $$;

create or replace function public.ind_slet_fil(p_fil uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_projekt uuid;
begin
  select projekt_id into v_projekt from public.ind_filer where id = p_fil;
  if not found then return; end if;
  if not public.ind_har_adgang(v_projekt) then raise exception 'Ingen adgang'; end if;
  delete from public.ind_filer where id = p_fil;
end $$;

-- 7. Kun brugere, der er logget ind (også anonymt), må kalde funktionerne.
--    Uden login kan man intet.
revoke execute on function
  public.ind_er_admin(), public.ind_har_adgang(uuid), public.ind_adgang(text),
  public.ind_opret_projekt(text, text), public.ind_admin_liste(), public.ind_skift_kode(uuid, text),
  public.ind_slet_projekt(uuid), public.ind_tilslut(text, text, text), public.ind_hent(uuid),
  public.ind_gem_info(uuid, jsonb), public.ind_gem_kategori(uuid, text, text, boolean),
  public.ind_tilfoej_fil(uuid, uuid, text, text, text, bigint, text), public.ind_slet_fil(uuid)
from public, anon;
grant execute on function
  public.ind_er_admin(), public.ind_har_adgang(uuid), public.ind_adgang(text),
  public.ind_opret_projekt(text, text), public.ind_admin_liste(), public.ind_skift_kode(uuid, text),
  public.ind_slet_projekt(uuid), public.ind_tilslut(text, text, text), public.ind_hent(uuid),
  public.ind_gem_info(uuid, jsonb), public.ind_gem_kategori(uuid, text, text, boolean),
  public.ind_tilfoej_fil(uuid, uuid, text, text, text, bigint, text), public.ind_slet_fil(uuid)
to authenticated;
grant usage on schema public to anon, authenticated;

-- 8. Privat fil-lager. Stien er altid <projektets id>/<filens id>.<endelse>
insert into storage.buckets (id, name, public, file_size_limit)
values ('indsamling', 'indsamling', false, 52428800)
on conflict (id) do nothing;
drop policy if exists ind_filer_laes on storage.objects;
create policy ind_filer_laes on storage.objects for select to authenticated
  using (bucket_id = 'indsamling' and public.ind_adgang((storage.foldername(name))[1]));
drop policy if exists ind_filer_skriv on storage.objects;
create policy ind_filer_skriv on storage.objects for insert to authenticated
  with check (bucket_id = 'indsamling' and public.ind_adgang((storage.foldername(name))[1]));
drop policy if exists ind_filer_slet on storage.objects;
create policy ind_filer_slet on storage.objects for delete to authenticated
  using (bucket_id = 'indsamling' and public.ind_adgang((storage.foldername(name))[1]));
