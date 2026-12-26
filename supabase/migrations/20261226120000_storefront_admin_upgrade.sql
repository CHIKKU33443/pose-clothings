create extension if not exists pgcrypto;

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  image_url text not null default '',
  sort_order integer not null default 0 check (sort_order >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products
  add column if not exists slug text,
  add column if not exists category_id uuid references public.categories(id) on delete set null,
  add column if not exists wash_care text not null default '',
  add column if not exists shipping_info text not null default '',
  add column if not exists is_featured boolean not null default false,
  add column if not exists sort_order integer not null default 0;

insert into public.categories (name, slug, sort_order)
select category_name,
       lower(trim(both '-' from regexp_replace(regexp_replace(category_name, '[^A-Za-z0-9]+', '-', 'g'), '-+', '-', 'g'))),
       row_number() over (order by category_name) - 1
from (select distinct btrim(category) as category_name from public.products where btrim(category) <> '') existing
where lower(trim(both '-' from regexp_replace(regexp_replace(category_name, '[^A-Za-z0-9]+', '-', 'g'), '-+', '-', 'g'))) <> ''
on conflict (slug) do nothing;

update public.products product
set category_id = category_row.id
from public.categories category_row
where product.category_id is null
  and lower(btrim(product.category)) = lower(category_row.name);

update public.products
set slug = coalesce(
  nullif(lower(trim(both '-' from regexp_replace(regexp_replace(name, '[^A-Za-z0-9]+', '-', 'g'), '-+', '-', 'g'))), ''),
  'product'
) || '-' || substr(replace(id::text, '-', ''), 1, 8)
where slug is null or btrim(slug) = '';

create unique index if not exists products_slug_unique on public.products (slug);
create index if not exists products_category_active_order_idx on public.products (category_id, is_active, sort_order);
create index if not exists categories_active_order_idx on public.categories (is_active, sort_order);

create table if not exists public.store_config (
  id boolean primary key default true check (id),
  top_announcement_text text not null default 'EASY WHATSAPP CHECKOUT | INDIA POST DELIVERY · SHIPPING FROM ₹70 | NEW COLLECTION IS LIVE!',
  top_announcement_active boolean not null default true,
  top_announcement_speed integer not null default 40 check (top_announcement_speed between 5 and 240),
  bottom_announcement_text text not null default 'BUILT FROM ZERO. WORN WITH PRIDE.',
  bottom_announcement_active boolean not null default true,
  bottom_announcement_speed integer not null default 40 check (bottom_announcement_speed between 5 and 240),
  hero_slides jsonb not null default '[]'::jsonb check (
    case when jsonb_typeof(hero_slides) = 'array' then jsonb_array_length(hero_slides) <= 4 else false end
  ),
  footer_gallery_images jsonb not null default '[]'::jsonb check (
    case when jsonb_typeof(footer_gallery_images) = 'array' then jsonb_array_length(footer_gallery_images) <= 5 else false end
  ),
  free_shipping_threshold numeric(10, 2) not null default 999 check (free_shipping_threshold >= 0),
  flat_shipping_fee numeric(10, 2) not null default 70 check (flat_shipping_fee >= 0),
  low_stock_threshold integer not null default 3 check (low_stock_threshold >= 0),
  whatsapp_number text not null default '917025319976' check (whatsapp_number ~ '^[0-9]{8,15}$'),
  whatsapp_group_url text not null default 'https://chat.whatsapp.com/IYwl3Ik1MLl3cLpaFKSc5W',
  updated_at timestamptz not null default now()
);

insert into public.store_config (id, hero_slides, footer_gallery_images)
select true,
       coalesce((
         select jsonb_agg(
           jsonb_build_object(
             'desktop_image', slide->>'desktop_image',
             'mobile_image', slide->>'mobile_image',
             'link_target', coalesce(slide->>'link_target', 'all-products'),
             'cta_label', coalesce(slide->>'cta_label', 'SHOP NOW'),
             'size_guide', coalesce(slide->>'size_guide', ''),
             'quality_guide', coalesce(slide->>'quality_guide', ''),
             'sort_order', (entry.ordinality - 1),
             'active', true
           ) order by entry.ordinality
         )
         from public.storefront_content content
         cross join lateral jsonb_array_elements(content.value->'hero_slides') with ordinality entry(slide, ordinality)
         where content.key = 'homepage' and entry.ordinality <= 4
       ), '[
         {"desktop_image":"assets/hero-1-desktop.jpg","mobile_image":"assets/hero-1-mobile-optimized.jpg","link_target":"all-products","cta_label":"SHOP NOW","size_guide":"","quality_guide":"","sort_order":0,"active":true},
         {"desktop_image":"assets/hero-2-desktop.jpg","mobile_image":"assets/hero-2-mobile.jpg","link_target":"new-collection","cta_label":"SHOP NOW","size_guide":"","quality_guide":"","sort_order":1,"active":true},
         {"desktop_image":"assets/hero-3-desktop.jpg","mobile_image":"assets/hero-3-mobile.jpg","link_target":"all-products","cta_label":"SHOP NOW","size_guide":"","quality_guide":"","sort_order":2,"active":true},
         {"desktop_image":"assets/hero-4-desktop.jpg","mobile_image":"assets/hero-4-mobile.jpg","link_target":"all-products","cta_label":"SHOP NOW","size_guide":"","quality_guide":"","sort_order":3,"active":true}
       ]'::jsonb),
       coalesce((
         select jsonb_agg(
           jsonb_build_object(
             'image_url', photo->>'image_url',
             'alt_text', coalesce(photo->>'alt_text', 'Pose Clothing'),
             'sort_order', (entry.ordinality - 1),
             'active', true
           ) order by entry.ordinality
         )
         from public.storefront_content content
         cross join lateral jsonb_array_elements(content.value->'footer_images') with ordinality entry(photo, ordinality)
         where content.key = 'homepage' and entry.ordinality <= 5
       ), '[
         {"image_url":"assets/about-pose-1.jpg","alt_text":"Pose Clothing brand photo 1","sort_order":0,"active":true},
         {"image_url":"assets/about-pose-2.jpg","alt_text":"Pose Clothing brand photo 2","sort_order":1,"active":true},
         {"image_url":"assets/about-pose-3.jpg","alt_text":"Pose Clothing brand photo 3","sort_order":2,"active":true},
         {"image_url":"assets/about-pose-4.jpg","alt_text":"Pose Clothing brand photo 4","sort_order":3,"active":true},
         {"image_url":"assets/about-pose-5.jpg","alt_text":"Pose Clothing brand photo 5","sort_order":4,"active":true}
       ]'::jsonb)
)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Store admins can upload product images" on storage.objects;
create policy "Store admins can upload product images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (auth.jwt()->'app_metadata'->>'store_admin') = 'true'
  );

