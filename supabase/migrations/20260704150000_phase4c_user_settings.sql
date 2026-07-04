-- Phase 4C: per-account settings storage.
-- One row per user with a versioned jsonb payload. The payload carries the
-- response-generation settings (per snapshot) and, later, retention options.
-- Writes go through the save_user_settings RPC to stay consistent with the
-- existing security-invoker RPC write style.

create table public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  schema_version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger user_settings_set_updated_at
before update on public.user_settings
for each row execute function public.set_updated_at();

grant select, insert, update on table public.user_settings to authenticated;

alter table public.user_settings enable row level security;

create policy user_settings_select_own on public.user_settings
for select using (user_id = auth.uid());

create policy user_settings_insert_own on public.user_settings
for insert with check (user_id = auth.uid());

create policy user_settings_update_own on public.user_settings
for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.save_user_settings(
  p_payload jsonb,
  p_schema_version int
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception using errcode = '22023', message = 'settings_payload_invalid';
  end if;

  if p_schema_version is null or p_schema_version < 1 then
    raise exception using errcode = '22023', message = 'settings_payload_invalid';
  end if;

  -- Guard against unbounded payload growth.
  if pg_column_size(p_payload) > 131072 then
    raise exception using errcode = '22023', message = 'settings_payload_too_large';
  end if;

  insert into public.user_settings (user_id, payload, schema_version)
  values (v_user_id, p_payload, p_schema_version)
  on conflict (user_id)
  do update set
    payload = excluded.payload,
    schema_version = excluded.schema_version;
end;
$$;

revoke all on function public.save_user_settings(jsonb, int) from public;
revoke all on function public.save_user_settings(jsonb, int) from anon;
grant execute on function public.save_user_settings(jsonb, int) to authenticated;
