-- MT Nexus: devices per user (max 2; a third device needs the admin's approval for 15 days). Run once in a NEW query, after devices.sql.
create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null,
  label text,
  ip text,
  status text not null default 'allowed' check (status in ('allowed','pending','blocked','expired')),
  grant_until timestamptz,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (user_id, device_id)
);
alter table public.user_devices enable row level security;
revoke all on public.user_devices from anon, authenticated;
grant select, insert, update, delete on public.user_devices to service_role;
