create table if not exists public.newsletter_subscribers (
  email text primary key
    check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  subscribed_at timestamptz not null default now()
);

alter table public.newsletter_subscribers enable row level security;

revoke all on public.newsletter_subscribers from anon, authenticated;
grant all on public.newsletter_subscribers to service_role;