drop policy if exists "Store admins can update product images" on storage.objects;
create policy "Store admins can update product images"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'product-images'
    and (auth.jwt()->'app_metadata'->>'store_admin') = 'true'
  )
  with check (
    bucket_id = 'product-images'
    and (auth.jwt()->'app_metadata'->>'store_admin') = 'true'
  );

drop policy if exists "Store admins can delete product images" on storage.objects;
create policy "Store admins can delete product images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'product-images'
    and (auth.jwt()->'app_metadata'->>'store_admin') = 'true'
  );

update public.store_config config
set free_shipping_threshold = coalesce((settings.value->>'free_shipping_threshold')::numeric, config.free_shipping_threshold),
    flat_shipping_fee = coalesce((settings.value->>'kerala_fee')::numeric, config.flat_shipping_fee),
    low_stock_threshold = coalesce((settings.value->>'low_stock_threshold')::integer, config.low_stock_threshold),
    whatsapp_number = coalesce(nullif(settings.value->>'whatsapp_number', ''), config.whatsapp_number)
from public.store_settings settings
where config.id and settings.key = 'shipping';

alter table public.categories enable row level security;
alter table public.store_config enable row level security;
revoke all on public.categories, public.store_config from anon, authenticated;
grant select on public.categories to anon, authenticated;
grant all on public.categories, public.store_config to service_role;

