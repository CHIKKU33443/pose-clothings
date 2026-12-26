create extension if not exists pgcrypto;

create table if not exists public.storefront_content (
  key text primary key check (key = 'homepage'),
  value jsonb not null check (jsonb_typeof(value) = 'object'),
  updated_at timestamptz not null default now()
);

insert into public.storefront_content (key, value)
values (
  'homepage',
  '{
    "hero_slides": [
      {"desktop_image":"assets/hero-1-desktop.jpg","mobile_image":"assets/hero-1-mobile-optimized.jpg","link_target":"all-products","cta_label":"SHOP NOW"},
      {"desktop_image":"assets/hero-2-desktop.jpg","mobile_image":"assets/hero-2-mobile.jpg","link_target":"new-collection","cta_label":"SHOP NOW"},
      {"desktop_image":"assets/hero-3-desktop.jpg","mobile_image":"assets/hero-3-mobile.jpg","link_target":"all-products","cta_label":"SHOP NOW"},
      {"desktop_image":"assets/hero-4-desktop.jpg","mobile_image":"assets/hero-4-mobile.jpg","link_target":"all-products","cta_label":"SHOP NOW"}
    ],
    "footer_images": [
      {"image_url":"assets/about-pose-1.jpg","alt_text":"Pose Clothing brand photo 1"},
      {"image_url":"assets/about-pose-2.jpg","alt_text":"Pose Clothing brand photo 2"},
      {"image_url":"assets/about-pose-3.jpg","alt_text":"Pose Clothing brand photo 3"},
      {"image_url":"assets/about-pose-4.jpg","alt_text":"Pose Clothing brand photo 4"},
      {"image_url":"assets/about-pose-5.jpg","alt_text":"Pose Clothing brand photo 5"}
    ]
  }'::jsonb
)
on conflict (key) do nothing;

alter table public.storefront_content enable row level security;
revoke all on public.storefront_content from anon, authenticated;
grant all on public.storefront_content to service_role;

alter table public.newsletter_subscribers
  add column if not exists is_active boolean not null default true,
  add column if not exists unsubscribed_at timestamptz;

create table if not exists public.newsletter_campaigns (
  id uuid primary key default gen_random_uuid(),
  campaign_name text not null check (char_length(campaign_name) between 1 and 120),
  subject text not null check (char_length(subject) between 1 and 180),
  preview_text text not null default '',
  heading text not null check (char_length(heading) between 1 and 120),
  body_text text not null check (char_length(body_text) between 1 and 5000),
  cta_label text not null default '',
  cta_url text,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  recipient_count integer not null default 0 check (recipient_count >= 0),
  brevo_campaign_id bigint,
  error_message text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.newsletter_campaigns enable row level security;
revoke all on public.newsletter_campaigns from anon, authenticated;
grant all on public.newsletter_campaigns to service_role;

create index if not exists newsletter_campaigns_created_at_idx
  on public.newsletter_campaigns (created_at desc);
