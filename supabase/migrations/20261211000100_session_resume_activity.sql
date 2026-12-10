begin;

alter table public.training_sessions add column last_resumed_at timestamptz;
grant update (last_resumed_at) on public.training_sessions to wyp_rpc;

create function public.record_session_resume(p_session_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := private.require_verified_user();
begin
  update public.training_sessions
  set last_resumed_at = greatest(last_resumed_at, statement_timestamp())
  where id = p_session_id and user_id = actor and phase in ('setup', 'review');
  return found;
end $$;

grant create on schema public to wyp_rpc;
alter function public.record_session_resume(uuid) owner to wyp_rpc;
revoke create on schema public from wyp_rpc;
revoke all on function public.record_session_resume(uuid) from public, anon;
grant execute on function public.record_session_resume(uuid) to authenticated;

create or replace function public.get_active_training_session() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := private.require_verified_user();
  session_id uuid;
begin
  select id into session_id
  from public.training_sessions
  where user_id = actor and phase in ('setup', 'review')
  order by greatest(updated_at, last_resumed_at) desc, created_at desc, id desc
  limit 1;
  if not found then return null; end if;
  return private.session_summary(session_id);
end $$;

commit;
