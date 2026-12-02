-- Stokruang v2 — Upgrade Skema Database PostgreSQL (Supabase)
-- Jalankan migrasi ini di Supabase SQL Editor setelah 0001_init_stokruang.sql.

-- 1. Upgrade tabel users (role: master | administrator, status aktif)
alter table public.users
  add column if not exists is_active boolean not null default true;

update public.users
  set role = 'administrator'
  where role in ('admin', 'petugas');

-- 2. Upgrade app_settings untuk Master Data (Kategori Ukuran, Satuan, Nama Barang & Foto)
alter table public.app_settings
  add column if not exists size_options jsonb not null default '["S","M","L","XL","XXL","All Size"]'::jsonb,
  add column if not exists size_categories jsonb not null default '[{"name":"Pakaian","sizes":["S","M","L","XL","XXL","All Size"]},{"name":"Plat & Material","sizes":["1.2mm","2mm","3mm","4mm"]}]'::jsonb,
  add column if not exists unit_options jsonb not null default '["pcs","lembar","batang","dus","kg","meter","pasang"]'::jsonb,
  add column if not exists item_name_options jsonb not null default '[]'::jsonb,
  add column if not exists item_name_photos jsonb not null default '{}'::jsonb;

-- 3. Tabel Resep Atasan (Master) untuk Barang Masuk & Barang Keluar
create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  recipe_code text not null unique,
  recipe_type text not null check (recipe_type in ('in', 'out')),
  order_date date not null,
  status text not null default 'pending' check (status in ('pending', 'processed', 'cancelled')),
  notes text not null default '',
  created_by uuid references public.users(id) on delete set null,
  created_by_name text not null default '',
  created_by_role text not null default 'master',
  processed_by uuid references public.users(id) on delete set null,
  processed_by_name text,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_recipes_type_status on public.recipes (recipe_type, status, created_at desc);

create table if not exists public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  item_id uuid references public.items(id) on delete set null,
  kode_barang text not null default '',
  nama_barang text not null,
  ukuran text not null default '',
  satuan text not null default 'pcs',
  qty integer not null check (qty > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_recipe_items_recipe_id on public.recipe_items (recipe_id, created_at asc);

-- 4. Upgrade stock_in (batch_code otomatis / kode resep atasan, sumber, foto bukti, PIC)
alter table public.stock_in
  add column if not exists batch_code text not null default '',
  add column if not exists source text not null default 'manual',
  add column if not exists recipe_id uuid references public.recipes(id) on delete set null,
  add column if not exists recipe_code text,
  add column if not exists foto text not null default '',
  add column if not exists created_by_name text not null default '',
  add column if not exists created_by_role text not null default '';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'stock_in_source_check'
  ) then
    alter table public.stock_in add constraint stock_in_source_check check (source in ('manual', 'recipe'));
  end if;
end $$;

-- 5. Upgrade stock_out (mendukung sumber 'recipe', batch_code otomatis, PIC)
alter table public.stock_out
  add column if not exists batch_code text not null default '',
  add column if not exists recipe_id uuid references public.recipes(id) on delete set null,
  add column if not exists recipe_code text,
  add column if not exists created_by_name text not null default '',
  add column if not exists created_by_role text not null default '';

alter table public.stock_out drop constraint if exists stock_out_source_check;
alter table public.stock_out add constraint stock_out_source_check check (source in ('manual', 'po', 'recipe'));

-- 6. Upgrade stock_opnames (batch_code, status_selisih untuk arsip surplus/kurang, PIC)
alter table public.stock_opnames
  add column if not exists batch_code text not null default '',
  add column if not exists status_selisih text not null default 'sesuai',
  add column if not exists created_by_name text not null default '',
  add column if not exists created_by_role text not null default '';

-- 7. Upgrade purchase_orders & po_payments untuk PIC
alter table public.purchase_orders
  add column if not exists created_by_name text not null default '',
  add column if not exists created_by_role text not null default '';

alter table public.po_payments
  add column if not exists created_by_name text not null default '',
  add column if not exists created_by_role text not null default '';

-- 8. Tabel Riwayat Aktivitas / Audit Log (PIC + role + jam)
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  module text not null,
  entity_id text,
  entity_label text not null default '',
  description text not null,
  actor_id uuid references public.users(id) on delete set null,
  actor_name text not null,
  actor_email text not null default '',
  actor_role text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_created on public.activity_logs (created_at desc);
create index if not exists idx_activity_logs_module on public.activity_logs (module, created_at desc);
