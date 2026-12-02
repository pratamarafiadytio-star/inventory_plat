-- Stokruang v2 — Migrasi Tambahan (Idempoten / Aman dijalankan berulang)
-- Jalankan di Supabase SQL Editor untuk mengaktifkan seluruh fitur Master/Admin,
-- Pengaturan Ukuran/Kategori/Satuan/Nama Barang, Resep Atasan, Batch SO, & Audit Log.

-- 1. Pastikan role & status aktif pada users
alter table public.users
  add column if not exists is_active boolean not null default true;

-- 2. Master Kategori Ukuran, Ukuran, Satuan, dan Nama Barang (beserta Foto per Nama Barang)
create table if not exists public.size_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.master_sizes (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.size_categories(id) on delete cascade,
  category_name text not null,
  label text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_master_sizes_cat_label_unique
  on public.master_sizes (lower(trim(category_name)), lower(trim(label)));

create table if not exists public.master_units (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.master_item_names (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  foto text not null default '',
  created_at timestamptz not null default now()
);

-- Seed awal kategori ukuran, satuan
insert into public.size_categories (name)
values ('Pakaian'), ('Plat / Besi'), ('Umum')
on conflict (name) do nothing;

insert into public.master_units (name)
values ('pcs'), ('lembar'), ('batang'), ('dus'), ('box'), ('pack'), ('set'), ('kg'), ('roll')
on conflict (name) do nothing;

-- 3. Resep Atasan (Master) untuk Barang Masuk & Barang Keluar
create table if not exists public.stock_recipes (
  id uuid primary key default gen_random_uuid(),
  recipe_code text not null unique,
  direction text not null check (direction in ('in', 'out')),
  order_date date not null,
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending', 'completed')),
  created_by uuid references public.users(id) on delete set null,
  created_by_name text not null default '',
  processed_by uuid references public.users(id) on delete set null,
  processed_by_name text not null default '',
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_recipes_dir_status on public.stock_recipes (direction, status, created_at desc);

create table if not exists public.stock_recipe_items (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.stock_recipes(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete restrict,
  kode_barang text not null,
  nama_barang text not null,
  ukuran text not null,
  satuan text not null,
  qty integer not null check (qty > 0),
  processed_qty integer
);

create index if not exists idx_stock_recipe_items_recipe on public.stock_recipe_items (recipe_id);

-- 4. Perluas stock_in untuk batch kode sistem, sumber resep/manual, & PIC
alter table public.stock_in
  add column if not exists batch_code text not null default '',
  add column if not exists source text not null default 'manual',
  add column if not exists recipe_id uuid references public.stock_recipes(id) on delete set null,
  add column if not exists recipe_code text,
  add column if not exists created_by_name text not null default '',
  add column if not exists created_by_role text not null default '';

-- 5. Perluas stock_out untuk sumber 'resep', batch kode sistem, & PIC
alter table public.stock_out
  drop constraint if exists stock_out_source_check;

alter table public.stock_out
  add constraint stock_out_source_check check (source in ('manual', 'po', 'resep'));

alter table public.stock_out
  add column if not exists batch_code text not null default '',
  add column if not exists recipe_id uuid references public.stock_recipes(id) on delete set null,
  add column if not exists recipe_code text,
  add column if not exists created_by_name text not null default '',
  add column if not exists created_by_role text not null default '';

-- 6. Perluas stock_opnames untuk batch SO & PIC
alter table public.stock_opnames
  add column if not exists batch_code text not null default '',
  add column if not exists created_by_name text not null default '',
  add column if not exists created_by_role text not null default '';

-- 7. Perluas purchase_orders & po_payments dengan PIC
alter table public.purchase_orders
  add column if not exists created_by_name text not null default '';

alter table public.po_payments
  add column if not exists created_by_name text not null default '';

-- 8. Audit History (PIC & Jam untuk setiap pergerakan sistem)
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  module text not null,
  action text not null,
  reference_code text not null default '',
  summary text not null,
  actor_id uuid references public.users(id) on delete set null,
  actor_name text not null,
  actor_email text not null default '',
  actor_role text not null default 'admin',
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_created on public.activity_logs (created_at desc);
create index if not exists idx_activity_logs_module on public.activity_logs (module, created_at desc);
