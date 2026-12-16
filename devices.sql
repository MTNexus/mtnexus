-- MT Nexus: list and revoke the sign-in sessions (devices) of each user (run once in a NEW query)
-- Only the server (service role) can call these. Users and the app cannot.
create or replace function admin_list_sessions(p_user_id uuid)
returns table(id uuid, user_agent text, ip text, created_at timestamptz, updated_at timestamptz)
language sql security definer set search_path = public, auth as $$
  select s.id, s.user_agent, s.ip::text, s.created_at, s.updated_at
  from auth.sessions s
  where s.user_id = p_user_id
  order by s.updated_at desc nulls last
$$;

create or replace function admin_revoke_session(p_session_id uuid) returns boolean
language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.refresh_tokens where session_id = p_session_id;
  delete from auth.sessions where id = p_session_id;
  return true;
end $$;

create or replace function admin_revoke_all_sessions(p_user_id uuid) returns integer
language plpgsql security definer set search_path = public, auth as $$
declare n integer;
begin
  delete from auth.refresh_tokens where user_id = p_user_id::text;
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function admin_list_sessions(uuid) from public, anon, authenticated;
revoke all on function admin_revoke_session(uuid) from public, anon, authenticated;
revoke all on function admin_revoke_all_sessions(uuid) from public, anon, authenticated;
grant execute on function admin_list_sessions(uuid) to service_role;
grant execute on function admin_revoke_session(uuid) to service_role;
grant execute on function admin_revoke_all_sessions(uuid) to service_role;
