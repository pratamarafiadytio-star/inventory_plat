-- Stokruang — Skema Database PostgreSQL (Supabase)
-- Jalankan migrasi ini di Supabase SQL Editor atau lewat Supabase CLI.

create extension if not exists pgcrypto;

-- 1. Pengguna / Petugas
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  password_hash text not null,
  role text not null default 'petugas',
  created_at timestamptz not null default now()
);

-- 2. Pengaturan Toko & Gudang (termasuk koordinat peta Leaflet)
create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  store_name text not null default 'Stokruang',
  store_address text not null default 'Jl. Gudang Utama No. 12, Bandung',
  store_phone text not null default '0812-3456-7890',
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  latitude double precision default -6.917464,
  longitude double precision default 107.619123,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id, store_name, store_address, store_phone, low_stock_threshold, latitude, longitude)
values (1, 'Stokruang', 'Jl. Gudang Utama No. 12, Bandung', '0812-3456-7890', 5, -6.917464, 107.619123)
on conflict (id) do nothing;

-- 3. Data Barang (kombinasi kode + ukuran HARUS unik)
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  kode text not null,
  nama text not null,
  ukuran text not null,
  satuan text not null default 'pcs',
  harga numeric(14, 2) not null default 0 check (harga >= 0),
  foto text default '',
  stok_awal integer not null default 0 check (stok_awal >= 0),
  stok integer not null default 0 check (stok >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_items_kode_ukuran_unique
  on public.items (lower(trim(kode)), lower(trim(ukuran)));

-- 4. Barang Masuk
create table if not exists public.stock_in (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null,
  item_id uuid not null references public.items(id) on delete restrict,
  kode_barang text not null,
  nama_barang text not null,
  ukuran text not null,
  satuan text not null,
  jumlah integer not null check (jumlah > 0),
  catatan text not null default '',
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_in_tanggal on public.stock_in (tanggal desc, created_at desc);

-- 5. Pesanan / PO
create sequence if not exists public.po_number_seq start 1;
create sequence if not exists public.receipt_number_seq start 1;

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  po_number text not null unique,
  customer_name text not null,
  order_date date not null,
  notes text not null default '',
  delivery_address text not null default '',
  delivery_lat double precision,
  delivery_lng double precision,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_purchase_orders_created on public.purchase_orders (created_at desc);

-- 6. Invoice per PO (INV-PO-00001, INV-PO-00001-02, dst.)
create table if not exists public.po_invoices (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  invoice_number text not null unique,
  sequence_no integer not null check (sequence_no >= 1),
  created_at timestamptz not null default now(),
  unique (po_id, sequence_no)
);

create index if not exists idx_po_invoices_po_id on public.po_invoices (po_id, sequence_no asc);

-- 7. Baris Barang pada PO (harga dikunci saat barang dipesan)
create table if not exists public.po_items (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  invoice_id uuid not null references public.po_invoices(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete restrict,
  order_date date not null,
  kode_barang text not null,
  nama_barang text not null,
  ukuran text not null,
  satuan text not null,
  qty integer not null check (qty > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  subtotal numeric(14, 2) not null check (subtotal >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_po_items_po_id on public.po_items (po_id, order_date asc, created_at asc);
create index if not exists idx_po_items_invoice_id on public.po_items (invoice_id, order_date asc, created_at asc);

-- 8. Pembayaran Invoice (tiap pembayaran -> 1 kwitansi bernomor unik + snapshot sisa)
create table if not exists public.po_payments (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  invoice_id uuid not null references public.po_invoices(id) on delete cascade,
  payment_date date not null,
  amount numeric(14, 2) not null check (amount > 0),
  remaining_after numeric(14, 2) not null check (remaining_after >= 0),
  notes text not null default '',
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_po_payments_po_id on public.po_payments (po_id, payment_date asc, created_at asc);
create index if not exists idx_po_payments_invoice_id on public.po_payments (invoice_id, payment_date asc, created_at asc);

-- 9. Barang Keluar (manual & otomatis dari PO)
create table if not exists public.stock_out (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null,
  item_id uuid not null references public.items(id) on delete restrict,
  kode_barang text not null,
  nama_barang text not null,
  ukuran text not null,
  satuan text not null,
  jumlah integer not null check (jumlah > 0),
  source text not null check (source in ('manual', 'po')),
  po_id uuid references public.purchase_orders(id) on delete set null,
  po_number text,
  invoice_number text,
  customer_name text,
  catatan text not null default '',
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_out_tanggal on public.stock_out (tanggal desc, created_at desc);

-- 10. Stock Opname
create table if not exists public.stock_opnames (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null,
  item_id uuid not null references public.items(id) on delete restrict,
  kode_barang text not null,
  nama_barang text not null,
  ukuran text not null,
  satuan text not null,
  stok_sistem integer not null,
  stok_fisik integer not null check (stok_fisik >= 0),
  selisih integer not null,
  catatan text not null default '',
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_opnames_tanggal on public.stock_opnames (tanggal desc, created_at desc);
