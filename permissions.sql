-- MT Nexus: who may change which records (run once in a NEW query)
-- Admin: everything. Staff: create their own records, and change or delete only records they made.

create or replace function can_modify(c text, owner uuid) returns boolean
language sql security definer stable as $$
  select exists(select 1 from profiles p where p.id = auth.uid()
    and (p.role = 'admin' or (owner = auth.uid() and c not in ('settings','banks','users'))))
$$;

drop policy if exists "member changes records" on records;
drop policy if exists "member deletes records" on records;
create policy "member changes records" on records for update
  using (can_modify(collection, author_id)) with check (can_modify(collection, author_id));
create policy "member deletes records" on records for delete
  using (can_modify(collection, author_id));

-- A change keeps the original author, so editing someone else's document never changes who made it.
create or replace function stamp_record() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.author_id := old.author_id;
    new.author_name := old.author_name;
    return new;
  end if;
  if new.author_id is null then new.author_id := auth.uid(); end if;
  select full_name into new.author_name from profiles where id = new.author_id;
  return new;
end $$;
