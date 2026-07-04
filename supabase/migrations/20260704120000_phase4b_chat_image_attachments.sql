-- Phase 4B: image attachments for chat messages.
-- Creates the private chat-attachments Storage bucket, owner-scoped storage
-- policies (the first path segment must equal auth.uid()), and an RPC that
-- persists a user message together with its validated attachment rows.
-- The delete policy is created now so later retention/cleanup features need
-- no further storage migration.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-attachments',
  'chat-attachments',
  false,
  4194304,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do nothing;

create policy "chat_attachments_select_own"
on storage.objects for select to authenticated
using (
  bucket_id = 'chat-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "chat_attachments_insert_own"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'chat-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "chat_attachments_delete_own"
on storage.objects for delete to authenticated
using (
  bucket_id = 'chat-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Same behavior as create_user_message_turn plus up to 4 validated image
-- attachment rows. Each attachment entry is a jsonb object:
-- { "storagePath": text, "mimeType": text, "byteSize": int,
--   "width": int|null, "height": int|null, "originalName": text|null }
create or replace function public.create_user_message_turn_with_attachments(
  p_chat_id uuid,
  p_content_raw text,
  p_attachments jsonb
)
returns table (
  turn_id uuid,
  user_message_id uuid,
  turn_index bigint
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_turn_id uuid;
  v_user_message_id uuid;
  v_turn_index bigint;
  v_attachment jsonb;
  v_storage_path text;
  v_mime_type text;
  v_byte_size bigint;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  if p_content_raw is null or length(btrim(p_content_raw)) = 0 then
    raise exception using errcode = '22023', message = 'message_blank';
  end if;

  if char_length(p_content_raw) > 20000 then
    raise exception using errcode = '22001', message = 'message_too_long';
  end if;

  if p_attachments is null
    or jsonb_typeof(p_attachments) <> 'array'
    or jsonb_array_length(p_attachments) < 1
    or jsonb_array_length(p_attachments) > 4
  then
    raise exception using errcode = '22023', message = 'attachments_invalid';
  end if;

  for v_attachment in select * from jsonb_array_elements(p_attachments)
  loop
    v_storage_path := v_attachment ->> 'storagePath';
    v_mime_type := v_attachment ->> 'mimeType';
    v_byte_size := (v_attachment ->> 'byteSize')::bigint;

    if v_storage_path is null
      or v_storage_path !~ ('^' || v_user_id::text || '/')
      or v_storage_path ~ '\.\.'
      or v_mime_type is null
      or v_mime_type not in ('image/webp', 'image/jpeg', 'image/png')
      or v_byte_size is null
      or v_byte_size <= 0
      or v_byte_size > 4194304
    then
      raise exception using errcode = '22023', message = 'attachments_invalid';
    end if;
  end loop;

  perform 1
  from public.chats
  where id = p_chat_id
    and user_id = v_user_id
    and deleted_at is null
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'chat_not_available';
  end if;

  select coalesce(max(mt.turn_index), -1) + 1
  into v_turn_index
  from public.message_turns mt
  where mt.chat_id = p_chat_id
    and mt.user_id = v_user_id;

  insert into public.message_turns (
    chat_id,
    user_id,
    turn_index
  )
  values (
    p_chat_id,
    v_user_id,
    v_turn_index
  )
  returning id into v_turn_id;

  insert into public.user_messages (
    turn_id,
    chat_id,
    user_id,
    content_raw
  )
  values (
    v_turn_id,
    p_chat_id,
    v_user_id,
    p_content_raw
  )
  returning id into v_user_message_id;

  insert into public.attachments (
    chat_id,
    user_id,
    turn_id,
    user_message_id,
    kind,
    storage_bucket,
    storage_path,
    mime_type,
    byte_size,
    metadata
  )
  select
    p_chat_id,
    v_user_id,
    v_turn_id,
    v_user_message_id,
    'image',
    'chat-attachments',
    entry ->> 'storagePath',
    entry ->> 'mimeType',
    (entry ->> 'byteSize')::bigint,
    jsonb_strip_nulls(
      jsonb_build_object(
        'width', (entry ->> 'width')::int,
        'height', (entry ->> 'height')::int,
        'originalName', left(entry ->> 'originalName', 200)
      )
    )
  from jsonb_array_elements(p_attachments) as entry;

  update public.chats
  set updated_at = now()
  where id = p_chat_id
    and user_id = v_user_id
    and deleted_at is null;

  return query
  select v_turn_id, v_user_message_id, v_turn_index;
end;
$$;

revoke all on function public.create_user_message_turn_with_attachments(
  uuid, text, jsonb
) from public;
revoke all on function public.create_user_message_turn_with_attachments(
  uuid, text, jsonb
) from anon;
grant execute on function public.create_user_message_turn_with_attachments(
  uuid, text, jsonb
) to authenticated;