drop policy if exists "Public can read active categories" on public.categories;
create policy "Public can read active categories"
  on public.categories for select to anon, authenticated using (is_active = true);

drop trigger if exists categories_set_updated_at on public.categories;
create trigger categories_set_updated_at before update on public.categories
for each row execute function public.set_updated_at();

drop trigger if exists store_config_set_updated_at on public.store_config;
create trigger store_config_set_updated_at before update on public.store_config
for each row execute function public.set_updated_at();

do $$
begin
  if to_regprocedure('public.save_product(uuid,jsonb,jsonb,jsonb)') is not null
     and to_regprocedure('public.save_product_legacy(uuid,jsonb,jsonb,jsonb)') is null then
    alter function public.save_product(uuid, jsonb, jsonb, jsonb) rename to save_product_legacy;
  end if;
end;
$$;

create or replace function public.save_product(
  p_product_id uuid,
  p_product jsonb,
  p_variants jsonb,
  p_images jsonb
)
returns setof public.products
language plpgsql
security invoker
set search_path = public
as $$
declare
  saved public.products%rowtype;
  normalized_slug text;
begin
  select * into saved from public.save_product_legacy(p_product_id, p_product, p_variants, p_images);
  normalized_slug := coalesce(
    nullif(lower(trim(both '-' from regexp_replace(regexp_replace(coalesce(p_product->>'slug', p_product->>'name', saved.name), '[^A-Za-z0-9]+', '-', 'g'), '-+', '-', 'g'))), ''),
    'product'
  );

  update public.products product
  set slug = case
        when exists (select 1 from public.products other where other.slug = normalized_slug and other.id <> saved.id)
          then normalized_slug || '-' || substr(replace(saved.id::text, '-', ''), 1, 8)
        else normalized_slug
      end,
      category_id = case
        when p_product ? 'category_id' then nullif(p_product->>'category_id', '')::uuid
        else coalesce(
          (select category_row.id from public.categories category_row
           where lower(category_row.name) = lower(saved.category) limit 1),
          product.category_id
        )
      end,
      wash_care = coalesce(p_product->>'wash_care', ''),
      shipping_info = coalesce(p_product->>'shipping_info', ''),
      is_featured = coalesce((p_product->>'is_featured')::boolean, false),
      sort_order = coalesce((p_product->>'sort_order')::integer, product.sort_order)
  where product.id = saved.id
  returning * into saved;

  return next saved;
end;
$$;

create or replace function public.set_product_storefront_fields()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  base_slug text;
begin
  base_slug := coalesce(
    nullif(lower(trim(both '-' from regexp_replace(regexp_replace(coalesce(new.slug, new.name), '[^A-Za-z0-9]+', '-', 'g'), '-+', '-', 'g'))), ''),
    'product'
  );
  if exists (select 1 from public.products other where other.slug = base_slug and other.id <> new.id) then
    base_slug := base_slug || '-' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  new.slug := base_slug;

  if new.category_id is null then
    select category_row.id into new.category_id
    from public.categories category_row
    where lower(category_row.name) = lower(new.category)
    limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists products_storefront_fields_before_save on public.products;
create trigger products_storefront_fields_before_save
  before insert or update of name, slug, category on public.products
  for each row execute function public.set_product_storefront_fields();

create or replace function public.confirm_order(p_order_id uuid)
returns setof public.orders
language plpgsql
security invoker
set search_path = public
as $$
declare
  order_row public.orders%rowtype;
  item jsonb;
  variant_row public.product_variants%rowtype;
  item_product_id uuid;
  item_variant_id uuid;
  item_quantity integer;
