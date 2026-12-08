begin;
create schema avelune;
revoke all on schema avelune from public;
create extension if not exists btree_gist;
set local search_path = avelune, extensions, public;

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('template','demo','private')),
  owner_id uuid unique,
  check ((kind = 'private') = (owner_id is not null))
);
create unique index one_template on workspaces(kind) where kind = 'template';

create table sessions (
  token_hash text primary key,
  workspace_id uuid not null unique references workspaces on delete cascade,
  expires_at timestamptz not null
);
create index session_expiry on sessions(expires_at);

create table services (
  workspace_id uuid not null references workspaces on delete cascade,
  id uuid not null default gen_random_uuid(),
  slug text not null,
  name text not null,
  description text not null default '',
  price integer not null check (price > 0),
  duration integer not null check (duration between 1 and 1440),
  active boolean not null default true,
  priority integer not null default 100,
  primary key (workspace_id, id),
  unique (workspace_id, slug)
);

-- Minutes measured from local midnight. 1440 denotes the next midnight.
create table weekly_intervals (
  workspace_id uuid not null references workspaces on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_min smallint not null check (start_min between 0 and 1439),
  end_min smallint not null check (end_min > start_min and end_min <= 1440),
  primary key (workspace_id, weekday, start_min)
);
create table date_exceptions (
  workspace_id uuid not null references workspaces on delete cascade,
  date date not null,
  primary key (workspace_id, date)
);
create table exception_intervals (
  workspace_id uuid not null,
  date date not null,
  start_min smallint not null check (start_min between 0 and 1439),
  end_min smallint not null check (end_min > start_min and end_min <= 1440),
  primary key (workspace_id, date, start_min),
  foreign key (workspace_id, date) references date_exceptions on delete cascade
);

create table occupancy (
  workspace_id uuid not null references workspaces on delete cascade,
  id uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('booking', 'block')),
  status text not null default 'active' check (status in ('active', 'cancelled')),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  service_id uuid,
  service_name text,
  price integer,
  duration integer,
  client_name text,
  phone text,
  email text,
  note text,
  reference text,
  check (kind <> 'booking' or (
    service_id is not null and service_name is not null and price > 0 and duration > 0
    and client_name is not null and phone is not null and reference is not null
  )),
  primary key (workspace_id, id),
  unique (workspace_id, reference),
  foreign key (workspace_id, service_id) references services on delete no action,
  exclude using gist (workspace_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
    where (status = 'active')
);
create index occupancy_date on occupancy(workspace_id, starts_at);

create table request_keys (
  workspace_id uuid not null references workspaces on delete cascade,
  key uuid not null,
  fingerprint text not null,
  result jsonb not null,
  primary key (workspace_id, key)
);
create table rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);
create index rate_expiry on rate_limits(window_start);

create table email_outcomes (
  workspace_id uuid not null,
  booking_id uuid not null,
  audience text not null check (audience in ('owner', 'client')),
  status text not null check (status in ('simulated','unconfigured','pending','sent','failed','uncertain')),
  subject text not null,
  body text not null,
  recipient text,
  sender text,
  first_attempt_at timestamptz,
  updated_at timestamptz not null default now(),
  provider_id text,
  primary key (workspace_id, booking_id, audience),
  foreign key (workspace_id, booking_id) references occupancy on delete cascade
);

-- No Data API roles or RPC entry points. The Next.js backend connects via Postgres.
revoke all on all tables in schema avelune from public;
do $$
declare item record;
begin
  for item in select tablename from pg_tables where schemaname = 'avelune' loop
    execute format('alter table avelune.%I enable row level security', item.tablename);
  end loop;
end $$;
commit;
