-- Safe additive migration for granular RBAC permissions (View/Create/Edit/Delete) & backend enforcement

alter table public.users_profiles
  add column if not exists permissions jsonb not null default '{}'::jsonb,
  add column if not exists can_manage_permissions boolean not null default false;

create or replace function public.is_superadmin()
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (
    select 1
    from public.users_profiles
    where owner_id = (select auth.uid())
      and role = 'Superadmin'
      and active = true
  );
$$;

create or replace function public.has_module_permission(p_module text, p_action text)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select
    (select auth.uid()) is not null
    and (
      public.is_superadmin()
      or exists (
        select 1
        from public.users_profiles u
        where u.owner_id = (select auth.uid())
          and u.active = true
          and coalesce((u.permissions -> p_module ->> p_action)::boolean, u.role = 'Admin')
      )
    );
$$;