begin
  select * into order_row from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if order_row.status <> 'pending' then raise exception 'Only pending orders can be confirmed.'; end if;
  if jsonb_array_length(order_row.items) = 0 then raise exception 'Order has no items.'; end if;

  for item in select value from jsonb_array_elements(order_row.items)
  loop
    item_product_id := nullif(item->>'product_id', '')::uuid;
    item_variant_id := nullif(item->>'variant_id', '')::uuid;
    item_quantity := (item->>'quantity')::integer;
    if item_product_id is null or item_quantity < 1 then
      raise exception 'Order item is not linked to a valid stock-tracked product.';
    end if;

    update public.product_variants variant
    set stock_qty = variant.stock_qty - item_quantity
    where variant.product_id = item_product_id
      and (item_variant_id is null or variant.id = item_variant_id)
      and upper(variant.size) = upper(item->>'size')
      and variant.stock_qty >= item_quantity
      and (nullif(item->>'sku', '') is null or coalesce(variant.sku, '') = item->>'sku')
    returning * into variant_row;
    if not found then raise exception 'A requested size is missing or has insufficient stock.'; end if;

    insert into public.stock_audit_logs (product_id, variant_id, delta, reason)
    values (item_product_id, variant_row.id, -item_quantity, 'Order ' || order_row.order_number || ' confirmed');
  end loop;

  return query update public.orders
  set status = 'confirmed', inventory_committed = true
  where id = p_order_id returning *;
end;
$$;

create or replace function public.cancel_order(p_order_id uuid)
returns setof public.orders
language plpgsql
security invoker
set search_path = public
as $$
declare
  order_row public.orders%rowtype;
  item jsonb;
  variant_row public.product_variants%rowtype;
  item_product_id uuid;
  item_variant_id uuid;
  item_quantity integer;
begin
  select * into order_row from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if order_row.status not in ('pending', 'confirmed', 'packed') then
    raise exception 'Only pending, confirmed, or packed orders can be cancelled.';
  end if;

  if order_row.inventory_committed then
    for item in select value from jsonb_array_elements(order_row.items)
    loop
      item_product_id := nullif(item->>'product_id', '')::uuid;
      item_variant_id := nullif(item->>'variant_id', '')::uuid;
      item_quantity := (item->>'quantity')::integer;
      update public.product_variants variant
      set stock_qty = variant.stock_qty + item_quantity
      where variant.product_id = item_product_id
        and (item_variant_id is null or variant.id = item_variant_id)
        and upper(variant.size) = upper(item->>'size')
        and (nullif(item->>'sku', '') is null or coalesce(variant.sku, '') = item->>'sku')
      returning * into variant_row;
      if not found then raise exception 'A cancelled order size could not be matched; stock was not restored.'; end if;

      insert into public.stock_audit_logs (product_id, variant_id, delta, reason)
      values (item_product_id, variant_row.id, item_quantity, 'Order ' || order_row.order_number || ' cancelled');
    end loop;
  end if;

  return query update public.orders
  set status = 'cancelled', inventory_committed = false
  where id = p_order_id returning *;
end;
$$;

create or replace function public.set_order_status(p_order_id uuid, p_status text)
returns setof public.orders
language plpgsql
security invoker
set search_path = public
as $$
declare
  order_row public.orders%rowtype;
begin
  if p_status = 'confirmed' then return query select * from public.confirm_order(p_order_id); return; end if;
  if p_status = 'cancelled' then return query select * from public.cancel_order(p_order_id); return; end if;

  select * into order_row from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  if not (
    (order_row.status = 'confirmed' and p_status = 'packed')
    or (order_row.status = 'packed' and p_status = 'shipped')
    or (order_row.status = 'shipped' and p_status = 'delivered')
  ) then raise exception 'This order status change is not allowed.'; end if;

  return query update public.orders set status = p_status where id = p_order_id returning *;
end;
$$;

revoke all on function public.save_product(uuid, jsonb, jsonb, jsonb),
  public.confirm_order(uuid), public.cancel_order(uuid), public.set_order_status(uuid, text)
  from public, anon, authenticated;
grant execute on function public.save_product(uuid, jsonb, jsonb, jsonb),
  public.confirm_order(uuid), public.cancel_order(uuid), public.set_order_status(uuid, text)
  to service_role;

