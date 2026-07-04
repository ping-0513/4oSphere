-- Phase 4A: two-phase assistant response persistence for streaming.
-- start_assistant_response inserts a status='streaming' variant and points the
-- turn's active variant at it before any tokens arrive. finalize_assistant_response
-- transitions that row to completed/cancelled/failed once the stream ends.
-- Unlike save_regenerated_assistant_response, start does not require the current
-- active variant to be completed, so regeneration is possible after a cancelled
-- or failed attempt. The one-shot save_* RPCs are kept in the database but are
-- no longer called by the app.

create or replace function public.start_assistant_response(
  p_turn_id uuid,
  p_api_model_id text,
  p_selected_model_snapshot text,
  p_settings_snapshot jsonb
)
returns table (
  assistant_response_variant_id uuid,
  variant_index int
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_chat_id uuid;
  v_turn_index bigint;
  v_variant_id uuid;
  v_variant_index int;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  if not (
    (p_selected_model_snapshot = '4o-0513' and p_api_model_id = 'gpt-4o-2024-05-13')
    or (p_selected_model_snapshot = '4o-0806' and p_api_model_id = 'gpt-4o-2024-08-06')
    or (p_selected_model_snapshot = '4o-1120' and p_api_model_id = 'gpt-4o-2024-11-20')
  ) then
    raise exception using errcode = '22023', message = 'unsupported_model_snapshot';
  end if;

  select c.id
  into v_chat_id
  from public.chats c
  join public.message_turns mt
    on mt.chat_id = c.id
    and mt.user_id = c.user_id
  where mt.id = p_turn_id
    and mt.user_id = v_user_id
    and mt.deleted_at is null
    and c.user_id = v_user_id
    and c.deleted_at is null
  for update of c;

  if not found then
    raise exception using errcode = 'P0002', message = 'turn_not_available';
  end if;

  select mt.turn_index
  into v_turn_index
  from public.message_turns mt
  where mt.id = p_turn_id
    and mt.chat_id = v_chat_id
    and mt.user_id = v_user_id
    and mt.deleted_at is null
  for update;

  if not found
    or v_turn_index <> (
      select max(latest_mt.turn_index)
      from public.message_turns latest_mt
      where latest_mt.chat_id = v_chat_id
        and latest_mt.user_id = v_user_id
        and latest_mt.deleted_at is null
    )
  then
    raise exception using errcode = 'P0002', message = 'turn_not_available';
  end if;

  if not exists (
    select 1
    from public.user_messages um
    where um.turn_id = p_turn_id
      and um.chat_id = v_chat_id
      and um.user_id = v_user_id
      and um.deleted_at is null
  ) then
    raise exception using errcode = 'P0002', message = 'turn_not_available';
  end if;

  -- A server crash can leave a variant stuck in 'streaming'. Rows older than
  -- 3 minutes are treated as abandoned and closed as failed so a new
  -- generation can start.
  update public.assistant_response_variants arv
  set status = 'failed',
      completed_at = now()
  where arv.turn_id = p_turn_id
    and arv.user_id = v_user_id
    and arv.status = 'streaming'
    and arv.created_at < now() - interval '3 minutes';

  if exists (
    select 1
    from public.assistant_response_variants arv
    where arv.turn_id = p_turn_id
      and arv.user_id = v_user_id
      and arv.status = 'streaming'
      and arv.deleted_at is null
  ) then
    raise exception using errcode = '55006', message = 'generation_in_progress';
  end if;

  select coalesce(max(arv.variant_index), -1) + 1
  into v_variant_index
  from public.assistant_response_variants arv
  where arv.turn_id = p_turn_id;

  insert into public.assistant_response_variants (
    turn_id,
    chat_id,
    user_id,
    variant_index,
    content_raw,
    status,
    api_model_id,
    selected_model_snapshot,
    settings_snapshot,
    input_tokens,
    output_tokens,
    estimated_cost,
    latency_ms,
    completed_at
  )
  values (
    p_turn_id,
    v_chat_id,
    v_user_id,
    v_variant_index,
    '',
    'streaming',
    p_api_model_id,
    p_selected_model_snapshot,
    coalesce(p_settings_snapshot, '{}'::jsonb),
    null,
    null,
    null,
    null,
    null
  )
  returning id into v_variant_id;

  insert into public.turn_active_variants (
    turn_id,
    chat_id,
    user_id,
    assistant_response_variant_id
  )
  values (p_turn_id, v_chat_id, v_user_id, v_variant_id)
  on conflict (turn_id)
  do update set assistant_response_variant_id = excluded.assistant_response_variant_id
  where turn_active_variants.chat_id = v_chat_id
    and turn_active_variants.user_id = v_user_id;

  return query
  select v_variant_id, v_variant_index;
end;
$$;

create or replace function public.finalize_assistant_response(
  p_assistant_response_variant_id uuid,
  p_content_raw text,
  p_status text,
  p_input_tokens int,
  p_output_tokens int,
  p_latency_ms int
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_chat_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  if p_status not in ('completed', 'cancelled', 'failed') then
    raise exception using errcode = '22023', message = 'unsupported_final_status';
  end if;

  if p_status = 'completed'
    and (p_content_raw is null or length(btrim(p_content_raw)) = 0)
  then
    raise exception using errcode = '22023', message = 'assistant_content_blank';
  end if;

  update public.assistant_response_variants arv
  set content_raw = coalesce(p_content_raw, ''),
      status = p_status,
      input_tokens = p_input_tokens,
      output_tokens = p_output_tokens,
      latency_ms = p_latency_ms,
      completed_at = now()
  where arv.id = p_assistant_response_variant_id
    and arv.user_id = v_user_id
    and arv.status = 'streaming'
    and arv.deleted_at is null
  returning arv.chat_id into v_chat_id;

  if not found then
    raise exception using errcode = 'P0002', message = 'variant_not_streaming';
  end if;

  return v_chat_id;
end;
$$;

-- Cancelled (user-stopped) variants are now visible in the UI and can be
-- selected as the active variant, so the switch RPC accepts them too.
create or replace function public.set_active_assistant_response_variant(
  p_turn_id uuid,
  p_assistant_response_variant_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_chat_id uuid;
  v_turn_index bigint;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  select c.id
  into v_chat_id
  from public.chats c
  join public.message_turns mt
    on mt.chat_id = c.id
    and mt.user_id = c.user_id
  where mt.id = p_turn_id
    and mt.user_id = v_user_id
    and mt.deleted_at is null
    and c.user_id = v_user_id
    and c.deleted_at is null
  for update of c;

  if not found then
    raise exception using errcode = 'P0002', message = 'turn_not_available';
  end if;

  select mt.turn_index
  into v_turn_index
  from public.message_turns mt
  where mt.id = p_turn_id
    and mt.chat_id = v_chat_id
    and mt.user_id = v_user_id
    and mt.deleted_at is null
  for update;

  if not found
    or v_turn_index <> (
      select max(latest_mt.turn_index)
      from public.message_turns latest_mt
      where latest_mt.chat_id = v_chat_id
        and latest_mt.user_id = v_user_id
        and latest_mt.deleted_at is null
    )
  then
    raise exception using errcode = 'P0002', message = 'turn_not_available';
  end if;

  if not exists (
    select 1
    from public.user_messages um
    where um.turn_id = p_turn_id
      and um.chat_id = v_chat_id
      and um.user_id = v_user_id
      and um.deleted_at is null
  ) or not exists (
    select 1
    from public.assistant_response_variants arv
    where arv.id = p_assistant_response_variant_id
      and arv.turn_id = p_turn_id
      and arv.chat_id = v_chat_id
      and arv.user_id = v_user_id
      and arv.status in ('completed', 'cancelled')
      and arv.deleted_at is null
  ) then
    raise exception using errcode = 'P0002', message = 'turn_not_available';
  end if;

  update public.turn_active_variants
  set assistant_response_variant_id = p_assistant_response_variant_id
  where turn_id = p_turn_id
    and chat_id = v_chat_id
    and user_id = v_user_id;

  if not found then
    raise exception using errcode = 'P0002', message = 'turn_not_available';
  end if;

  return v_chat_id;
end;
$$;

revoke all on function public.start_assistant_response(
  uuid, text, text, jsonb
) from public;
revoke all on function public.start_assistant_response(
  uuid, text, text, jsonb
) from anon;
grant execute on function public.start_assistant_response(
  uuid, text, text, jsonb
) to authenticated;

revoke all on function public.finalize_assistant_response(
  uuid, text, text, int, int, int
) from public;
revoke all on function public.finalize_assistant_response(
  uuid, text, text, int, int, int
) from anon;
grant execute on function public.finalize_assistant_response(
  uuid, text, text, int, int, int
) to authenticated;
