-- Tables used by the live MCP proxy (idealo_oauth, plus cache/log if present).
-- Tokens must never be inserted from this repo; they live only in the private Lovable DB.

create table if not exists public.idealo_oauth (id int primary key, access_token text, refresh_token text, client_id text, expires_at timestamptz, updated_at timestamptz default now());
create table if not exists public.idealo_cache (key text primary key, payload jsonb, fetched_at timestamptz default now());
create table if not exists public.idealo_call_log (id bigserial primary key, tool text, created_at timestamptz default now());
alter table public.idealo_oauth enable row level security;
alter table public.idealo_cache enable row level security;
alter table public.idealo_call_log enable row level security;
-- no policies: only the edge function (service role) can read/write these tables
