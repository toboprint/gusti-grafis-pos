-- Safe additive migration for Supplier Pricing, Purchase Payment Status, FIFO HPP, and Finance Categorization

alter table public.kulakan
  add column if not exists unit_cost bigint not null default 0,
  add column if not exists pay_status text not null default 'Lunas',
  add column if not exists pay_method text not null default 'Tunai',
  add column if not exists paid_amount bigint not null default 0,
  add column if not exists remaining_debt bigint not null default 0,
  add column if not exists status text not null default 'Aktif';

alter table public.orders
  add column if not exists total_cost bigint not null default 0,
  add column if not exists gross_profit bigint not null default 0;

alter table public.finance_entries
  add column if not exists flow text not null default 'Keluar',
  add column if not exists ref_no text,
  add column if not exists method text,
  add column if not exists affects_profit boolean not null default false;

create table if not exists public.supplier_products (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  supplier_name text not null,
  product_code text not null,
  product_name text not null,
  cost_price bigint not null default 0,
  history jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  unique (owner_id, supplier_name, product_code)
);

create index if not exists idx_supplier_products_owner on public.supplier_products(owner_id);
alter table public.supplier_products enable row level security;

drop policy if exists "owner_select_supplier_products" on public.supplier_products;
drop policy if exists "owner_insert_supplier_products" on public.supplier_products;
drop policy if exists "owner_update_supplier_products" on public.supplier_products;
drop policy if exists "owner_delete_supplier_products" on public.supplier_products;

create policy "owner_select_supplier_products" on public.supplier_products
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "owner_insert_supplier_products" on public.supplier_products
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "owner_update_supplier_products" on public.supplier_products
  for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "owner_delete_supplier_products" on public.supplier_products
  for delete to authenticated using ((select auth.uid()) = owner_id);
