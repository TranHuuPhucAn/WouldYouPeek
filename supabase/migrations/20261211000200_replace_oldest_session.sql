begin;

grant delete on public.training_sessions to wyp_rpc;
create policy sessions_rpc_replace on public.training_sessions for delete to wyp_rpc
  using (user_id = (select private.current_user_id()) and phase in ('setup','review'));

-- All fresh starts (including Replay) reach this trigger after checking their
-- request receipt. Cascades remove only this run's items, answers and receipts.
create or replace function private.check_session_capacity() returns trigger
language plpgsql set search_path = '' as $$
declare
  oldest uuid;
  confirmed text := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-replace-session';
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if (select count(*) from public.training_sessions
      where user_id = new.user_id and phase in ('setup','review')) < 50 then
    return new;
  end if;
  select id into strict oldest from public.training_sessions
    where user_id = new.user_id and phase in ('setup','review')
    order by created_at, id limit 1;
  if confirmed is distinct from oldest::text then
    raise exception using errcode = 'P0001', message = 'SESSION_LIMIT_REACHED',
      detail = jsonb_build_object('activeSession', private.session_summary(oldest))::text;
  end if;
  delete from public.training_sessions where id = oldest and user_id = new.user_id;
  if not found then raise exception 'Replacement failed'; end if;
  return new;
end $$;
commit;
