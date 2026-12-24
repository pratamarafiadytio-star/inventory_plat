-- Stokruang JR Care v4 — Warehouse Management & Sales System Migration
-- Jalankan migrasi ini di Supabase SQL Editor setelah 0001, 0002_v2, dan 0003.

create extension if not exists pgcrypto;

-- 1. Pengaturan Perusahaan, Stempel, Rekening Bank, Format Dokumen & Pajak
alter table public.app_settings
  add column if not exists store_logo text not null default '',
  add column if not exists store_tagline text not null default 'Inventori & Pesanan',
  add column if not exists company_email text not null default 'gbwmedica@gmail.com',
  add column if not exists company_fax text not null default '',
  add column if not exists company_siup text not null default '8120319100766',
  add column if not exists company_npwp text not null default '31.277.490.4-517.000',
  add column if not exists company_ipak text not null default 'FK.01.01/VI/065-e/2019',
  add column if not exists company_website text not null default 'https://www.globalbagjawiratama.co.id',
  add column if not exists company_stamp text not null default '/gbw-stamp.png',
  add column if not exists bank_name text not null default 'Bank BNI',
  add column if not exists bank_account_number text not null default '231407343',
  add column if not exists bank_account_holder text not null default 'PT Global Bagja Wiratama',
  add column if not exists dn_prefix text not null default 'DN/GWB/2026/',
  add column if not exists dn_next_seq integer not null default 1,
  add column if not exists invoice_prefix text not null default 'FP/GWB/2026/',
  add column if not exists invoice_next_seq integer not null default 1,
  add column if not exists default_ppn_percent numeric(5, 2) not null default 11,
  add column if not exists default_pph_percent numeric(5, 2) not null default 2,
  add column if not exists recipe_out_next_seq integer not null default 1;

-- 2. Master Barang: Code JR Care, Spesifikasi, Status Aktif
alter table public.items
  add column if not exists code_jr_care text not null default '',
  add column if not exists spesifikasi text not null default '',
  add column if not exists is_active boolean not null default true;

create index if not exists idx_items_code_jr_care on public.items (lower(trim(code_jr_care)));
create index if not exists idx_items_is_active on public.items (is_active);

-- 3. Master Customer / Rumah Sakit
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  nib text not null default '',
  npwp text not null default '',
  notes text not null default '',
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_customers_name_unique on public.customers (lower(trim(name)));
create index if not exists idx_customers_active on public.customers (is_active, name);

-- 4. Purchase Order & PO Items: Customer ID, Nama Pasien, Tanggal Kirim, PPh, Reservasi & Checklist Stok
alter table public.purchase_orders
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists patient_name text not null default '',
  add column if not exists delivery_date date,
  add column if not exists subtotal_amount numeric(14, 2) not null default 0,
  add column if not exists pph_percent numeric(5, 2) not null default 0,
  add column if not exists pph_amount numeric(14, 2) not null default 0,
  add column if not exists grand_total numeric(14, 2) not null default 0,
  add column if not exists po_status text not null default 'pending',
  add column if not exists stock_deducted boolean not null default false,
  add column if not exists stock_deducted_at timestamptz,
  add column if not exists stock_deducted_by uuid references public.users(id) on delete set null,
  add column if not exists stock_deducted_by_name text not null default '';

alter table public.po_items
  add column if not exists code_jr_care text not null default '',
  add column if not exists reserved_qty integer not null default 0 check (reserved_qty >= 0),
  add column if not exists dispatched_qty integer not null default 0 check (dispatched_qty >= 0),
  add column if not exists shortage_qty integer not null default 0 check (shortage_qty >= 0);

