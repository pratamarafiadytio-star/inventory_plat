-- Stokruang — Izinkan stok negatif (minus) saat pembatalan / penghapusan retur barang
-- Jalankan di Supabase SQL Editor bila ingin angka stok minus tersimpan langsung di tabel public.items.

alter table public.items
  drop constraint if exists items_stok_check;
