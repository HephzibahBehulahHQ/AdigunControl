-- NEW PRODUCT PROTOTYPE ONLY. Not applied to the provider.
-- Installer must verify this exact namespace is absent before a transaction.
-- Product membership and completed sign-ins are written by the account service.
create schema adigunoscilloscope_private;
revoke all on schema adigunoscilloscope_private from public, anon, authenticated;

create table adigunoscilloscope_private.product_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  login_email text not null unique check (login_email = lower(login_email)),
  password_hash text not null,
  email_verified_at timestamptz not null default now()
);

create table adigunoscilloscope_private.verified_sessions (
  session_id uuid primary key references auth.sessions (id) on delete cascade,
  user_id uuid not null references adigunoscilloscope_private.product_accounts (user_id) on delete cascade,
  verified_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (expires_at > verified_at)
);
create index adigunoscilloscope_verified_sessions_user_id on adigunoscilloscope_private.verified_sessions (user_id);

alter table adigunoscilloscope_private.product_accounts enable row level security;
alter table adigunoscilloscope_private.verified_sessions enable row level security;
revoke all on adigunoscilloscope_private.product_accounts, adigunoscilloscope_private.verified_sessions from public, anon, authenticated;

create function adigunoscilloscope_private.has_verified_session()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select
    (select auth.uid()) is not null
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
    and exists (
      select 1
      from adigunoscilloscope_private.verified_sessions as verified
      where verified.user_id = (select auth.uid())
        and verified.session_id::text = (select auth.jwt()->>'session_id')
        and verified.expires_at > statement_timestamp()
    );
$$;

create function public.adigunoscilloscope_has_verified_product_session()
returns boolean
language sql stable security invoker
set search_path = ''
as $$
  select adigunoscilloscope_private.has_verified_session();
$$;

revoke execute on function adigunoscilloscope_private.has_verified_session() from public, anon, authenticated;
revoke execute on function public.adigunoscilloscope_has_verified_product_session() from public, anon, authenticated;
grant usage on schema adigunoscilloscope_private to authenticated;
grant execute on function adigunoscilloscope_private.has_verified_session() to authenticated;
grant execute on function public.adigunoscilloscope_has_verified_product_session() to authenticated;


create table adigunoscilloscope_private.account_worker_key (
  singleton boolean primary key default true check (singleton),
  proof_hash bytea not null
);
alter table adigunoscilloscope_private.account_worker_key enable row level security;
revoke all on adigunoscilloscope_private.account_worker_key from public, anon, authenticated;

create function adigunoscilloscope_private.worker_is_authorized(worker_proof text)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select length(worker_proof) = 72 and exists (
    select 1 from adigunoscilloscope_private.account_worker_key
    where proof_hash = pg_catalog.sha256(pg_catalog.convert_to(worker_proof, 'UTF8'))
  );
$$;

create function adigunoscilloscope_private.is_recent_email_otp(email_address text)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select auth.uid() is not null
    and auth.jwt()->>'is_anonymous' is distinct from 'true'
    and email_address = pg_catalog.lower(auth.jwt()->>'email')
    and exists (
      select 1 from pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end
      ) as factor
      where factor->>'method' = 'otp'
        and case when pg_catalog.jsonb_typeof(factor->'timestamp') = 'number'
          then (factor->>'timestamp')::numeric between
            extract(epoch from statement_timestamp()) - 600 and extract(epoch from statement_timestamp()) + 30
          else false end
    );
$$;

create function adigunoscilloscope_private.check_product_password(worker_proof text, email_address text, password_proof text)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  stored_hash text;
  candidate_hash text;
begin
  if adigunoscilloscope_private.worker_is_authorized(worker_proof) is not true
    or email_address is null or length(email_address) > 254
    or password_proof is null or password_proof !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  select password_hash into stored_hash
  from adigunoscilloscope_private.product_accounts where login_email = email_address;
  candidate_hash := extensions.crypt(password_proof, coalesce(stored_hash, extensions.gen_salt('bf', 12)));
  return stored_hash is not null and candidate_hash = stored_hash;
end;
$$;