-- 5. Barang Keluar Non-PO: Customer, Pasien, Tanggal Kirim, Jenis Transaksi, Harga, Checklist Stok
alter table public.stock_out
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists code_jr_care text not null default '',
  add column if not exists patient_name text not null default '',
  add column if not exists delivery_date date,
  add column if not exists transaction_type text not null default 'sale',
  add column if not exists unit_price numeric(14, 2) not null default 0,
  add column if not exists subtotal numeric(14, 2) not null default 0,
  add column if not exists stock_deducted boolean not null default true,
  add column if not exists stock_deducted_at timestamptz,
  add column if not exists delivery_note_id uuid;

-- 6. Delivery Notes (Dokumen Pengiriman Utama)
create table if not exists public.delivery_notes (
  id uuid primary key default gen_random_uuid(),
  dn_number text not null unique,
  source_type text not null check (source_type in ('po', 'stock_out')),
  po_id uuid references public.purchase_orders(id) on delete set null,
  po_number text not null default '',
  po_date date,
  stock_out_batch_code text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  customer_address text not null default '',
  patient_name text not null default '',
  delivery_date date not null,
  subtotal numeric(14, 2) not null default 0,
  ppn_percent numeric(5, 2) not null default 11,
  ppn_amount numeric(14, 2) not null default 0,
  grand_total numeric(14, 2) not null default 0,
  received_by text not null default '',
  prepared_by text not null default '',
  approved_by text not null default '',
  notes text not null default '',
  is_billable boolean not null default true,
  stock_deducted boolean not null default false,
  status text not null default 'issued' check (status in ('issued', 'delivered', 'cancelled')),
  created_by uuid references public.users(id) on delete set null,
  created_by_name text not null default '',
  created_by_role text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_delivery_notes_created on public.delivery_notes (created_at desc);
create index if not exists idx_delivery_notes_customer on public.delivery_notes (customer_id, delivery_date desc);
create index if not exists idx_delivery_notes_po on public.delivery_notes (po_id);

create table if not exists public.delivery_note_items (
  id uuid primary key default gen_random_uuid(),
  delivery_note_id uuid not null references public.delivery_notes(id) on delete cascade,
  po_item_id uuid references public.po_items(id) on delete set null,
  stock_out_id uuid references public.stock_out(id) on delete set null,
  item_id uuid references public.items(id) on delete set null,
  kode_barang text not null,
  code_jr_care text not null default '',
  nama_barang text not null,
  ukuran text not null default '',
  satuan text not null default 'pcs',
  qty integer not null check (qty > 0),
  unit_price numeric(14, 2) not null default 0,
  subtotal numeric(14, 2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_dn_items_dn_id on public.delivery_note_items (delivery_note_id, created_at asc);

-- 7. Faktur Penjualan (Dibuat dari Delivery Note)
create table if not exists public.sales_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  delivery_note_id uuid not null references public.delivery_notes(id) on delete restrict,
  dn_number text not null,
  po_id uuid references public.purchase_orders(id) on delete set null,
  po_number text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  customer_address text not null default '',
  patient_name text not null default '',
  invoice_date date not null,
  subtotal numeric(14, 2) not null default 0,
  ppn_percent numeric(5, 2) not null default 11,
  ppn_amount numeric(14, 2) not null default 0,
  pph_percent numeric(5, 2) not null default 0,
  pph_amount numeric(14, 2) not null default 0,
  grand_total numeric(14, 2) not null default 0,
  notes text not null default '',
  status text not null default 'unpaid' check (status in ('unpaid', 'partial', 'paid', 'cancelled')),
  created_by uuid references public.users(id) on delete set null,
  created_by_name text not null default '',
  created_by_role text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_sales_invoices_dn on public.sales_invoices (delivery_note_id);
create index if not exists idx_sales_invoices_customer on public.sales_invoices (customer_id, invoice_date desc);

create table if not exists public.sales_invoice_items (
  id uuid primary key default gen_random_uuid(),
  sales_invoice_id uuid not null references public.sales_invoices(id) on delete cascade,
  delivery_note_item_id uuid references public.delivery_note_items(id) on delete set null,
  item_id uuid references public.items(id) on delete set null,
  kode_barang text not null,
  code_jr_care text not null default '',
  nama_barang text not null,
  ukuran text not null default '',
  satuan text not null default 'pcs',
  qty integer not null check (qty > 0),
  unit_price numeric(14, 2) not null default 0,
  subtotal numeric(14, 2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_sales_invoice_items_inv on public.sales_invoice_items (sales_invoice_id, created_at asc);

-- 8. Pembayaran Customer Terpusat & Alokasi
create table if not exists public.customer_payments (
  id uuid primary key default gen_random_uuid(),
  payment_number text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  payment_date date not null,
  amount numeric(14, 2) not null check (amount > 0),
  allocated_amount numeric(14, 2) not null default 0,
  credit_balance numeric(14, 2) not null default 0,
  payment_method text not null default 'Transfer Bank',
  proof_url text not null default '',
  proof_name text not null default '',
  notes text not null default '',
  status text not null default 'posted' check (status in ('posted', 'cancelled')),
  created_by uuid references public.users(id) on delete set null,
  created_by_name text not null default '',
  created_by_role text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_customer_payments_cust on public.customer_payments (customer_id, payment_date desc);

create table if not exists public.customer_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.customer_payments(id) on delete cascade,
  sales_invoice_id uuid references public.sales_invoices(id) on delete set null,
  delivery_note_id uuid references public.delivery_notes(id) on delete set null,
  document_number text not null,
  allocated_amount numeric(14, 2) not null check (allocated_amount > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_cpa_payment on public.customer_payment_allocations (payment_id);
create index if not exists idx_cpa_invoice on public.customer_payment_allocations (sales_invoice_id);
create index if not exists idx_cpa_dn on public.customer_payment_allocations (delivery_note_id);

-- 9. Riwayat Pergerakan Stok (Stock Movement History)
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  kode_barang text not null,
  code_jr_care text not null default '',
  nama_barang text not null,
  ukuran text not null default '',
  movement_type text not null,
  qty_change integer not null default 0,
  reserved_change integer not null default 0,
  on_hand_after integer not null default 0,
  reserved_after integer not null default 0,
  available_after integer not null default 0,
  reference_type text not null default '',
  reference_id text,
  reference_number text not null default '',
  notes text not null default '',
  actor_id uuid references public.users(id) on delete set null,
  actor_name text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_stock_movements_item on public.stock_movements (item_id, created_at desc);
create index if not exists idx_stock_movements_created on public.stock_movements (created_at desc);

-- 10. Sync Versions modul baru + trigger otomatis
do $$
begin
  if to_regclass('public.sync_versions') is not null then
    insert into public.sync_versions (module, version)
    values
      ('customers', 1),
      ('delivery-notes', 1),
      ('sales-invoices', 1),
      ('customer-payments', 1)
    on conflict (module) do nothing;

    if to_regprocedure('public.bump_sync_modules()') is not null then
      drop trigger if exists trg_sync_customers on public.customers;
      create trigger trg_sync_customers
        after insert or update or delete on public.customers
        for each statement execute function public.bump_sync_modules('customers', 'dashboard');

      drop trigger if exists trg_sync_delivery_notes on public.delivery_notes;
      create trigger trg_sync_delivery_notes
        after insert or update or delete on public.delivery_notes
        for each statement execute function public.bump_sync_modules('delivery-notes', 'pos', 'dashboard');

      drop trigger if exists trg_sync_sales_invoices on public.sales_invoices;
      create trigger trg_sync_sales_invoices
        after insert or update or delete on public.sales_invoices
        for each statement execute function public.bump_sync_modules('sales-invoices', 'delivery-notes', 'customer-payments', 'dashboard');

      drop trigger if exists trg_sync_customer_payments on public.customer_payments;
      create trigger trg_sync_customer_payments
        after insert or update or delete on public.customer_payments
        for each statement execute function public.bump_sync_modules('customer-payments', 'sales-invoices', 'dashboard');
    end if;
  end if;
end $$;
