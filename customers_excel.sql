-- MT Nexus: date each customer was created (run once in a NEW query)
alter table records add column if not exists created_at timestamptz not null default now();
-- Records that already exist get their last-change date as the best known creation date
update records set created_at = updated_at where created_at > updated_at;
-- A change never moves the creation date
create or replace function stamp_record() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.author_id := old.author_id;
    new.author_name := old.author_name;
    new.created_at := old.created_at;
    return new;
  end if;
  if new.author_id is null then new.author_id := auth.uid(); end if;
  select full_name into new.author_name from profiles where id = new.author_id;
  return new;
end $$;