create function adigunoscilloscope_private.activate_product_account(worker_proof text, email_address text, password_proof text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  if adigunoscilloscope_private.worker_is_authorized(worker_proof) is not true
     or adigunoscilloscope_private.is_recent_email_otp(email_address) is not true
     or length(email_address) > 254
     or password_proof is null or password_proof !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  insert into adigunoscilloscope_private.product_accounts (user_id, login_email, password_hash)
  values (auth.uid(), email_address, extensions.crypt(password_proof, extensions.gen_salt('bf', 12)))
  on conflict do nothing;
  return found;
end;
$$;

create function adigunoscilloscope_private.verify_product_session(worker_proof text, email_address text, password_proof text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  if adigunoscilloscope_private.is_recent_email_otp(email_address) is not true
     or adigunoscilloscope_private.check_product_password(worker_proof, email_address, password_proof) is not true
     or not exists (
       select 1 from adigunoscilloscope_private.product_accounts where user_id = auth.uid() and login_email = email_address
     ) then
    return false;
  end if;

  insert into adigunoscilloscope_private.verified_sessions (session_id, user_id, expires_at)
  select provider.id, provider.user_id, statement_timestamp() + interval '12 hours'
  from auth.sessions as provider
  where provider.id::text = auth.jwt()->>'session_id' and provider.user_id = auth.uid()
  on conflict (session_id) do nothing;
  return found;
end;
$$;

create function public.adigunoscilloscope_check_product_password(worker_proof text, email_address text, password_proof text)
returns boolean language sql stable security invoker set search_path = ''
as $$ select adigunoscilloscope_private.check_product_password(worker_proof, email_address, password_proof); $$;

create function public.adigunoscilloscope_activate_product_account(worker_proof text, email_address text, password_proof text)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select adigunoscilloscope_private.activate_product_account(worker_proof, email_address, password_proof); $$;

create function public.adigunoscilloscope_verify_product_session(worker_proof text, email_address text, password_proof text)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select adigunoscilloscope_private.verify_product_session(worker_proof, email_address, password_proof); $$;

revoke execute on function adigunoscilloscope_private.worker_is_authorized(text), adigunoscilloscope_private.is_recent_email_otp(text)
  from public, anon, authenticated;
revoke execute on function adigunoscilloscope_private.check_product_password(text,text,text),
  adigunoscilloscope_private.activate_product_account(text,text,text),
  adigunoscilloscope_private.verify_product_session(text,text,text),
  public.adigunoscilloscope_check_product_password(text,text,text),
  public.adigunoscilloscope_activate_product_account(text,text,text),
  public.adigunoscilloscope_verify_product_session(text,text,text)
  from public, anon, authenticated;

grant usage on schema adigunoscilloscope_private to anon;
grant execute on function adigunoscilloscope_private.check_product_password(text,text,text),
  public.adigunoscilloscope_check_product_password(text,text,text) to anon;
grant execute on function adigunoscilloscope_private.activate_product_account(text,text,text),
  adigunoscilloscope_private.verify_product_session(text,text,text),
  public.adigunoscilloscope_activate_product_account(text,text,text),
  public.adigunoscilloscope_verify_product_session(text,text,text) to authenticated;


create function adigunoscilloscope_private.reset_product_password(worker_proof text, email_address text, password_proof text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
declare
  subject_id uuid := auth.uid();
begin
  if adigunoscilloscope_private.worker_is_authorized(worker_proof) is not true
     or adigunoscilloscope_private.is_recent_email_otp(email_address) is not true
     or length(email_address) > 254
     or password_proof is null or password_proof !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  update adigunoscilloscope_private.product_accounts
  set password_hash = extensions.crypt(password_proof, extensions.gen_salt('bf', 12))
  where user_id = subject_id and login_email = email_address;
  if not found then return false; end if;

  delete from adigunoscilloscope_private.verified_sessions where user_id = subject_id;
  return true;
end;
$$;

create or replace function adigunoscilloscope_private.verify_product_session(worker_proof text, email_address text, password_proof text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  if adigunoscilloscope_private.worker_is_authorized(worker_proof) is not true
     or adigunoscilloscope_private.is_recent_email_otp(email_address) is not true then
    return false;
  end if;

  -- Serialize new sign-ins with password recovery for this product account.
  perform 1 from adigunoscilloscope_private.product_accounts
  where user_id = auth.uid() and login_email = email_address for update;
  if not found or adigunoscilloscope_private.check_product_password(worker_proof, email_address, password_proof) is not true then
    return false;
  end if;

  insert into adigunoscilloscope_private.verified_sessions (session_id, user_id, expires_at)
  select provider.id, provider.user_id, statement_timestamp() + interval '12 hours'
  from auth.sessions as provider
  where provider.id::text = auth.jwt()->>'session_id' and provider.user_id = auth.uid()
  on conflict (session_id) do nothing;
  return found;
end;
$$;

create function public.adigunoscilloscope_reset_product_password(worker_proof text, email_address text, password_proof text)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select adigunoscilloscope_private.reset_product_password(worker_proof, email_address, password_proof); $$;

revoke execute on function adigunoscilloscope_private.reset_product_password(text,text,text),
  public.adigunoscilloscope_reset_product_password(text,text,text) from public, anon, authenticated;
grant execute on function adigunoscilloscope_private.reset_product_password(text,text,text),
  public.adigunoscilloscope_reset_product_password(text,text,text) to authenticated;

-- Anonymous installation identifiers are HMACed in the Edge Function first.
-- No email, IP address, browser fingerprint or raw installation UUID is stored here.
create table adigunoscilloscope_private.guest_trials (
  installation_key text primary key check (installation_key ~ '^[0-9a-f]{64}$'),
  started_ms bigint not null check (started_ms > 0),
  expires_ms bigint generated always as (started_ms + 240000) stored
);
create table adigunoscilloscope_private.account_rate_buckets (
  bucket_name text not null,
  minute_number bigint not null,
  hits integer not null check (hits > 0),
  primary key (bucket_name, minute_number)
);
alter table adigunoscilloscope_private.guest_trials enable row level security;
alter table adigunoscilloscope_private.account_rate_buckets enable row level security;
revoke all on adigunoscilloscope_private.guest_trials, adigunoscilloscope_private.account_rate_buckets from public, anon, authenticated;

create function adigunoscilloscope_private.guest_trial_status(worker_proof text, installation_key text, allow_start boolean)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare lease adigunoscilloscope_private.guest_trials%rowtype;
declare current_ms bigint := pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint;
begin
  if adigunoscilloscope_private.worker_is_authorized(worker_proof) is not true
     or installation_key is null or installation_key !~ '^[0-9a-f]{64}$' then return null; end if;
  if allow_start is true then
    insert into adigunoscilloscope_private.guest_trials(installation_key,started_ms)
    values(installation_key,current_ms) on conflict do nothing;
  end if;
  select trials.* into lease from adigunoscilloscope_private.guest_trials trials
    where trials.installation_key = guest_trial_status.installation_key;
  if not found then return null; end if;
  return pg_catalog.jsonb_build_object('startedAt',lease.started_ms,'expiresAt',lease.expires_ms,
    'serverNow',pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint);
end;
$$;
create function public.adigunoscilloscope_guest_trial_status(worker_proof text, installation_key text, allow_start boolean)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select adigunoscilloscope_private.guest_trial_status(worker_proof,installation_key,allow_start); $$;
revoke execute on function adigunoscilloscope_private.guest_trial_status(text,text,boolean),
  public.adigunoscilloscope_guest_trial_status(text,text,boolean) from public, anon, authenticated;
grant execute on function adigunoscilloscope_private.guest_trial_status(text,text,boolean),
  public.adigunoscilloscope_guest_trial_status(text,text,boolean) to anon;

create function adigunoscilloscope_private.account_rate_limit(worker_proof text,bucket_name text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
declare minute_number bigint := pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) / 60)::bigint;
declare count_hits integer;
declare max_hits integer;
begin
  if adigunoscilloscope_private.worker_is_authorized(worker_proof) is not true
     or bucket_name is null or bucket_name !~ '^(email:[a-f0-9]{64}|guest:edge-global|ip:edge-global)$' then return false; end if;
  max_hits := case when bucket_name like 'email:%' then 10 else 120 end;
  insert into adigunoscilloscope_private.account_rate_buckets as buckets(bucket_name,minute_number,hits)
  values(bucket_name,minute_number,1)
  on conflict on constraint account_rate_buckets_pkey do update set hits = buckets.hits + 1
  returning hits into count_hits;
  -- Bounded housekeeping of throttle metadata, never guest/account/session records.
  delete from adigunoscilloscope_private.account_rate_buckets where ctid in (
    select expired.ctid from adigunoscilloscope_private.account_rate_buckets expired
    where expired.minute_number < account_rate_limit.minute_number - 2 limit 200
  );
  return count_hits <= max_hits;
end;
$$;
create function public.adigunoscilloscope_account_rate_limit(worker_proof text,bucket_name text)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select adigunoscilloscope_private.account_rate_limit(worker_proof,bucket_name); $$;
revoke execute on function adigunoscilloscope_private.account_rate_limit(text,text),
  public.adigunoscilloscope_account_rate_limit(text,text) from public, anon, authenticated;
grant execute on function adigunoscilloscope_private.account_rate_limit(text,text),
  public.adigunoscilloscope_account_rate_limit(text,text) to anon;
