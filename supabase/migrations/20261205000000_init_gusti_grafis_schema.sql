-- Gusti Grafis POS & Manajemen Percetakan Schema + RLS

create table if not exists public.app_snapshots (
  owner_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.users_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  fullname text not null,
  username text not null,
  role text not null check (role in ('Admin', 'Kasir')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (owner_id, username)
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  name text not null,
  wa text,
  address text,
  note text,
  registered_date date default current_date,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  code text not null,
  name text not null,
  category text,
  unit text default 'Pcs',
  price bigint not null default 0,
  cost bigint not null default 0,
  stock numeric not null default 0,
  min_stock numeric not null default 15,
  is_service boolean not null default false,
  image_url text,
  created_at timestamptz not null default now(),
  unique (owner_id, code)
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  name text not null,
  phone text,
  address text,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  order_no text not null,
  customer_name text not null,
  customer_wa text,
  cashier_name text,
  order_date date default current_date,
  deadline text,
  subtotal bigint not null default 0,
  discount bigint not null default 0,
  total bigint not null default 0,
  paid bigint not null default 0,
  remaining bigint not null default 0,
  payment_method text,
  prod_status text default 'Cetak',
  pay_status text default 'Belum Bayar',
  status text default 'Aktif',
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (owner_id, order_no)
);

create table if not exists public.kulakan (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  date date default current_date,
  supplier_name text,
  item_name text not null,
  qty numeric not null default 1,
  total_cost bigint not null default 0,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.finance_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  local_id text,
  date date default current_date,
  type text not null,
  category text,
  amount bigint not null default 0,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_users_profiles_owner on public.users_profiles(owner_id);
create index if not exists idx_customers_owner on public.customers(owner_id);
create index if not exists idx_products_owner on public.products(owner_id);
create index if not exists idx_suppliers_owner on public.suppliers(owner_id);
create index if not exists idx_orders_owner on public.orders(owner_id);
create index if not exists idx_kulakan_owner on public.kulakan(owner_id);
create index if not exists idx_finance_entries_owner on public.finance_entries(owner_id);

alter table public.app_snapshots enable row level security;
alter table public.users_profiles enable row level security;
alter table public.customers enable row level security;
alter table public.products enable row level security;
alter table public.suppliers enable row level security;
alter table public.orders enable row level security;
alter table public.kulakan enable row level security;
alter table public.finance_entries enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'app_snapshots',
    'users_profiles',
    'customers',
    'products',
    'suppliers',
    'orders',
    'kulakan',
    'finance_entries'
  ] loop
    execute format('drop policy if exists "owner_select_%1$s" on public.%1$s', t);
    execute format('drop policy if exists "owner_insert_%1$s" on public.%1$s', t);
    execute format('drop policy if exists "owner_update_%1$s" on public.%1$s', t);
    execute format('drop policy if exists "owner_delete_%1$s" on public.%1$s', t);

    execute format(
      'create policy "owner_select_%1$s" on public.%1$s for select to authenticated using ((select auth.uid()) = owner_id)',
      t
    );
    execute format(
      'create policy "owner_insert_%1$s" on public.%1$s for insert to authenticated with check ((select auth.uid()) = owner_id)',
      t
    );
    execute format(
      'create policy "owner_update_%1$s" on public.%1$s for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id)',
      t
    );
    execute format(
      'create policy "owner_delete_%1$s" on public.%1$s for delete to authenticated using ((select auth.uid()) = owner_id)',
      t
    );
  end loop;
end $$;
