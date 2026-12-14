-- MT Nexus: user permissions (run once in a NEW query, after permissions.sql)
-- Admin role: everything. Staff: permissions chosen per user.

alter table profiles add column if not exists permissions jsonb not null default '{}'::jsonb;

update profiles set permissions = '{"edit_others":false,"delete_others":false,"settings":false}'::jsonb
  where role = 'staff' and permissions = '{}'::jsonb;

-- May this person change a record? (own records always; others' records only with "edit_others")
create or replace function can_change(c text, owner uuid) returns boolean
language sql security definer stable as $$
  select exists(select 1 from profiles p where p.id = auth.uid() and (
    p.role = 'admin'
    or ( (owner = auth.uid() or coalesce((p.permissions->>'edit_others')::boolean, false))
         and ( c not in ('settings','banks','users') or coalesce((p.permissions->>'settings')::boolean, false) ) )
  ))
$$;

-- May this person delete a record? (own records always; others' records only with "delete_others")
create or replace function can_remove(c text, owner uuid) returns boolean
language sql security definer stable as $$
  select exists(select 1 from profiles p where p.id = auth.uid() and (
    p.role = 'admin'
    or ( (owner = auth.uid() or coalesce((p.permissions->>'delete_others')::boolean, false))
         and ( c not in ('settings','banks','users') or coalesce((p.permissions->>'settings')::boolean, false) ) )
  ))
$$;

drop policy if exists "member changes records" on records;
drop policy if exists "member deletes records" on records;
create policy "member changes records" on records for update
  using (can_change(collection, author_id)) with check (can_change(collection, author_id));
create policy "member deletes records" on records for delete
  using (can_remove(collection, author_id));

-- Users can read their own profile only; the admin reads all (already set up).
-- Staff must not change their own permissions: only the admin can update profiles.
