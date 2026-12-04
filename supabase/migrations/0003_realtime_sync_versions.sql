-- Stokruang v3 — Change-Driven Sync Versions + Supabase Realtime Push
-- Jalankan migrasi ini di Supabase SQL Editor agar setiap perubahan di database
-- (dari user lain, Cloudflare Worker, maupun langsung di Supabase Table Editor)
-- otomatis menaikkan versi modul dan mendorong event Realtime ke browser tanpa polling.

-- 1. Tabel metadata versi per modul (TIDAK menyimpan data sensitif bisnis)
create table if not exists public.sync_versions (
  module text primary key,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.sync_versions replica identity full;

insert into public.sync_versions (module, version)
values
  ('dashboard', 1),
  ('items', 1),
  ('stock-in', 1),
  ('stock-out', 1),
  ('pos', 1),
  ('recipes', 1),
  ('stock-opnames', 1),
  ('activities', 1),
  ('settings', 1),
  ('users', 1)
on conflict (module) do nothing;

-- 2. RLS: hanya metadata versi (module, version, updated_at) yang boleh dibaca publik
--    oleh Supabase Realtime (anon key). Penulisan hanya lewat trigger / service_role.
alter table public.sync_versions enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'sync_versions'
      and policyname = 'sync_versions_public_read'
  ) then
    create policy sync_versions_public_read
      on public.sync_versions
      for select
      using (true);
  end if;
end $$;

-- 3. Trigger statement-level: batch insert 100 baris hanya menaikkan versi 1x!
create or replace function public.bump_sync_modules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  m text;
begin
  foreach m in array tg_argv loop
    insert into public.sync_versions (module, version, updated_at)
    values (m, 2, now())
    on conflict (module) do update
      set version = public.sync_versions.version + 1,
          updated_at = now();
  end loop;
  return null;
end;
$$;

-- Helper pemasangan trigger idempoten untuk setiap tabel inti
do $$
begin
  -- items -> items, dashboard
  drop trigger if exists trg_sync_items on public.items;
  create trigger trg_sync_items
    after insert or update or delete on public.items
    for each statement execute function public.bump_sync_modules('items', 'dashboard');

  -- stock_in -> stock-in, dashboard
  drop trigger if exists trg_sync_stock_in on public.stock_in;
  create trigger trg_sync_stock_in
    after insert or update or delete on public.stock_in
    for each statement execute function public.bump_sync_modules('stock-in', 'dashboard');

  -- stock_out -> stock-out, dashboard
  drop trigger if exists trg_sync_stock_out on public.stock_out;
  create trigger trg_sync_stock_out
    after insert or update or delete on public.stock_out
    for each statement execute function public.bump_sync_modules('stock-out', 'dashboard');

  -- purchase_orders / po_invoices / po_items / po_payments -> pos, dashboard
  drop trigger if exists trg_sync_purchase_orders on public.purchase_orders;
  create trigger trg_sync_purchase_orders
    after insert or update or delete on public.purchase_orders
    for each statement execute function public.bump_sync_modules('pos', 'dashboard');

  drop trigger if exists trg_sync_po_invoices on public.po_invoices;
  create trigger trg_sync_po_invoices
    after insert or update or delete on public.po_invoices
    for each statement execute function public.bump_sync_modules('pos', 'dashboard');

  drop trigger if exists trg_sync_po_items on public.po_items;
  create trigger trg_sync_po_items
    after insert or update or delete on public.po_items
    for each statement execute function public.bump_sync_modules('pos', 'dashboard');

  drop trigger if exists trg_sync_po_payments on public.po_payments;
  create trigger trg_sync_po_payments
    after insert or update or delete on public.po_payments
    for each statement execute function public.bump_sync_modules('pos', 'dashboard');

  -- stock_opnames -> stock-opnames, dashboard
  drop trigger if exists trg_sync_stock_opnames on public.stock_opnames;
  create trigger trg_sync_stock_opnames
    after insert or update or delete on public.stock_opnames
    for each statement execute function public.bump_sync_modules('stock-opnames', 'dashboard');

  -- app_settings -> settings, dashboard
  drop trigger if exists trg_sync_app_settings on public.app_settings;
  create trigger trg_sync_app_settings
    after insert or update or delete on public.app_settings
    for each statement execute function public.bump_sync_modules('settings', 'dashboard');

  -- users -> users
  drop trigger if exists trg_sync_users on public.users;
  create trigger trg_sync_users
    after insert or update or delete on public.users
    for each statement execute function public.bump_sync_modules('users');

  -- recipes & recipe_items (jika sudah ada dari migrasi 0002_v2)
  if to_regclass('public.recipes') is not null then
    drop trigger if exists trg_sync_recipes on public.recipes;
    create trigger trg_sync_recipes
      after insert or update or delete on public.recipes
      for each statement execute function public.bump_sync_modules('recipes', 'dashboard');
  end if;

  if to_regclass('public.recipe_items') is not null then
    drop trigger if exists trg_sync_recipe_items on public.recipe_items;
    create trigger trg_sync_recipe_items
      after insert or update or delete on public.recipe_items
      for each statement execute function public.bump_sync_modules('recipes', 'dashboard');
  end if;

  -- activity_logs (jika sudah ada)
  if to_regclass('public.activity_logs') is not null then
    drop trigger if exists trg_sync_activity_logs on public.activity_logs;
    create trigger trg_sync_activity_logs
      after insert or update or delete on public.activity_logs
      for each statement execute function public.bump_sync_modules('activities', 'dashboard');
  end if;
end $$;

-- 4. Aktifkan Supabase Realtime HANYA untuk tabel public.sync_versions
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'sync_versions'
    ) then
      alter publication supabase_realtime add table public.sync_versions;
    end if;
  end if;
end $$;
