create table if not exists public.sso_nonces (
  jti text primary key,
  source_origin text not null,
  target_origin text not null,
  expires_at timestamptz not null,
  used_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists sso_nonces_expiry_idx on public.sso_nonces(expires_at);
delete from public.sso_nonces where expires_at < now() - interval '1 day';
